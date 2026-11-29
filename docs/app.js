// The walkable gallery. Layout comes from gallery.json (built by build.ts):
// this file only draws it, walks you around it, and loads each work's image
// as you get near it (a small copy from across the room, a sharp one up close).

import * as THREE from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";

const $ = (id) => document.getElementById(id);
const TOUCH = matchMedia("(pointer: coarse)").matches;
if (TOUCH) document.body.classList.add("touch");

const EYE = 1.62, RADIUS = 0.3, WALK = 1.7, RUN = 3.6;
const REACH_ART = 7, REACH_ELEVATOR = 4.5;
const ART_TINT = 0xf3e6cf;          // warm, slightly dimmed: works lit by incandescent spots
const NEAR_M = 10, FAR_M = 34, DROP_M = 15, UNLOAD_M = 46;   // texture streaming distances

// ── Renderer ─────────────────────────────────────────────────────────────────

const renderer = new THREE.WebGLRenderer({ canvas: $("view"), antialias: true, powerPreference: "high-performance" });
renderer.setPixelRatio(Math.min(devicePixelRatio, TOUCH ? 1.5 : 2));
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.05;
renderer.outputColorSpace = THREE.SRGBColorSpace;
const ANISO = renderer.capabilities.getMaxAnisotropy();

const scene = new THREE.Scene();
scene.background = new THREE.Color(0x060504);
scene.fog = new THREE.Fog(0x060504, 16, 52);
const camera = new THREE.PerspectiveCamera(TOUCH ? 74 : 66, 1, 0.05, 160);
camera.rotation.order = "YXZ";

function resize() {
  renderer.setSize(innerWidth, innerHeight, false);
  camera.aspect = innerWidth / innerHeight;
  camera.updateProjectionMatrix();
}
addEventListener("resize", resize);
resize();

// ── Materials and procedural textures ────────────────────────────────────────

function canvasTex(w, h, draw, srgb = true) {
  const c = document.createElement("canvas");
  c.width = w; c.height = h;
  draw(c.getContext("2d"), w, h);
  const t = new THREE.CanvasTexture(c);
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = ANISO;
  return t;
}

// Dark oak planks.
const woodTex = canvasTex(1024, 1024, (g, W, H) => {
  const rows = 8, rh = H / rows;
  let seed = 7;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  for (let r = 0; r < rows; r++) {
    let x = -rnd() * 400;
    while (x < W) {
      const len = 300 + rnd() * 500;
      const l = 16 + rnd() * 6, s = 22 + rnd() * 10;
      g.fillStyle = `hsl(26, ${s}%, ${l}%)`;
      g.fillRect(x, r * rh, len, rh);
      for (let k = 0; k < 26; k++) {          // grain
        g.strokeStyle = `rgba(${rnd() < 0.5 ? "20,12,6" : "90,64,40"}, ${0.08 + rnd() * 0.1})`;
        g.lineWidth = 1 + rnd() * 2;
        const y = r * rh + rnd() * rh;
        g.beginPath(); g.moveTo(x, y);
        g.bezierCurveTo(x + len * 0.3, y + (rnd() - 0.5) * 8, x + len * 0.7, y + (rnd() - 0.5) * 8, x + len, y + (rnd() - 0.5) * 6);
        g.stroke();
      }
      g.fillStyle = "rgba(0,0,0,0.55)";
      g.fillRect(x, r * rh, 2, rh);            // plank ends
      x += len;
    }
    g.fillStyle = "rgba(0,0,0,0.6)";
    g.fillRect(0, r * rh, W, 2);               // plank seams
  }
});
woodTex.wrapS = woodTex.wrapT = THREE.RepeatWrapping;

// Soft pool of light thrown on the wall around each work.
const washTex = canvasTex(256, 256, (g, W) => {
  const grad = g.createRadialGradient(W / 2, W / 2, 0, W / 2, W / 2, W / 2);
  grad.addColorStop(0, "rgba(255,255,255,1)");
  grad.addColorStop(0.45, "rgba(255,255,255,0.55)");
  grad.addColorStop(1, "rgba(255,255,255,0)");
  g.fillStyle = grad;
  g.fillRect(0, 0, W, W);
}, false);

// The same light from a run of track lights: a band along a closely hung wall.
const bandTex = canvasTex(512, 256, (g, W, H) => {
  const img = g.createImageData(W, H);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const v = Math.exp(-(((y - H / 2) / (H * 0.22)) ** 2));
    const e = Math.min(1, x / (W * 0.12), (W - x) / (W * 0.12));
    const a = v * (e * e * (3 - 2 * e));
    const i = (y * W + x) * 4;
    img.data[i] = img.data[i + 1] = img.data[i + 2] = 255; img.data[i + 3] = Math.round(a * 255);
  }
  g.putImageData(img, 0, 0);
}, false);

const M = {
  wall:    new THREE.MeshStandardMaterial({ color: 0x2e2622, roughness: 0.94 }),
  ceiling: new THREE.MeshStandardMaterial({ color: 0x1a1512, roughness: 1 }),
  floor:   new THREE.MeshStandardMaterial({ map: woodTex, roughness: 0.62, color: 0x9e8d80 }),
  base:    new THREE.MeshStandardMaterial({ color: 0x14100d, roughness: 0.55 }),
  gilt:    new THREE.MeshStandardMaterial({ color: 0x584327, metalness: 0.55, roughness: 0.52 }),
  black:   new THREE.MeshStandardMaterial({ color: 0x100d0b, roughness: 0.45 }),
  mat:     new THREE.MeshBasicMaterial({ color: 0xbdb19a }),
  bench:   new THREE.MeshStandardMaterial({ color: 0x2b1c13, roughness: 0.6 }),
  benchLeg:new THREE.MeshStandardMaterial({ color: 0x0e0c0a, metalness: 0.6, roughness: 0.4 }),
  steel:   new THREE.MeshStandardMaterial({ color: 0x6a6258, metalness: 0.85, roughness: 0.32 }),
  steelDk: new THREE.MeshStandardMaterial({ color: 0x2a2622, metalness: 0.7, roughness: 0.5 }),
  button:  new THREE.MeshBasicMaterial({ color: 0xffc27a }),
  diffuser:new THREE.MeshBasicMaterial({ color: 0x6b5238 }),
  wash:    new THREE.MeshBasicMaterial({ map: washTex, color: 0xffc98e, transparent: true, opacity: 0.4,
                                         blending: THREE.AdditiveBlending, depthWrite: false }),
  band:    new THREE.MeshBasicMaterial({ map: bandTex, color: 0xffc98e, transparent: true, opacity: 0.36,
                                         blending: THREE.AdditiveBlending, depthWrite: false }),
  label:   new THREE.MeshBasicMaterial({ color: 0x8f8676 }),
};

// ── Lights: a dim warm fill, plus a few lamps that follow you room to room ───

scene.add(new THREE.HemisphereLight(0xffdcb0, 0x24180e, 1.6));
const lamps = Array.from({ length: 6 }, () => {
  const l = new THREE.PointLight(0xffc589, 0, 0, 2);
  scene.add(l);
  return l;
});

// ── State ────────────────────────────────────────────────────────────────────

let museum = null, floorIdx = 0, floor = null;
let group = null;                      // everything drawn for the current floor
let solids = [];                       // 2D boxes you can't walk through
let artMeshes = [], targets = [];      // raycast targets
let workState = [];                    // per work: textures and label
let roomIdx = -1;
const player = { x: 0, z: 0, yaw: 0, pitch: 0 };
const keys = new Set();
let started = false, locked = false;
const ui = { viewer: false, map: false, floors: false };
const anyOverlay = () => ui.viewer || ui.map || ui.floors;

// ── Text panels ──────────────────────────────────────────────────────────────

const SERIF = '"Cormorant Garamond", Georgia, serif';

function signTexture(s) {
  const ppm = 260, W = Math.min(2048, Math.round(s.w * ppm)), H = Math.round(W * s.h / s.w);
  return canvasTex(W, H, (g) => {
    g.fillStyle = "#e9dcc4";
    g.textBaseline = "middle";
    const u = H / s.h;                        // px per metre
    if (s.style === "title") {
      g.textAlign = "center";
      g.font = `500 ${0.5 * u}px ${SERIF}`;
      g.fillText(s.lines[0], W / 2, H * 0.3);
      g.fillStyle = "#b9a98d";
      let y = H * 0.3 + 0.5 * u;
      for (const line of s.lines.slice(1)) {
        if (!line) { y += 0.12 * u; continue; }
        const small = /^Floor /.test(line);
        g.font = small ? `500 ${0.1 * u}px -apple-system, sans-serif` : `italic 400 ${0.2 * u}px ${SERIF}`;
        if (small) { g.letterSpacing = `${0.03 * u}px`; y += 0.08 * u; }
        g.fillText(small ? line.toUpperCase() : line, W / 2, y);
        g.letterSpacing = "0px";
        y += 0.26 * u;
      }
    } else if (s.style === "door") {
      g.textAlign = "center";
      g.font = `500 ${0.17 * u}px ${SERIF}`;
      g.fillText(s.lines[0], W / 2, H * 0.36);
      if (s.lines[1]) {
        g.fillStyle = "#a8997f";
        g.font = `italic 400 ${0.12 * u}px ${SERIF}`;
        g.fillText(s.lines[1], W / 2, H * 0.74);
      }
    } else {
      g.textAlign = "left";
      const pad = 0.1 * u;
      let y = 0.16 * u;
      s.lines.forEach((line, i) => {
        if (!line) { y += 0.08 * u; return; }
        if (i === 0) {
          g.font = `500 ${0.2 * u}px ${SERIF}`;
          g.fillText(line, pad, y);
          y += 0.27 * u;
          g.fillStyle = "#c9b99c";
        } else {
          g.font = `400 ${0.115 * u}px ${SERIF}`;
          g.fillText(line, pad, y);
          y += 0.165 * u;
        }
      });
    }
  });
}

function wrap(g, text, maxW, maxLines) {
  const words = text.split(/\s+/), lines = [];
  let cur = "";
  for (const w of words) {
    const t = cur ? `${cur} ${w}` : w;
    if (g.measureText(t).width > maxW && cur) { lines.push(cur); cur = w; } else cur = t;
  }
  if (cur) lines.push(cur);
  if (lines.length > maxLines) { lines.length = maxLines; lines[maxLines - 1] = lines[maxLines - 1].replace(/\s*\S*$/, "…"); }
  return lines;
}

function labelTexture(w) {
  return canvasTex(480, 240, (g, W, H) => {
    g.fillStyle = "#e7ddc9"; g.fillRect(0, 0, W, H);
    g.fillStyle = "#1d1814"; g.textBaseline = "top";
    g.font = `italic 500 38px ${SERIF}`;
    let y = 22;
    for (const line of wrap(g, w.title, W - 44, 2)) { g.fillText(line, 22, y); y += 40; }
    g.font = "500 21px -apple-system, sans-serif";
    g.fillText(`${w.artist}${w.year ? `, ${w.year}` : ""}`, 22, y + 8);
    g.fillStyle = "#5b5248"; g.font = "400 18px -apple-system, sans-serif";
    const meta = [w.medium, w.dims].filter(Boolean).join(" · ");
    if (meta) for (const line of wrap(g, meta, W - 44, 2)) { y += 24; g.fillText(line, 22, y + 14); }
  });
}

// ── Building a floor ─────────────────────────────────────────────────────────

const disposables = [];
function track(x) { disposables.push(x); return x; }

function clearFloor() {
  if (group) scene.remove(group);
  for (const d of disposables.splice(0)) d.dispose();
  for (const s of workState) { s.sm?.dispose(); s.md?.dispose(); s.labelTex?.dispose(); }
  workState = []; artMeshes = []; targets = []; solids = [];
}

function boxGeo(w, h, d, matrix) {
  const g = new THREE.BoxGeometry(w, h, d);
  g.applyMatrix4(matrix);
  return g;
}

function mergedMesh(geos, mat) {
  if (!geos.length) return null;
  const g = track(mergeGeometries(geos, false));
  for (const x of geos) x.dispose();
  return new THREE.Mesh(g, mat);
}

function buildFloor(i) {
  clearFloor();
  floorIdx = i;
  floor = museum.floors[i];
  group = new THREE.Group();
  scene.add(group);
  const H = museum.height;

  // Floor and ceiling.
  const fw = floor.size.w + 1, fd = floor.size.d + 1;
  const ground = new THREE.Mesh(track(new THREE.PlaneGeometry(fw, fd)), M.floor);
  ground.rotation.x = -Math.PI / 2;
  ground.position.set(floor.size.w / 2, 0, floor.size.d / 2);
  woodTex.repeat.set(fw / 4, fd / 4);
  const ceil = new THREE.Mesh(track(new THREE.PlaneGeometry(fw, fd)), M.ceiling);
  ceil.rotation.x = Math.PI / 2;
  ceil.position.set(floor.size.w / 2, H, floor.size.d / 2);
  group.add(ground, ceil);

  // Walls.
  const wallGeos = [], baseGeos = [], diffGeos = [];
  const m4 = new THREE.Matrix4();
  for (const b of floor.walls) {
    wallGeos.push(boxGeo(b.x1 - b.x0, b.y1 - b.y0, b.z1 - b.z0, m4.makeTranslation((b.x0 + b.x1) / 2, (b.y0 + b.y1) / 2, (b.z0 + b.z1) / 2)));
    if (b.y0 < 0.5) {
      // Skirting board, slightly proud of the wall on both sides.
      baseGeos.push(boxGeo(b.x1 - b.x0 + 0.03, 0.12, b.z1 - b.z0 + 0.03, m4.makeTranslation((b.x0 + b.x1) / 2, 0.06, (b.z0 + b.z1) / 2)));
      solids.push(b);
    }
  }
  // Ceiling diffusers and benches.
  const benchGeos = [], legGeos = [];
  for (const r of floor.rooms) {
    const cx = (r.x0 + r.x1) / 2, cz = (r.z0 + r.z1) / 2;
    const dg = new THREE.PlaneGeometry((r.x1 - r.x0) * 0.36, (r.z1 - r.z0) * 0.3);
    dg.applyMatrix4(new THREE.Matrix4().makeRotationX(Math.PI / 2)).applyMatrix4(m4.makeTranslation(cx, H - 0.01, cz));
    diffGeos.push(dg);
    if (r.bench) {
      const { x, z, w, d } = r.bench;
      benchGeos.push(boxGeo(w, 0.1, d, m4.makeTranslation(x, 0.44, z)));
      for (const sx of [-1, 1]) legGeos.push(boxGeo(0.06, 0.4, d - 0.08, m4.makeTranslation(x + sx * (w / 2 - 0.12), 0.2, z)));
      solids.push({ x0: x - w / 2, x1: x + w / 2, z0: z - d / 2, z1: z + d / 2 });
    }
  }
  for (const [geos, mat] of [[wallGeos, M.wall], [baseGeos, M.base], [diffGeos, M.diffuser], [benchGeos, M.bench], [legGeos, M.benchLeg]]) {
    const mesh = mergedMesh(geos, mat);
    if (mesh) group.add(mesh);
  }

  buildElevator();

  // Signs.
  for (const s of floor.signs) {
    const tex = track(signTexture(s));
    const mesh = new THREE.Mesh(track(new THREE.PlaneGeometry(s.w, s.h)),
      track(new THREE.MeshBasicMaterial({ map: tex, transparent: true, depthWrite: false })));
    mesh.position.set(s.x, s.y, s.z);
    mesh.rotation.y = s.rot;
    mesh.translateZ(0.012);
    group.add(mesh);
  }

  // Works: frames, mats, wall washes and labels merged per material; one mesh per image.
  const frameGeos = { gilt: [], black: [] }, matGeos = [], washGeos = [], labelGeos = [];
  const root = new THREE.Object3D();
  const local = new THREE.Matrix4();
  floor.works.forEach((w, idx) => {
    root.position.set(w.x, w.y, w.z);
    root.rotation.set(0, w.rot, 0);
    root.updateMatrix();
    const at = (x, y, z) => new THREE.Matrix4().multiplyMatrices(root.matrix, local.makeTranslation(x, y, z));
    const f = w.frame, ow = f.outerW, oh = f.outerH, b = f.border;
    const depth = f.kind === "painting" ? 0.065 : 0.035;
    const fg = f.kind === "painting" ? frameGeos.gilt : frameGeos.black;
    fg.push(boxGeo(ow, b, depth, at(0, oh / 2 - b / 2, depth / 2)), boxGeo(ow, b, depth, at(0, -oh / 2 + b / 2, depth / 2)),
            boxGeo(b, oh - 2 * b, depth, at(-ow / 2 + b / 2, 0, depth / 2)), boxGeo(b, oh - 2 * b, depth, at(ow / 2 - b / 2, 0, depth / 2)));
    if (f.kind === "paper") {
      const mg = new THREE.PlaneGeometry(ow - 2 * b, oh - 2 * b);
      mg.applyMatrix4(at(0, 0, 0.012));
      matGeos.push(mg);
    } else {
      fg.push(boxGeo(ow - 2 * b, oh - 2 * b, 0.02, at(0, 0, 0.01)));   // backing behind the canvas
    }

    const art = new THREE.Mesh(track(new THREE.PlaneGeometry(w.w, w.h)), new THREE.MeshBasicMaterial({ color: 0x2b241e }));
    art.matrixAutoUpdate = false;
    art.matrix.copy(at(0, 0, f.kind === "painting" ? 0.032 : 0.014));
    art.userData.work = idx;
    group.add(art);
    artMeshes.push(art);
    targets.push(art);

    // Label: its own mesh so its text can be drawn only when you're near.
    const lab = new THREE.Mesh(track(new THREE.PlaneGeometry(0.2, 0.1)), M.label);
    lab.position.set(w.label.x, w.label.y, w.label.z);
    lab.rotation.y = w.rot;
    lab.translateZ(0.006);
    group.add(lab);
    workState.push({ sm: null, md: null, loading: new Set(), label: lab, labelTex: null });
  });
  // Light on the wall: a pool around a work hung on its own, one band along a closely hung run.
  const bandGeos = [];
  const runs = [];
  for (const w of floor.works) {
    const along = Math.abs(Math.sin(w.rot)) > 0.5 ? w.z : w.x;
    const run = runs.find(r => r.rot === w.rot && Math.abs((Math.abs(Math.sin(w.rot)) > 0.5 ? r.x : r.z) - (Math.abs(Math.sin(w.rot)) > 0.5 ? w.x : w.z)) < 0.01 &&
      r.items.some(o => Math.abs(o.along - along) < (o.w.frame.outerW + w.frame.outerW) / 2 + 1.25));
    if (run) run.items.push({ w, along }); else runs.push({ rot: w.rot, x: w.x, z: w.z, items: [{ w, along }] });
  }
  for (const r of runs) {
    if (r.items.length === 1) {
      const w = r.items[0].w;
      const wg = new THREE.PlaneGeometry(w.frame.outerW * 1.5 + 1.1, w.frame.outerH * 1.4 + 1.3);
      root.position.set(w.x, w.y, w.z); root.rotation.set(0, w.rot, 0); root.updateMatrix();
      wg.applyMatrix4(new THREE.Matrix4().multiplyMatrices(root.matrix, local.makeTranslation(0, 0.12, 0.004)));
      washGeos.push(wg);
      continue;
    }
    // Span of the run along the wall, in the wall's own left-to-right direction.
    const first = r.items[0].w;
    root.position.set(first.x, 0, first.z); root.rotation.set(0, first.rot, 0); root.updateMatrix();
    const inv = root.matrix.clone().invert();
    let lo = Infinity, hi = -Infinity, top = 0, mid = 0;
    for (const { w } of r.items) {
      const p = new THREE.Vector3(w.x, 0, w.z).applyMatrix4(inv);
      lo = Math.min(lo, p.x - w.frame.outerW / 2); hi = Math.max(hi, p.x + w.frame.outerW / 2);
      top = Math.max(top, w.frame.outerH); mid += w.y / r.items.length;
    }
    const bg = new THREE.PlaneGeometry(hi - lo + 1.6, top * 1.5 + 1.4);
    bg.applyMatrix4(new THREE.Matrix4().multiplyMatrices(root.matrix, local.makeTranslation((lo + hi) / 2, mid + 0.1, 0.004)));
    bandGeos.push(bg);
  }
  for (const [geos, mat] of [[frameGeos.gilt, M.gilt], [frameGeos.black, M.black], [matGeos, M.mat], [washGeos, M.wash], [bandGeos, M.band]]) {
    const mesh = mergedMesh(geos, mat);
    if (mesh) group.add(mesh);
  }
  roomIdx = -1;
}

function buildElevator() {
  const e = floor.elevator;
  const g = new THREE.Group();
  g.position.set(e.x, 0, e.z);
  g.rotation.y = e.rot;
  const add = (geo, mat, x, y, z) => {
    const m = new THREE.Mesh(track(geo), mat);
    m.position.set(x, y, z);
    m.userData.elevator = true;
    g.add(m);
    targets.push(m);
    return m;
  };
  add(new THREE.BoxGeometry(2.3, 3.0, 0.06), M.steelDk, 0, 1.5, 0.03);         // surround
  add(new THREE.BoxGeometry(0.88, 2.7, 0.04), M.steel, -0.455, 1.35, 0.07);    // doors
  add(new THREE.BoxGeometry(0.88, 2.7, 0.04), M.steel, 0.455, 1.35, 0.07);
  add(new THREE.BoxGeometry(0.16, 0.32, 0.03), M.steelDk, 1.55, 1.2, 0.015);  // call panel
  add(new THREE.CircleGeometry(0.028, 20), M.button, 1.55, 1.26, 0.032);
  add(new THREE.CircleGeometry(0.028, 20), M.button, 1.55, 1.14, 0.032);
  group.add(g);
}

// ── Lamps follow you ─────────────────────────────────────────────────────────

function roomAt(x, z) {
  return floor.rooms.findIndex(r => x >= r.x0 - 0.15 && x <= r.x1 + 0.15 && z >= r.z0 - 0.15 && z <= r.z1 + 0.15);
}

function placeLamps(ri) {
  const H = museum.height;
  const r = floor.rooms[ri];
  const w = r.x1 - r.x0, d = r.z1 - r.z0;
  [[0.25, 0.25], [0.75, 0.25], [0.25, 0.75], [0.75, 0.75]].forEach(([u, v], k) => {
    lamps[k].position.set(r.x0 + u * w, H - 1.3, r.z0 + v * d);
    lamps[k].intensity = 34;
  });
  // A softer lamp in each neighbouring room, so doorways glow.
  [ri - 1, ri + 1].forEach((n, k) => {
    const nr = floor.rooms[n];
    const l = lamps[4 + k];
    if (nr) { l.position.set((nr.x0 + nr.x1) / 2, H - 1.3, (nr.z0 + nr.z1) / 2); l.intensity = 30; }
    else l.intensity = 0;
  });
  const name = r.kind === "gallery" ? `${r.id} · ${r.title}` : r.title;
  $("where-room").textContent = name + (r.subtitle ? ` · ${r.subtitle}` : "");
  $("where-floor").textContent = floor.label === "G" ? "Ground floor" : `Floor ${floor.label} · ${floor.artist}`;
}

// ── Streaming the images ─────────────────────────────────────────────────────

const loader = new THREE.TextureLoader();
let inflight = 0;
const MAX_INFLIGHT = 4;

function setArtMap(i) {
  const s = workState[i], mat = artMeshes[i].material;
  const t = s.md ?? s.sm;
  if (mat.map === t) return;
  mat.map = t ?? null;
  mat.color.set(t ? ART_TINT : 0x2b241e);
  mat.needsUpdate = true;
}

// Images come from this server's resized copies, or, in the public build
// (export.ts), straight from Wikimedia Commons at its standard thumbnail widths.
const COMMONS_PX = { sm: 500, md: 1920, lg: 3840 };
const imgUrl = (w, size) => w.thumb ? w.thumb.replace("{px}", COMMONS_PX[size]) : `img/${size}/${w.id}.jpg`;

function load(i, size) {
  const s = workState[i];
  s.loading.add(size);
  inflight++;
  const myFloor = floorIdx;
  loader.load(imgUrl(floor.works[i], size), (t) => {
    inflight--;
    if (myFloor !== floorIdx || workState[i] !== s) { t.dispose(); return; }
    s.loading.delete(size);
    t.colorSpace = THREE.SRGBColorSpace;
    t.anisotropy = ANISO;
    s[size]?.dispose();
    s[size] = t;
    setArtMap(i);
  }, undefined, () => { inflight--; s.loading.delete(size); });
}

function stream() {
  if (!floor) return;
  const order = floor.works.map((w, i) => [i, Math.hypot(w.x - player.x, w.z - player.z)]).sort((a, b) => a[1] - b[1]);
  for (const [i, d] of order) {
    const s = workState[i];
    // Sharp copy up close, small one across the room; let go of both far away.
    if (d > DROP_M && s.md) { s.md.dispose(); s.md = null; setArtMap(i); }
    if (d > UNLOAD_M && s.sm) { s.sm.dispose(); s.sm = null; setArtMap(i); }
    if (inflight < MAX_INFLIGHT) {
      if (d < FAR_M && !s.sm && !s.loading.has("sm")) load(i, "sm");
      else if (d < NEAR_M && !s.md && !s.loading.has("md") && s.sm) load(i, "md");
    }
    // Labels are drawn only when you could read them.
    if (d < 7 && !s.labelTex) {
      s.labelTex = labelTexture(floor.works[i]);
      s.label.material = new THREE.MeshBasicMaterial({ map: s.labelTex, color: 0xcfc3ad });
    } else if (d > 14 && s.labelTex) {
      s.label.material.dispose(); s.labelTex.dispose(); s.labelTex = null; s.label.material = M.label;
    }
  }
}

// ── Moving ───────────────────────────────────────────────────────────────────

function collide() {
  for (let it = 0; it < 3; it++) {
    for (const b of solids) {
      const cx = Math.max(b.x0, Math.min(player.x, b.x1)), cz = Math.max(b.z0, Math.min(player.z, b.z1));
      const dx = player.x - cx, dz = player.z - cz, d2 = dx * dx + dz * dz;
      if (d2 >= RADIUS * RADIUS) continue;
      if (d2 > 1e-9) {
        const d = Math.sqrt(d2);
        player.x = cx + (dx / d) * RADIUS; player.z = cz + (dz / d) * RADIUS;
      } else {
        // Centre inside the box: leave by the nearest side.
        const opts = [[b.x0 - RADIUS - player.x, 0], [b.x1 + RADIUS - player.x, 0], [0, b.z0 - RADIUS - player.z], [0, b.z1 + RADIUS - player.z]];
        const [mx, mz] = opts.reduce((a, o) => (Math.abs(o[0] + o[1]) < Math.abs(a[0] + a[1]) ? o : a));
        player.x += mx; player.z += mz;
      }
    }
  }
}

const stick = { id: null, ox: 0, oy: 0, x: 0, y: 0 };

function move(dt) {
  let fwd = 0, side = 0;
  if (keys.has("KeyW") || keys.has("ArrowUp")) fwd += 1;
  if (keys.has("KeyS") || keys.has("ArrowDown")) fwd -= 1;
  if (keys.has("KeyD") || keys.has("ArrowRight")) side += 1;
  if (keys.has("KeyA") || keys.has("ArrowLeft")) side -= 1;
  fwd += -stick.y; side += stick.x;
  const len = Math.hypot(fwd, side);
  if (len > 1) { fwd /= len; side /= len; }
  if (len > 0.01) {
    const v = (keys.has("ShiftLeft") || keys.has("ShiftRight") || Math.hypot(stick.x, stick.y) > 0.95 ? RUN : WALK) * dt;
    const sy = Math.sin(player.yaw), cy = Math.cos(player.yaw);
    player.x += (-sy * fwd + cy * side) * v;
    player.z += (-cy * fwd - sy * side) * v;
    collide();
  }
  camera.position.set(player.x, EYE, player.z);
  camera.rotation.set(player.pitch, player.yaw, 0);
}

function look(dx, dy, k) {
  player.yaw -= dx * k;
  player.pitch = Math.max(-1.35, Math.min(1.35, player.pitch - dy * k));
}

// ── What you're looking at ───────────────────────────────────────────────────

const ray = new THREE.Raycaster();
function pick(ndc = new THREE.Vector2(0, 0)) {
  ray.setFromCamera(ndc, camera);
  const hit = ray.intersectObjects(targets, false)[0];
  if (!hit) return null;
  if (hit.object.userData.elevator) return hit.distance < REACH_ELEVATOR ? { elevator: true } : null;
  if (hit.object.userData.work != null && hit.distance < REACH_ART) return { work: hit.object.userData.work };
  return null;
}

function updateHint() {
  const el = $("hint"), ch = $("crosshair");
  const p = started && !anyOverlay() ? pick() : null;
  ch.classList.toggle("active", !!p);
  if (!p) {
    el.classList.toggle("show", started && !locked && !TOUCH && !anyOverlay());
    if (started && !locked && !TOUCH) el.innerHTML = "<small>Click to look around</small>";
    return;
  }
  const verb = TOUCH ? "Tap" : "Click";
  if (p.elevator) el.innerHTML = `Elevator<small>${verb} to choose a floor</small>`;
  else {
    const w = floor.works[p.work];
    el.innerHTML = `<i>${escapeHtml(w.title)}</i>${w.year ? `, ${w.year}` : ""}<small>${verb} to look closer</small>`;
  }
  el.classList.add("show");
}

function activate(p) {
  if (!p) return false;
  if (p.elevator) openFloors();
  else openViewer(p.work);
  return true;
}

const escapeHtml = (s) => String(s).replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

// ── Desktop input ────────────────────────────────────────────────────────────

const canvas = $("view");
canvas.addEventListener("click", () => {
  if (!started || TOUCH || anyOverlay()) return;
  if (!locked) { canvas.requestPointerLock?.()?.catch?.(() => {}); return; }
  activate(pick());
});
document.addEventListener("pointerlockchange", () => { locked = document.pointerLockElement === canvas; });
document.addEventListener("mousemove", (e) => { if (locked) look(e.movementX, e.movementY, 0.0022); });

addEventListener("keydown", (e) => {
  if (e.metaKey || e.ctrlKey) return;
  if (ui.viewer) {
    if (e.key === "Escape") closeViewer();
    else if (e.key === "ArrowRight") stepViewer(1);
    else if (e.key === "ArrowLeft") stepViewer(-1);
    return;
  }
  if (e.key === "Escape") { closeMap(); closeFloors(); return; }
  if (!started) return;
  if (e.code === "KeyM") { ui.map ? closeMap() : openMap(); return; }
  if (e.code === "KeyF" || e.code === "KeyE") { ui.floors ? closeFloors() : openFloors(); return; }
  if (anyOverlay()) return;
  keys.add(e.code);
});
addEventListener("keyup", (e) => keys.delete(e.code));
addEventListener("blur", () => keys.clear());

// ── Touch input: left thumb walks, right thumb looks, a tap picks ────────────

const lookTouches = new Map();
canvas.addEventListener("touchstart", (e) => {
  if (!started || anyOverlay()) return;
  for (const t of e.changedTouches) {
    if (t.clientX < innerWidth * 0.42 && stick.id == null) {
      stick.id = t.identifier; stick.ox = t.clientX; stick.oy = t.clientY;
      const el = $("stick");
      el.style.left = `${t.clientX - 58}px`; el.style.top = `${t.clientY - 58}px`; el.style.bottom = "auto";
    } else {
      lookTouches.set(t.identifier, { x: t.clientX, y: t.clientY, sx: t.clientX, sy: t.clientY, t: performance.now() });
    }
  }
  e.preventDefault();
}, { passive: false });
canvas.addEventListener("touchmove", (e) => {
  for (const t of e.changedTouches) {
    if (t.identifier === stick.id) {
      const dx = t.clientX - stick.ox, dy = t.clientY - stick.oy, r = 50, d = Math.hypot(dx, dy);
      const k = d > r ? r / d : 1;
      stick.x = (dx * k) / r; stick.y = (dy * k) / r;
      $("stick-knob").style.transform = `translate(${dx * k}px, ${dy * k}px)`;
    } else if (lookTouches.has(t.identifier)) {
      const p = lookTouches.get(t.identifier);
      look(t.clientX - p.x, t.clientY - p.y, 0.0048);
      p.x = t.clientX; p.y = t.clientY;
    }
  }
  e.preventDefault();
}, { passive: false });
function endTouch(e) {
  for (const t of e.changedTouches) {
    if (t.identifier === stick.id) {
      stick.id = null; stick.x = stick.y = 0;
      $("stick-knob").style.transform = "";
      const el = $("stick"); el.style.left = ""; el.style.top = ""; el.style.bottom = "";
    } else if (lookTouches.has(t.identifier)) {
      const p = lookTouches.get(t.identifier);
      lookTouches.delete(t.identifier);
      const moved = Math.hypot(t.clientX - p.sx, t.clientY - p.sy);
      if (moved < 10 && performance.now() - p.t < 350) {
        activate(pick(new THREE.Vector2((t.clientX / innerWidth) * 2 - 1, -(t.clientY / innerHeight) * 2 + 1)));
      }
    }
  }
}
canvas.addEventListener("touchend", endTouch);
canvas.addEventListener("touchcancel", endTouch);

// ── Floors and travel ────────────────────────────────────────────────────────

async function fade(fn) {
  $("fade").classList.add("on");
  await new Promise(r => setTimeout(r, 360));
  fn();
  renderer.render(scene, camera);
  $("fade").classList.remove("on");
}

function goTo(fi, x, z, yaw) {
  const same = fi === floorIdx && floor;
  const apply = () => {
    if (!same) buildFloor(fi);
    player.x = x ?? floor.spawn.x; player.z = z ?? floor.spawn.z;
    player.yaw = yaw ?? floor.spawn.yaw; player.pitch = 0;
    camera.position.set(player.x, EYE, player.z);
    camera.rotation.set(0, player.yaw, 0);
    stream();
  };
  return fade(apply);
}

function openFloors() {
  if (document.pointerLockElement) document.exitPointerLock();
  ui.floors = true;
  const list = $("floors-list");
  list.innerHTML = "";
  [...museum.floors.keys()].reverse().forEach(i => {
    const f = museum.floors[i];
    const b = document.createElement("button");
    b.className = i === floorIdx ? "current" : "";
    b.innerHTML = `<span class="lvl">${f.label}</span><span class="nm">${escapeHtml(f.name)}</span>` +
      `<span class="ct">${f.label === "G" ? "Lobby" : `${f.works.length} works`}</span>`;
    b.onclick = () => { closeFloors(); goTo(i); };
    list.appendChild(b);
  });
  $("floors").hidden = false;
}
function closeFloors() { ui.floors = false; $("floors").hidden = true; }
$("floors-close").onclick = closeFloors;
$("btn-floors").onclick = () => started && (ui.floors ? closeFloors() : openFloors());

// ── Map ──────────────────────────────────────────────────────────────────────

let mapFloor = 0, mapXform = null;

function openMap() {
  if (document.pointerLockElement) document.exitPointerLock();
  ui.map = true;
  mapFloor = floorIdx;
  $("map").hidden = false;
  const tabs = $("map-tabs");
  tabs.innerHTML = "";
  museum.floors.forEach((f, i) => {
    const b = document.createElement("button");
    b.textContent = f.label === "G" ? "G · Lobby" : `${f.label} · ${f.artist.replace(/\s+the\s+(Elder|Younger)$/i, "").split(" ").pop()}`;
    b.title = f.name;
    b.onclick = () => { mapFloor = i; drawMap(); };
    tabs.appendChild(b);
  });
  drawMap();
}
function closeMap() { ui.map = false; $("map").hidden = true; }
$("map-close").onclick = closeMap;
$("btn-map").onclick = () => started && (ui.map ? closeMap() : openMap());

function drawMap() {
  [...$("map-tabs").children].forEach((b, i) => b.classList.toggle("active", i === mapFloor));
  const c = $("map-canvas"), f = museum.floors[mapFloor];
  const cw = c.clientWidth, chMax = Math.min(innerHeight - 160, 620);
  const pad = 26;
  const s = Math.min((cw - 2 * pad) / f.size.w, (chMax - 2 * pad) / f.size.d);
  const ch = Math.round(f.size.d * s + 2 * pad);
  c.style.height = `${ch}px`;
  const dpr = devicePixelRatio;
  c.width = cw * dpr; c.height = ch * dpr;
  const g = c.getContext("2d");
  g.scale(dpr, dpr);
  const ox = (cw - f.size.w * s) / 2, oy = pad;
  mapXform = { s, ox, oy };
  const X = (x) => ox + x * s, Z = (z) => oy + z * s;

  for (const r of f.rooms) {
    g.fillStyle = mapFloor === floorIdx && r.id === roomIdx ? "rgba(217,183,122,0.13)" : "rgba(239,228,208,0.04)";
    g.fillRect(X(r.x0), Z(r.z0), (r.x1 - r.x0) * s, (r.z1 - r.z0) * s);
  }
  g.fillStyle = "#8a7d69";
  for (const b of f.walls) if (b.y0 < 0.5) g.fillRect(X(b.x0), Z(b.z0), Math.max(1, (b.x1 - b.x0) * s), Math.max(1, (b.z1 - b.z0) * s));
  g.fillStyle = "#d9b77a";
  for (const w of f.works) g.fillRect(X(w.x) - 1.5, Z(w.z) - 1.5, 3, 3);
  g.textAlign = "center"; g.textBaseline = "middle";
  for (const r of f.rooms) {
    const cx = X((r.x0 + r.x1) / 2), cz = Z((r.z0 + r.z1) / 2);
    g.fillStyle = "#efe4d0";
    g.font = `500 ${Math.max(cw < 500 ? 8 : 12, s * 0.9)}px ${SERIF}`;
    g.fillText(r.kind === "gallery" ? `${r.id} · ${r.title}` : r.title, cx, cz - 7);
    if (r.subtitle) { g.fillStyle = "#a99c88"; g.font = `italic ${Math.max(cw < 500 ? 7 : 11, s * 0.75)}px ${SERIF}`; g.fillText(r.subtitle, cx, cz + 10); }
  }
  // Elevator.
  g.fillStyle = "#6a6258";
  g.fillRect(X(f.elevator.x) - 3, Z(f.elevator.z) - s * 1.1, 6, s * 2.2);
  // You.
  if (mapFloor === floorIdx) {
    g.save();
    g.translate(X(player.x), Z(player.z));
    g.rotate(-player.yaw);
    g.fillStyle = "#ffd08a";
    g.beginPath(); g.moveTo(0, -9); g.lineTo(6, 7); g.lineTo(0, 3); g.lineTo(-6, 7); g.closePath(); g.fill();
    g.restore();
  }
}

$("map-canvas").addEventListener("click", (e) => {
  if (!mapXform) return;
  const rect = e.currentTarget.getBoundingClientRect();
  const x = (e.clientX - rect.left - mapXform.ox) / mapXform.s, z = (e.clientY - rect.top - mapXform.oy) / mapXform.s;
  const f = museum.floors[mapFloor];
  const r = f.rooms.find(r => x >= r.x0 && x <= r.x1 && z >= r.z0 && z <= r.z1);
  if (!r) return;
  closeMap();
  // Arrive in the middle of the room, looking at its first work.
  const first = f.works.find(w => w.room === r.id);
  const cx = (r.x0 + r.x1) / 2, cz = (r.z0 + r.z1) / 2 + (r.bench ? 1.2 : 0);
  const yaw = first ? Math.atan2(-(first.x - cx), -(first.z - cz)) : (mapFloor === floorIdx ? player.yaw : -Math.PI / 2);
  goTo(mapFloor, cx, cz, yaw);
});

// ── Close-up viewer ──────────────────────────────────────────────────────────

const vw = { i: 0, scale: 1, tx: 0, ty: 0, iw: 0, ih: 0, fit: 1 };
const vImg = $("viewer-img"), vStage = $("viewer-stage");

function openViewer(i) {
  if (document.pointerLockElement) document.exitPointerLock();
  ui.viewer = true;
  keys.clear();
  $("viewer").hidden = false;
  showWork(i);
}
function closeViewer() { ui.viewer = false; $("viewer").hidden = true; vImg.removeAttribute("src"); }
$("viewer-close").onclick = closeViewer;
$("viewer-prev").onclick = () => stepViewer(-1);
$("viewer-next").onclick = () => stepViewer(1);
function stepViewer(d) { showWork((vw.i + d + floor.works.length) % floor.works.length); }

function showWork(i) {
  vw.i = i;
  const w = floor.works[i];
  const k = Math.min(1, 4096 / Math.max(w.px[0], w.px[1]));
  vw.iw = Math.round(w.px[0] * k); vw.ih = Math.round(w.px[1] * k);
  vImg.style.width = `${vw.iw}px`; vImg.style.height = `${vw.ih}px`;
  // The sharp copy replaces the one already on the wall once it arrives.
  vImg.src = imgUrl(w, "md");
  const big = new Image();
  big.onload = () => { if (vw.i === i) vImg.src = big.src; };
  big.src = imgUrl(w, "lg");
  fitViewer();
  $("viewer-title").innerHTML = `<i>${escapeHtml(w.title)}</i>${w.year ? ` <em>${w.year}</em>` : ""}`;
  $("viewer-meta").textContent = [w.artist, w.medium, w.dims, w.collection].filter(Boolean).join("  ·  ");
  $("viewer-links").innerHTML = [w.commons && `<a href="${w.commons}" target="_blank" rel="noopener">Wikimedia Commons</a>`,
    w.wikidata && `<a href="${w.wikidata}" target="_blank" rel="noopener">Wikidata</a>`].filter(Boolean).join("");
}

function fitViewer() {
  const sw = vStage.clientWidth, sh = vStage.clientHeight;
  vw.fit = Math.min((sw - 40) / vw.iw, (sh - 40) / vw.ih);
  vw.scale = vw.fit;
  vw.tx = (sw - vw.iw * vw.scale) / 2; vw.ty = (sh - vw.ih * vw.scale) / 2;
  applyViewer();
}
function applyViewer() { vImg.style.transform = `translate(${vw.tx}px, ${vw.ty}px) scale(${vw.scale})`; }
function zoomAt(px, py, factor) {
  const ns = Math.max(vw.fit * 0.8, Math.min(vw.scale * factor, 3));
  vw.tx = px - (px - vw.tx) * (ns / vw.scale); vw.ty = py - (py - vw.ty) * (ns / vw.scale);
  vw.scale = ns;
  applyViewer();
}
addEventListener("resize", () => ui.viewer && fitViewer());
vStage.addEventListener("wheel", (e) => {
  e.preventDefault();
  const r = vStage.getBoundingClientRect();
  zoomAt(e.clientX - r.left, e.clientY - r.top, Math.exp(-e.deltaY * 0.0015));
}, { passive: false });
vStage.addEventListener("dblclick", (e) => {
  const r = vStage.getBoundingClientRect();
  if (vw.scale > vw.fit * 1.5) fitViewer(); else zoomAt(e.clientX - r.left, e.clientY - r.top, 1 / vw.scale);
});
const vPtrs = new Map();
let pinch = null;
vStage.addEventListener("pointerdown", (e) => {
  vStage.setPointerCapture(e.pointerId);
  vPtrs.set(e.pointerId, { x: e.clientX, y: e.clientY });
  vStage.classList.add("dragging");
  if (vPtrs.size === 2) {
    const [a, b] = [...vPtrs.values()];
    pinch = { d: Math.hypot(a.x - b.x, a.y - b.y) };
  }
});
vStage.addEventListener("pointermove", (e) => {
  const p = vPtrs.get(e.pointerId);
  if (!p) return;
  const r = vStage.getBoundingClientRect();
  if (vPtrs.size === 2 && pinch) {
    p.x = e.clientX; p.y = e.clientY;
    const [a, b] = [...vPtrs.values()];
    const d = Math.hypot(a.x - b.x, a.y - b.y);
    zoomAt((a.x + b.x) / 2 - r.left, (a.y + b.y) / 2 - r.top, d / pinch.d);
    pinch.d = d;
    return;
  }
  vw.tx += e.clientX - p.x; vw.ty += e.clientY - p.y;
  p.x = e.clientX; p.y = e.clientY;
  applyViewer();
});
const vUp = (e) => { vPtrs.delete(e.pointerId); if (vPtrs.size < 2) pinch = null; if (!vPtrs.size) vStage.classList.remove("dragging"); };
vStage.addEventListener("pointerup", vUp);
vStage.addEventListener("pointercancel", vUp);

// ── Remember where you were ──────────────────────────────────────────────────

function savePos() {
  if (!started || !floor) return;
  try { localStorage.setItem("gallery.pos", JSON.stringify({ f: floorIdx, x: player.x, z: player.z, yaw: player.yaw })); } catch {}
}
function savedPos() {
  try { const p = JSON.parse(localStorage.getItem("gallery.pos")); if (p && museum.floors[p.f]) return p; } catch {}
  return null;
}

// ── Main loop ────────────────────────────────────────────────────────────────

let last = performance.now(), streamAt = 0, hintAt = 0, saveAt = 0;
function frame(now) {
  requestAnimationFrame(frame);
  const dt = Math.min(0.05, (now - last) / 1000);
  last = now;
  if (!floor) return;
  if (started && !anyOverlay()) move(dt);
  const ri = roomAt(player.x, player.z);
  if (ri >= 0 && ri !== roomIdx) { roomIdx = ri; placeLamps(ri); }
  if (now > streamAt) { stream(); streamAt = now + 250; }
  if (now > hintAt) { updateHint(); hintAt = now + 120; }
  if (now > saveAt) { savePos(); saveAt = now + 2000; }
  if (ui.map && now % 500 < 20) drawMap();
  renderer.render(scene, camera);
}

async function main() {
  try {
    const res = await fetch("gallery.json");
    museum = await res.json();
  } catch {
    $("intro-sub").textContent = "Couldn't load the gallery. Has it been built?";
    return;
  }
  await document.fonts.load(`500 40px ${SERIF}`).catch(() => {});
  await document.fonts.load(`italic 400 40px ${SERIF}`).catch(() => {});
  const total = museum.floors.reduce((a, f) => a + (f.label === "G" ? 0 : f.works.length), 0);
  const artists = museum.floors.filter(f => f.artist && !/continued/.test(f.name)).length;
  $("intro-sub").textContent = `${total.toLocaleString()} works by ${artists} artists`;

  const saved = savedPos();
  buildFloor(saved ? saved.f : 0);
  Object.assign(player, saved ? { x: saved.x, z: saved.z, yaw: saved.yaw } : { ...floor.spawn });
  camera.position.set(player.x, EYE, player.z);
  camera.rotation.set(0, player.yaw, 0);
  stream();
  requestAnimationFrame(frame);

  const enter = $("enter");
  enter.disabled = false;
  if (saved) enter.textContent = "Continue";
  enter.onclick = () => {
    started = true;
    $("intro").hidden = true;
    if (!TOUCH) canvas.requestPointerLock?.()?.catch?.(() => {});
  };
}
main();

// For the console (and screenshots): gallery.goTo(floor, x, z, yaw), gallery.player.
window.gallery = { player, goTo: (f, x, z, yaw) => goTo(f, x, z, yaw), openViewer, openMap, get museum() { return museum; }, get floor() { return floor; } };
