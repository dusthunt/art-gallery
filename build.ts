// Builds the gallery from the art collection on disk:
//   1. finds every downloaded artwork (listed in the collection's manifest.csv),
//   2. makes wall-sized and close-up copies of each image (tools/thumb),
//   3. looks up real-world size, medium and collection on Wikidata,
//   4. lays out the museum (floors, rooms, walls, where each work hangs),
// and writes cache/gallery.json for the browser. Safe to re-run: images
// already resized and Wikidata answers already fetched are reused, so a
// rebuild after more art is downloaded only does the new work.
//
//   bun build.ts [--art <dir>]

import { existsSync, mkdirSync } from "node:fs";
import { join } from "node:path";
import { createHash } from "node:crypto";
import { layoutMuseum, type Work } from "./layout";

const ROOT = import.meta.dir;
const ART = process.argv.includes("--art") ? process.argv[process.argv.indexOf("--art") + 1]
          : join(process.env.HOME!, "Documents/art/prints");
const CACHE = join(ROOT, "cache");
const SIZES = { sm: 512, md: 2048, lg: 4096 } as const;   // far walls, near walls, close-up viewer
const UA = "art-gallery-builder/1.0 (personal use)";

// Artists, in the order their floors are stacked (chronological, as museums do).
const ARTISTS: Record<string, { qid: string }> = {
  "Hieronymus Bosch":          { qid: "Q130531" },
  "Albrecht Dürer":            { qid: "Q5580" },
  "Pieter Bruegel the Elder":  { qid: "Q43270" },
  "Giovanni Battista Piranesi":{ qid: "Q316307" },
  "Raimundo de Madrazo":       { qid: "Q2506493" },
  "José Moreno Carbonero":     { qid: "Q1393648" },
};

// ── 1. The collection ────────────────────────────────────────────────────────

function parseCsv(text: string): Record<string, string>[] {
  const rows: string[][] = [];
  let row: string[] = [], cell = "", quoted = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quoted) {
      if (c === '"' && text[i + 1] === '"') { cell += '"'; i++; }
      else if (c === '"') quoted = false;
      else cell += c;
    } else if (c === '"') quoted = true;
    else if (c === ",") { row.push(cell); cell = ""; }
    else if (c === "\n") { row.push(cell); rows.push(row); row = []; cell = ""; }
    else if (c !== "\r") cell += c;
  }
  if (cell || row.length) { row.push(cell); rows.push(row); }
  const [head, ...body] = rows;
  return body.filter(r => r.length === head.length).map(r => Object.fromEntries(head.map((h, i) => [h, r[i]])));
}

const manifestPath = join(ART, "manifest.csv");
if (!existsSync(manifestPath)) { console.error(`No manifest.csv in ${ART}`); process.exit(1); }
const manifest = parseCsv(await Bun.file(manifestPath).text());
const present = manifest.filter(m => existsSync(join(ART, m.path)));
console.log(`${present.length} of ${manifest.length} artworks downloaded so far`);

// ── 2. Resized copies ────────────────────────────────────────────────────────

for (const s of Object.keys(SIZES)) mkdirSync(join(CACHE, "img", s), { recursive: true });
const idOf = (path: string) => createHash("sha1").update(path).digest("hex").slice(0, 12);

async function resize(m: Record<string, string>): Promise<void> {
  const id = idOf(m.path);
  const outs = Object.entries(SIZES).filter(([s]) => !existsSync(join(CACHE, "img", s, `${id}.jpg`)));
  if (!outs.length) return;
  const proc = Bun.spawn([join(ROOT, "tools/thumb"), join(ART, m.path),
    ...outs.map(([s, px]) => `${px}:${join(CACHE, "img", s, `${id}.jpg`)}`)], { stderr: "pipe" });
  if (await proc.exited !== 0) console.warn(`  couldn't resize ${m.path}: ${(await new Response(proc.stderr).text()).trim()}`);
}

{
  const todo = [...present];
  let done = 0;
  const total = todo.filter(m => !existsSync(join(CACHE, "img", "lg", `${idOf(m.path)}.jpg`))).length;
  if (total) console.log(`Resizing ${total} new images…`);
  // Four at a time: the largest scans briefly need ~700 MB each.
  await Promise.all(Array.from({ length: 4 }, async () => {
    for (let m; (m = todo.shift()); ) {
      const fresh = !existsSync(join(CACHE, "img", "lg", `${idOf(m.path)}.jpg`));
      await resize(m);
      if (fresh && ++done % 50 === 0) console.log(`  ${done} of ${total}`);
    }
  }));
}

// ── 3. Wikidata: physical size, medium, collection, artists' dates ──────────

type WD = { h?: number; w?: number; coll?: string; medium?: string };
const wdPath = join(CACHE, "wikidata.json");
const wd: Record<string, WD> = existsSync(wdPath) ? await Bun.file(wdPath).json() : {};

const UNIT_M: Record<string, number> = {
  "http://www.wikidata.org/entity/Q174728": 0.01,    // centimetre
  "http://www.wikidata.org/entity/Q174789": 0.001,   // millimetre
  "http://www.wikidata.org/entity/Q11573":  1,       // metre
  "http://www.wikidata.org/entity/Q218593": 0.0254,  // inch
};

// curl rather than fetch: Wikimedia's edge rate-limits Bun's HTTP client.
async function sparql(query: string): Promise<any[]> {
  for (let t = 0; t < 4; t++) {
    const proc = Bun.spawn(["curl", "-s", "-A", UA, "-H", "Accept: application/sparql-results+json",
      "--data-urlencode", `query=${query}`, "https://query.wikidata.org/sparql"]);
    const text = await new Response(proc.stdout).text();
    try { return JSON.parse(text).results.bindings; } catch { await Bun.sleep(5000 * (t + 1)); }
  }
  throw new Error("Wikidata query failed");
}

const qidOf = (m: Record<string, string>) => m.wikidata?.split("/").pop() ?? "";
const missing = [...new Set(present.map(qidOf).filter(q => /^Q\d+$/.test(q) && !(q in wd)))];
if (missing.length) console.log(`Looking up ${missing.length} works on Wikidata…`);
// Wikidata may be rate-limiting this machine (the image downloads share its
// limit): carry on with default sizes, and a later build fills the rest in.
let wdDown = false;
for (let i = 0; i < missing.length && !wdDown; i += 150) {
  const batch = missing.slice(i, i + 150);
  const rows = await sparql(`SELECT ?item (SAMPLE(?hv) AS ?h) (SAMPLE(?hu) AS ?hu) (SAMPLE(?wv) AS ?w) (SAMPLE(?wu) AS ?wu)
      (SAMPLE(?collL) AS ?coll) (GROUP_CONCAT(DISTINCT ?matL; separator=", ") AS ?mats) WHERE {
    VALUES ?item { ${batch.map(q => `wd:${q}`).join(" ")} }
    OPTIONAL { ?item p:P2048/psv:P2048 [ wikibase:quantityAmount ?hv; wikibase:quantityUnit ?hu ] }
    OPTIONAL { ?item p:P2049/psv:P2049 [ wikibase:quantityAmount ?wv; wikibase:quantityUnit ?wu ] }
    OPTIONAL { ?item wdt:P195 ?c. ?c rdfs:label ?collL FILTER(LANG(?collL) = "en") }
    OPTIONAL { ?item wdt:P186 ?mat. ?mat rdfs:label ?matL FILTER(LANG(?matL) = "en") }
  } GROUP BY ?item`).catch(() => null);
  if (!rows) { wdDown = true; console.warn("  Wikidata isn't answering right now: using default sizes for the rest. Re-run the build later."); break; }
  for (const q of batch) wd[q] = {};
  for (const r of rows) {
    const q = r.item.value.split("/").pop();
    const e: WD = {};
    const hu = UNIT_M[r.hu?.value], wu = UNIT_M[r.wu?.value];
    if (r.h && hu) e.h = Number(r.h.value) * hu;
    if (r.w && wu) e.w = Number(r.w.value) * wu;
    if (r.coll?.value) e.coll = r.coll.value;
    if (r.mats?.value) e.medium = r.mats.value;
    wd[q] = e;
  }
  await Bun.write(wdPath, JSON.stringify(wd));
  await Bun.sleep(1000);
}

const lifeRows = await sparql(`SELECT ?a (YEAR(MIN(?b)) AS ?born) (YEAR(MIN(?d)) AS ?died) WHERE {
  VALUES ?a { ${Object.values(ARTISTS).map(a => `wd:${a.qid}`).join(" ")} }
  OPTIONAL { ?a wdt:P569 ?b } OPTIONAL { ?a wdt:P570 ?d } } GROUP BY ?a`).catch(() => []);
const life = new Map(lifeRows.map(r => [r.a.value.split("/").pop(), `${r.born?.value ?? "?"}–${r.died?.value ?? "?"}`]));

// ── 4. Works, sized for the wall ─────────────────────────────────────────────

// Fallback size (long side, metres) when Wikidata has none.
const DEFAULT_LONG = { paintings: 0.9, drawings: 0.32, prints: 0.38 } as Record<string, number>;

const works: Work[] = [];
for (const m of present) {
  const id = idOf(m.path);
  if (!existsSync(join(CACHE, "img", "md", `${id}.jpg`))) continue;   // resize failed
  const px = [Number(m.width), Number(m.height)];
  const aspect = px[0] / px[1];
  const q = qidOf(m), d = wd[q] ?? {};
  // Hang it at its real size. Trust Wikidata's longer dimension and take the
  // other from the image, since prints often record the sheet, not the image.
  let long = d.w || d.h ? Math.max(d.w ?? 0, d.h ?? 0) : DEFAULT_LONG[m.type] ?? 0.6;
  if (long < 0.08 || long > 6) long = DEFAULT_LONG[m.type] ?? 0.6;
  const w = aspect >= 1 ? long : long * aspect;
  const h = aspect >= 1 ? long / aspect : long;
  const dims = d.w && d.h ? `${(d.h * 100).toFixed(1)} × ${(d.w * 100).toFixed(1)} cm` : "";
  works.push({
    id, artist: m.artist, type: m.type as Work["type"], title: m.title, year: m.year ? Number(m.year) : null,
    w, h, px, medium: d.medium ?? "", collection: d.coll ?? "", dims,
    commons: m.commons_file, wikidata: m.wikidata,
  });
}

const artistOrder = Object.keys(ARTISTS).filter(a => works.some(w => w.artist === a));
for (const a of new Set(works.map(w => w.artist))) if (!artistOrder.includes(a)) artistOrder.push(a);

const museum = layoutMuseum(works, artistOrder.map(name => ({ name, life: life.get(ARTISTS[name]?.qid ?? "") ?? "" })));
museum.generatedAt = new Date().toISOString();
await Bun.write(join(CACHE, "gallery.json"), JSON.stringify(museum));
console.log(`Gallery: ${works.length} works on ${museum.floors.length} floors, ${museum.floors.reduce((a, f) => a + f.rooms.length, 0)} rooms`);
for (const f of museum.floors) console.log(`  ${f.label.padEnd(3)} ${f.name} — ${f.rooms.length} rooms, ${f.works.length} works`);
