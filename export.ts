// Writes the public, static version of the gallery to docs/ (served by GitHub
// Pages). It hosts no images: every work is loaded straight from Wikimedia
// Commons, which allows hotlinking and serves CORS headers, so the site stays
// a few hundred KB instead of gigabytes. Run after build.ts:
//
//   bun build.ts && bun export.ts

import { mkdirSync, cpSync, existsSync } from "node:fs";
import { join } from "node:path";
import { createHash } from "node:crypto";

const ROOT = import.meta.dir, OUT = join(ROOT, "docs");
const src = join(ROOT, "cache/gallery.json");
if (!existsSync(src)) { console.error("No cache/gallery.json: run bun build.ts first"); process.exit(1); }
const museum = await Bun.file(src).json();

// Commons thumbnail URL with {px} for the width, e.g.
// https://upload.wikimedia.org/wikipedia/commons/thumb/a/ab/Name.jpg/{px}px-Name.jpg
function thumbTemplate(commonsPage: string): string | null {
  const m = commonsPage?.match(/\/wiki\/File:(.+)$/);
  if (!m) return null;
  const name = decodeURIComponent(m[1]).replace(/ /g, "_");
  const md5 = createHash("md5").update(name).digest("hex");
  const enc = encodeURIComponent(name).replace(/%2C/g, ",").replace(/%28/g, "(").replace(/%29/g, ")");
  const thumb = /\.tiff?$/i.test(name) ? `lossy-page1-{px}px-${enc}.jpg` : `{px}px-${enc}`;
  return `https://upload.wikimedia.org/wikipedia/commons/thumb/${md5[0]}/${md5.slice(0, 2)}/${enc}/${thumb}`;
}

let n = 0, missing = 0;
for (const f of museum.floors) for (const w of f.works) {
  const t = thumbTemplate(w.commons);
  if (t) { w.thumb = t; n++; } else missing++;
}

mkdirSync(OUT, { recursive: true });
for (const f of ["index.html", "app.js", "garden.js", "style.css"]) cpSync(join(ROOT, "public", f), join(OUT, f));
await Bun.write(join(OUT, "gallery.json"), JSON.stringify(museum));
await Bun.write(join(OUT, ".nojekyll"), "");
console.log(`docs/: ${n} works linked to Wikimedia Commons${missing ? `, ${missing} without a Commons file (shown blank)` : ""}`);
