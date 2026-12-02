// The walkable gallery. Layout comes from gallery.json (built by build.ts):
// this file only draws it, walks you around it, and loads each work's image
// as you get near it (a small copy from across the room, a sharp one up close).

import * as THREE from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import { createGarden, MOON_DIR, MOON_COLOR } from "./garden.js";

const $ = (id) => document.getElementById(id);
const TOUCH = matchMedia("(pointer: coarse)").matches;
if (TOUCH) document.body.classList.add("touch");

const EYE = 1.62, RADIUS = 0.3, WALK = 1.7, RUN = 3.6;
const REACH_ART = 7, REACH_ELEVATOR = 4.5;
const ART_TINT = 0xf3e6cf;          // warm, slightly dimmed: works lit by incandescent spots
const NEAR_M = 10, FAR_M = 34, DROP_M = 15, UNLOAD_M = 46;   // texture streaming distances
const CELL_W = 12, CELL_D = 10, WALL_T = 0.3;                // as in layout.ts

// ── Renderer ─────────────────────────────────────────────────────────────────

const renderer = new THREE.WebGLRenderer({ canvas: $("view"), antialias: true, powerPreference: "high-performance" });
const MAX_PR = Math.min(devicePixelRatio, TOUCH ? 1.5 : 2), MIN_PR = 0.75;
let pixelRatio = MAX_PR;
renderer.setPixelRatio(pixelRatio);
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.05;
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.shadowMap.autoUpdate = false;     // nothing that casts a shadow ever moves: drawn once per floor
renderer.autoClear = false;
const ANISO = renderer.capabilities.getMaxAnisotropy();

// Two scenes: the garden outside, then the gallery over it. Only the windows let the garden show.
const scene = new THREE.Scene();
scene.fog = new THREE.Fog(0x060504, 16, 52);
const garden = createGarden(renderer, { touch: TOUCH });
const camera = new THREE.PerspectiveCamera(TOUCH ? 74 : 66, 1, 0.05, 160);
camera.rotation.order = "YXZ";

let pxScale = 800;     // pixels per metre at 1 m away, for glows sized in metres
function resize() {
  renderer.setSize(innerWidth, innerHeight, false);
  camera.aspect = innerWidth / innerHeight;
  camera.updateProjectionMatrix();
  pxScale = (innerHeight * renderer.getPixelRatio()) / (2 * Math.tan((camera.fov * Math.PI) / 360));
}
addEventListener("resize", resize);
resize();

// Adaptive resolution: when most frames over ~1.5 s come in slower than 45 fps, draw a quarter
// fewer pixels per CSS pixel (2 → 1.75 → … → 0.75). It never steps back up within a visit, since
// with vsync a fast frame and a barely-fast-enough one look the same from here.
let adaptFrom = 0, adaptN = 0, adaptSlow = 0;
function adapt(now, ms) {
  if (now < adaptFrom || document.hidden || ms > 250) return;   // settling after a floor build, or a stall
  adaptN++;
  if (ms > 22) adaptSlow++;
  if (adaptN < 90) return;
  if (adaptSlow > 60 && pixelRatio > MIN_PR) {
    pixelRatio = Math.max(MIN_PR, pixelRatio - 0.25);
    renderer.setPixelRatio(pixelRatio);
    resize();
    adaptFrom = now + 500;
  }
  adaptN = adaptSlow = 0;
}

// Shadows are drawn on the first frame after a floor is built (each scene keeps its own).
let shadowsDirty = { garden: true, gallery: true }, gardenBuilt = false;
const frustum = new THREE.Frustum(), projView = new THREE.Matrix4();
let windowBoxes = [];
function render() {
  renderer.clear();
  camera.updateMatrixWorld();
  projView.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
  frustum.setFromProjectionMatrix(projView);
  if (windowBoxes.some(b => frustum.intersectsBox(b))) {
    renderer.shadowMap.needsUpdate = shadowsDirty.garden;
    shadowsDirty.garden = false;
    renderer.render(garden.scene, camera);
  }
  renderer.shadowMap.needsUpdate = shadowsDirty.gallery;
  shadowsDirty.gallery = false;
  renderer.render(scene, camera);
}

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

// Soft pool of light thrown on the wall around each work by a spot overhead: brightest a
// little above centre, with a crisper upper edge (the scallop a ceiling spot draws) and a
// long soft fall-off below.
const washTex = canvasTex(256, 256, (g, W, H) => {
  const img = g.createImageData(W, H);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const u = (x / W - 0.5) * 2, v = (y / H - 0.42) * 2;       // v < 0 is up
    const r = Math.hypot(u, v < 0 ? v * 1.35 : v * 0.82);
    const a = Math.max(0, 1 - r) ** 1.6;
    const i = (y * W + x) * 4;
    img.data[i] = img.data[i + 1] = img.data[i + 2] = 255; img.data[i + 3] = Math.round(a * 255);
  }
  g.putImageData(img, 0, 0);
}, false);

// The same light from a run of track lights: a band along a closely hung wall.
const bandTex = canvasTex(512, 256, (g, W, H) => {
  const img = g.createImageData(W, H);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const t = (y - H * 0.46) / (H * (y < H * 0.46 ? 0.17 : 0.27));
    const v = Math.exp(-t * t);
    const e = Math.min(1, x / (W * 0.12), (W - x) / (W * 0.12));
    const a = v * (e * e * (3 - 2 * e)) * (0.9 + 0.1 * Math.cos((x / W) * Math.PI * 14));   // a ripple where the spots overlap
    const i = (y * W + x) * 4;
    img.data[i] = img.data[i + 1] = img.data[i + 2] = 255; img.data[i + 3] = Math.round(a * 255);
  }
  g.putImageData(img, 0, 0);
}, false);

// A frame's shadow on the wall: a soft rectangle, its blur set by the drawn size.
const shadowTex = canvasTex(256, 256, (g, W, H) => {
  g.filter = "blur(14px)";
  g.fillStyle = "#000";
  g.fillRect(W * 0.16, H * 0.16, W * 0.68, H * 0.68);
}, false);

// Where two surfaces meet, less light reaches: a strip that fades from dark at the seam.
const seamTex = canvasTex(4, 128, (g, W, H) => {
  const grad = g.createLinearGradient(0, 0, 0, H);
  grad.addColorStop(0, "rgba(0,0,0,1)"); grad.addColorStop(0.35, "rgba(0,0,0,0.45)"); grad.addColorStop(1, "rgba(0,0,0,0)");
  g.fillStyle = grad; g.fillRect(0, 0, W, H);
}, false);

// The ceiling diffuser: lit glass, brightest at its heart, dimming toward a dark frame.
const diffuserTex = canvasTex(256, 192, (g, W, H) => {
  const grad = g.createRadialGradient(W / 2, H / 2, 0, W / 2, H / 2, W * 0.62);
  grad.addColorStop(0, "#a88a64"); grad.addColorStop(1, "#5e4932");
  g.fillStyle = "#2a2018"; g.fillRect(0, 0, W, H);
  g.fillStyle = grad; g.fillRect(5, 5, W - 10, H - 10);
  g.strokeStyle = "rgba(40,30,22,0.35)"; g.lineWidth = 1.5;     // the lay-light's glazing bars
  for (let k = 1; k < 6; k++) { g.beginPath(); g.moveTo((W * k) / 6, 5); g.lineTo((W * k) / 6, H - 5); g.stroke(); }
  for (let k = 1; k < 4; k++) { g.beginPath(); g.moveTo(5, (H * k) / 4); g.lineTo(W - 5, (H * k) / 4); g.stroke(); }
});

const M = {
  wall:    new THREE.MeshStandardMaterial({ color: 0x2e2622, roughness: 0.94 }),
  ceiling: new THREE.MeshStandardMaterial({ color: 0x1a1512, roughness: 1 }),
  // Oiled oak under a satin finish: a soft sheen that picks up the windows and the lit walls.
  floor:   new THREE.MeshStandardMaterial({ map: woodTex, roughness: 0.6, color: 0xa89584, envMapIntensity: 1.4 }),
  base:    new THREE.MeshStandardMaterial({ color: 0x14100d, roughness: 0.55 }),
  gilt:    new THREE.MeshStandardMaterial({ color: 0x5a4329, metalness: 0.75, roughness: 0.46, envMapIntensity: 0.6 }),
  black:   new THREE.MeshStandardMaterial({ color: 0x100d0b, roughness: 0.45 }),
  bronze:  new THREE.MeshStandardMaterial({ color: 0x2b241d, metalness: 0.65, roughness: 0.48 }),
  sill:    new THREE.MeshStandardMaterial({ color: 0x5e574f, roughness: 0.62 }),
  glass:   new THREE.MeshStandardMaterial({ color: 0x0c1218, roughness: 0.04, metalness: 0, transparent: true, opacity: 0.16,
                                            envMapIntensity: 1.1, depthWrite: false }),
  fixture: new THREE.MeshStandardMaterial({ color: 0x141210, metalness: 0.5, roughness: 0.5 }),
  lens:    new THREE.MeshBasicMaterial({ color: 0xffe2b8 }),
  frameShadow: new THREE.MeshBasicMaterial({ map: shadowTex, color: 0x000000, transparent: true, opacity: 0.62, depthWrite: false,
                                             polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1 }),
  seam:    new THREE.MeshBasicMaterial({ map: seamTex, color: 0x000000, transparent: true, opacity: 0.55, depthWrite: false,
                                         polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 }),
  mat:     new THREE.MeshBasicMaterial({ color: 0xbdb19a }),
  bench:   new THREE.MeshStandardMaterial({ color: 0x22160f, roughness: 0.72 }),
  benchLeg:new THREE.MeshStandardMaterial({ color: 0x0e0c0a, metalness: 0.6, roughness: 0.4 }),
  steel:   new THREE.MeshStandardMaterial({ color: 0x6a6258, metalness: 0.85, roughness: 0.32 }),
  steelDk: new THREE.MeshStandardMaterial({ color: 0x2a2622, metalness: 0.7, roughness: 0.5 }),
  button:  new THREE.MeshBasicMaterial({ color: 0xffc27a }),
  diffuser:new THREE.MeshBasicMaterial({ map: diffuserTex }),
  wash:    new THREE.MeshBasicMaterial({ map: washTex, color: 0xffc98e, transparent: true, opacity: 0.46,
                                         blending: THREE.AdditiveBlending, depthWrite: false }),
  band:    new THREE.MeshBasicMaterial({ map: bandTex, color: 0xffc98e, transparent: true, opacity: 0.4,
                                         blending: THREE.AdditiveBlending, depthWrite: false }),
  label:   new THREE.MeshBasicMaterial({ color: 0x8f8676 }),
};

// ── Lights ───────────────────────────────────────────────────────────────────
//
// The art is lit by its own spots (the washes on the wall). The room around it gets:
//  - a faint warm fill, and reflections of a dim, warm room (an environment map), so
//    gilt and steel and the floor's finish have something to catch;
//  - the ceiling's diffuser as a real area light: soft, falling off down the walls, with a
//    long glossy streak on the floor; the rooms either side get theirs so doorways glow;
//  - a few low warm lamps for the spill of the track lights on the walls;
//  - the moon, through the windows, the one light with shadows: the glazing bars draw on the floor.

scene.add(new THREE.HemisphereLight(0xffdcb0, 0x24180e, 1.0));
scene.environment = (() => {
  const env = new THREE.Scene();
  const box = new THREE.Mesh(new THREE.BoxGeometry(12, 4.6, 10), new THREE.MeshBasicMaterial({ color: 0x1c1510, side: THREE.BackSide }));
  box.position.y = 2.3;
  env.add(box);
  const panel = (w, h, color, x, y, z, ry, rx = 0) => {
    const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ color, side: THREE.DoubleSide }));
    m.position.set(x, y, z); m.rotation.set(rx, ry, 0);
    env.add(m);
  };
  panel(4.2, 3, 0xffd2a0, 0, 4.55, 0, 0, Math.PI / 2);           // the diffuser
  for (const x of [-4, -1.3, 1.3, 4]) panel(0.9, 1.1, 0xc99a68, x, 1.7, -4.95, 0);   // lit works
  for (const z of [-2.5, 2.5]) panel(0.9, 1.1, 0xc99a68, 5.95, 1.7, z, -Math.PI / 2);
  panel(2, 3, 0x2c3c5c, -5.95, 2.1, 0, Math.PI / 2);              // a window at night
  const pmrem = new THREE.PMREMGenerator(renderer);
  const tex = pmrem.fromScene(env, 0.02, 0.1, 50).texture;
  pmrem.dispose();
  return tex;
})();
scene.environmentIntensity = 0.55;

const PANEL_CD = 240;
const lamps = Array.from({ length: 4 }, () => {
  const l = new THREE.PointLight(0xffc589, 0, 0, 2);
  scene.add(l);
  return l;
});
// The ceiling diffusers: a wide, fully soft spot pointing straight down from each. (Area lights
// looked much the same but cost over half the frame on a Retina screen.)
const panels = Array.from({ length: 3 }, () => {
  const l = new THREE.SpotLight(0xffd6a6, 0, 0, 1.25, 1, 2);
  scene.add(l, l.target);
  return l;
});
const moonlight = new THREE.DirectionalLight(MOON_COLOR, 6);
moonlight.castShadow = true;
moonlight.shadow.mapSize.set(TOUCH ? 1024 : 2048, TOUCH ? 1024 : 2048);
moonlight.shadow.bias = -0.0004;
moonlight.shadow.normalBias = 0.02;
moonlight.shadow.radius = 2.5;
scene.add(moonlight, moonlight.target);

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
  if (s.style !== "door") return plaqueTexture(s);
  const ppm = 260, W = Math.min(2048, Math.round(s.w * ppm)), H = Math.round(W * s.h / s.w);
  return canvasTex(W, H, (g) => {
    g.fillStyle = "#e9dcc4";
    g.textBaseline = "middle";
    const u = H / s.h;                        // px per metre
    g.textAlign = "center";
    g.font = `500 ${0.17 * u}px ${SERIF}`;
    g.fillText(s.lines[0], W / 2, H * 0.36);
    if (s.lines[1]) {
      g.fillStyle = "#a8997f";
      g.font = `italic 400 ${0.12 * u}px ${SERIF}`;
      g.fillText(s.lines[1], W / 2, H * 0.74);
    }
  });
}

// A patinated bronze plate with gilt lettering: the hall's title ("plaque") or a list ("directory").
// Sizes are in metres; type that won't fit is narrowed to fit, never wrapped.
function plaqueTexture(s) {
  const u = 1400, W = Math.round(s.w * u), H = Math.round(s.h * u);
  return canvasTex(W, H, (g) => {
    const bg = g.createLinearGradient(0, 0, W, H);
    bg.addColorStop(0, "#3b2e22"); bg.addColorStop(0.55, "#2c2219"); bg.addColorStop(1, "#33271c");
    g.fillStyle = bg;
    g.fillRect(0, 0, W, H);
    g.strokeStyle = "rgba(214,184,128,0.55)";
    g.lineWidth = 0.0025 * u;
    const inset = 0.022 * u;
    g.strokeRect(inset, inset, W - 2 * inset, H - 2 * inset);
    g.textBaseline = "middle";
    const maxW = W - 0.1 * u;
    const text = (str, x, y, font, color, room = maxW) => {
      g.font = font;
      g.fillStyle = color;
      const m = g.measureText(str).width;
      if (m > room) { g.save(); g.translate(x, y); g.scale(room / m, 1); g.fillText(str, 0, 0); g.restore(); }
      else g.fillText(str, x, y);
    };
    const GILT = "#e4cf9f", SOFT = "#bfa982";
    if (s.style === "plaque") {
      g.textAlign = "center";
      const [title, ...rest] = s.lines.filter(Boolean);
      const rows = [[title, `500 ${0.07 * u}px ${SERIF}`, GILT, 0.1],
        ...rest.map(l => /^Floor /.test(l)
          ? [l.toUpperCase(), `500 ${0.02 * u}px -apple-system, "Helvetica Neue", sans-serif`, SOFT, 0.05]
          : [l, `italic 400 ${0.034 * u}px ${SERIF}`, SOFT, 0.05])];
      const total = rows.reduce((a, r) => a + r[3], 0);
      let y = (H - total * u) / 2;
      for (const [str, font, color, lh] of rows) {
        if (/sans-serif/.test(font)) g.letterSpacing = `${0.004 * u}px`;
        text(str, W / 2, y + (lh * u) / 2, font, color);
        g.letterSpacing = "0px";
        y += lh * u;
      }
    } else {
      g.textAlign = "left";
      const pad = 0.05 * u, [head, ...rows] = s.lines.filter(Boolean);
      text(head, pad, 0.075 * u, `500 ${0.042 * u}px ${SERIF}`, GILT);
      // "3   Paintings III  ·  1500–1508": the first column lines up.
      const font = `400 ${0.029 * u}px ${SERIF}`;
      g.font = font;
      const cols = rows.map(l => l.match(/^(\S+(?: \S+)?)\s{3,}(.*)$/) ?? [null, "", l]);
      const colW = Math.max(0, ...cols.map(c => c[1] ? g.measureText(c[1]).width : 0));
      const gap = colW ? 0.025 * u : 0;
      cols.forEach(([, a, b], i) => {
        const y = (0.16 + 0.052 * i) * u;
        if (a) text(a, pad, y, font, SOFT);
        text(b, pad + colW + gap, y, font, GILT, maxW - colW - gap);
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
  windowBoxes = [];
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
  adaptFrom = performance.now() + 3000;    // shaders compile and textures upload: not a fair sample
  clearFloor();
  floorIdx = i;
  floor = museum.floors[i];
  group = new THREE.Group();
  scene.add(group);
  const H = museum.height;

  // Floor and ceiling: only over the rooms, so the garden shows where there are none.
  const groundGeos = [], ceilGeos = [];
  for (const r of floor.rooms) {
    const x0 = r.x0 - WALL_T / 2, x1 = r.x1 + WALL_T / 2, z0 = r.z0 - WALL_T / 2, z1 = r.z1 + WALL_T / 2;
    const gg = new THREE.PlaneGeometry(x1 - x0, z1 - z0).rotateX(-Math.PI / 2).translate((x0 + x1) / 2, 0, (z0 + z1) / 2);
    const uv = gg.attributes.uv, pos = gg.attributes.position;
    for (let i = 0; i < uv.count; i++) uv.setXY(i, pos.getX(i) / 4, -pos.getZ(i) / 4);   // planks continuous room to room
    groundGeos.push(gg);
    ceilGeos.push(new THREE.BoxGeometry(x1 - x0, 0.2, z1 - z0).translate((x0 + x1) / 2, H + 0.1, (z0 + z1) / 2));
  }
  const ground = mergedMesh(groundGeos, M.floor), ceil = mergedMesh(ceilGeos, M.ceiling);
  ground.receiveShadow = true;
  ceil.castShadow = true;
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
    if (!mesh) continue;
    mesh.castShadow = mat !== M.diffuser;
    mesh.receiveShadow = true;
    group.add(mesh);
  }

  buildWindows();
  buildSeams();
  buildElevator();

  // Signs.
  for (const s of floor.signs) {
    const tex = track(signTexture(s));
    if (s.style === "door") {
      const mesh = new THREE.Mesh(track(new THREE.PlaneGeometry(s.w, s.h)),
        track(new THREE.MeshBasicMaterial({ map: tex, transparent: true, depthWrite: false })));
      mesh.position.set(s.x, s.y, s.z);
      mesh.rotation.y = s.rot;
      mesh.translateZ(0.012);
      group.add(mesh);
      continue;
    }
    // A plaque: a thin bronze plate standing off the wall, with a soft shadow under it.
    tex.anisotropy = ANISO;
    const face = track(new THREE.MeshStandardMaterial({ map: tex, metalness: 0.35, roughness: 0.42, envMapIntensity: 1.2 }));
    const plate = new THREE.Mesh(track(new THREE.BoxGeometry(s.w, s.h, 0.012)), [M.bronze, M.bronze, M.bronze, M.bronze, face, M.bronze]);
    plate.position.set(s.x, s.y, s.z);
    plate.rotation.y = s.rot;
    plate.translateZ(0.008);
    const shadow = new THREE.Mesh(track(new THREE.PlaneGeometry(s.w / 0.68 + 0.03, s.h / 0.68 + 0.05)), M.frameShadow);
    shadow.position.set(s.x, s.y - 0.025, s.z);
    shadow.rotation.y = s.rot;
    shadow.translateZ(0.002);
    group.add(plate, shadow);
  }

  // Works: frames, mats, wall washes and labels merged per material; one mesh per image.
  const frameGeos = { gilt: [], black: [] }, matGeos = [], washGeos = [], shadowGeos = [];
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

    // Its shadow on the wall, from the spot above: dropped a little, and softer below.
    const sg = new THREE.PlaneGeometry(ow / 0.68 + 0.06, oh / 0.68 + 0.1);
    sg.applyMatrix4(at(0, -0.035 - 0.01 * oh, 0.002));
    shadowGeos.push(sg);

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
  for (const [geos, mat] of [[shadowGeos, M.frameShadow], [frameGeos.gilt, M.gilt], [frameGeos.black, M.black], [matGeos, M.mat],
                             [washGeos, M.wash], [bandGeos, M.band]]) {
    const mesh = mergedMesh(geos, mat);
    if (mesh) group.add(mesh);
  }
  buildTrackLights();

  // The moon: its shadows cover the whole floor; the garden is laid out around it.
  const cx = floor.size.w / 2, cz = floor.size.d / 2, ext = Math.max(floor.size.w, floor.size.d) / 2 + 4;
  moonlight.target.position.set(cx, 0, cz);
  moonlight.position.set(cx, 0, cz).addScaledVector(MOON_DIR, 60);
  Object.assign(moonlight.shadow.camera, { left: -ext, right: ext, top: ext, bottom: -ext, near: 1, far: 140 });
  moonlight.shadow.camera.updateProjectionMatrix();
  // One garden for the building, built with the first floor; each floor sees it from its own height.
  if (!gardenBuilt) { garden.build(museum, { cellW: CELL_W, cellD: CELL_D, wallT: WALL_T, storey: museum.storey ?? 5.2 }); gardenBuilt = true; }
  garden.setLevel(i * (museum.storey ?? 5.2));
  shadowsDirty = { garden: true, gallery: true };
  roomIdx = -1;
}

// A frame in each window: bronze bars, glass, a stone sill. Where the moon shines in, a faint
// shaft of light through the air, from the opening down to the patch it lights on the floor.
function buildWindows() {
  const bronze = [], glass = [], sill = [], shafts = [];
  const root = new THREE.Object3D(), local = new THREE.Matrix4();
  const travel = MOON_DIR.clone().negate();     // the way moonlight goes
  for (const w of floor.windows) {
    root.position.set(w.x, 0, w.z); root.rotation.set(0, w.rot, 0); root.updateMatrix();
    const at = (x, y, z) => new THREE.Matrix4().multiplyMatrices(root.matrix, local.makeTranslation(x, y, z));
    const hw = w.w / 2, h = w.head - w.sill, my = (w.sill + w.head) / 2, mz = -WALL_T / 2;
    const bar = 0.07, mun = 0.035;
    bronze.push(boxGeo(w.w, bar, 0.09, at(0, w.head - bar / 2, mz)), boxGeo(w.w, bar, 0.09, at(0, w.sill + bar / 2, mz)),
                boxGeo(bar, h, 0.09, at(-hw + bar / 2, my, mz)), boxGeo(bar, h, 0.09, at(hw - bar / 2, my, mz)),
                boxGeo(0.05, h, 0.07, at(0, my, mz)));                       // where the casements meet
    for (let k = 1; k < 4; k++) bronze.push(boxGeo(w.w - 2 * bar, mun, 0.05, at(0, w.sill + (h * k) / 4, mz)));
    for (const sx of [-1, 1]) bronze.push(boxGeo(mun, h, 0.05, at(sx * hw / 2, my, mz)));
    const gg = new THREE.PlaneGeometry(w.w - 2 * bar, h - 2 * bar);
    gg.applyMatrix4(at(0, my, mz));
    glass.push(gg);
    sill.push(boxGeo(w.w + 0.16, 0.05, WALL_T / 2 + 0.09, at(0, w.sill + 0.025, -WALL_T / 4 + 0.045)));
    windowBoxes.push(new THREE.Box3().setFromBufferAttribute(gg.attributes.position).expandByScalar(0.3));

    // The shaft: each corner of the opening, carried along the moonlight to the floor or a wall.
    const n = new THREE.Vector3(Math.sin(w.rot), 0, Math.cos(w.rot));
    if (n.dot(travel) <= 0.05) continue;
    const room = floor.rooms[w.room];
    const ends = (p) => {
      let t = p.y / -travel.y;
      for (const [k, lo, hi] of [["x", room.x0, room.x1], ["z", room.z0, room.z1]]) {
        const v = travel[k];
        if (v > 1e-6) t = Math.min(t, (hi - p[k]) / v);
        if (v < -1e-6) t = Math.min(t, (lo - p[k]) / v);
      }
      return p.clone().addScaledVector(travel, Math.max(0, t));
    };
    const c = [[-hw, w.head], [hw, w.head], [hw, w.sill], [-hw, w.sill]].map(([x, y]) => new THREE.Vector3(x, y, 0).applyMatrix4(root.matrix));
    const e = c.map(ends);
    const pos = [], fade = [], across = [];
    for (let k = 0; k < 4; k++) {
      const a = c[k], b = c[(k + 1) % 4], ea = e[k], eb = e[(k + 1) % 4];
      pos.push(...a.toArray(), ...b.toArray(), ...eb.toArray(), ...a.toArray(), ...eb.toArray(), ...ea.toArray());
      fade.push(0, 0, 1, 0, 1, 1);
      across.push(0, 1, 1, 0, 1, 0);
    }
    const sgeo = new THREE.BufferGeometry();
    sgeo.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
    sgeo.setAttribute("aT", new THREE.Float32BufferAttribute(fade, 1));
    sgeo.setAttribute("aU", new THREE.Float32BufferAttribute(across, 1));
    shafts.push(sgeo);
  }
  for (const [geos, mat, cast] of [[bronze, M.bronze, true], [sill, M.sill, true], [glass, M.glass, false]]) {
    const mesh = mergedMesh(geos, mat);
    if (!mesh) continue;
    mesh.castShadow = cast; mesh.receiveShadow = mat !== M.glass;
    group.add(mesh);
  }
  const shaftMesh = mergedMesh(shafts, shaftMaterial);
  if (shaftMesh) { shaftMesh.renderOrder = 2; group.add(shaftMesh); }
}

const shaftMaterial = new THREE.ShaderMaterial({
  transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide,
  uniforms: { uTime: { value: 0 }, uColor: { value: new THREE.Color(MOON_COLOR) }, uStrength: { value: 0.09 } },
  vertexShader: `attribute float aT, aU; varying float vT, vU; varying vec3 vW;
    void main() { vT = aT; vU = aU; vec4 w = modelMatrix * vec4(position, 1.0); vW = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }`,
  fragmentShader: `uniform float uTime, uStrength; uniform vec3 uColor; varying float vT, vU; varying vec3 vW;
    void main() {
      // brightest at the window, gone by the floor; soft along each face's edges, so the
      // shaft has no hard outline
      float fall = pow(1.0 - vT, 1.6) * smoothstep(0.0, 0.06, vT + 0.02);
      fall *= smoothstep(0.0, 0.35, vU) * smoothstep(1.0, 0.65, vU);
      // A beam you are standing in can't be seen as one; and a sheet seen face-on is thin air.
      vec3 toEye = cameraPosition - vW;
      vec3 n = normalize(cross(dFdx(vW), dFdy(vW)));
      fall *= smoothstep(1.2, 4.0, length(toEye)) * (0.25 + 0.75 * (1.0 - abs(dot(n, normalize(toEye)))));
      // slow drifting unevenness, as of dust in the air
      float dust = 0.72 + 0.28 * sin(vW.x * 2.3 + uTime * 0.11) * sin(vW.y * 3.1 - uTime * 0.07) * sin(vW.z * 2.7 + uTime * 0.09);
      gl_FragColor = vec4(uColor * uStrength * fall * dust, 1.0);
    }`,
});

// Shading where surfaces meet: along the foot and head of every wall, and up each corner.
function buildSeams() {
  const H = museum.height, geos = [];
  // A strip with its dark edge from a to b, fading over `w` toward `dir`.
  const strip = (a, b, dir, w) => {
    const c = b.clone().addScaledVector(dir, w), d = a.clone().addScaledVector(dir, w);
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.Float32BufferAttribute([...a.toArray(), ...b.toArray(), ...c.toArray(), ...a.toArray(), ...c.toArray(), ...d.toArray()], 3));
    g.setAttribute("uv", new THREE.Float32BufferAttribute([0, 1, 1, 1, 1, 0, 0, 1, 1, 0, 0, 0], 2));
    geos.push(g);
  };
  const V = (x, y, z) => new THREE.Vector3(x, y, z);
  const UP = V(0, 1, 0), DOWN = V(0, -1, 0);
  for (const r of floor.rooms) {
    // Each wall: start and end corners (seen from inside), and the direction into the room.
    const faces = {
      N: [V(r.x0, 0, r.z0), V(r.x1, 0, r.z0), V(0, 0, 1)], E: [V(r.x1, 0, r.z0), V(r.x1, 0, r.z1), V(-1, 0, 0)],
      S: [V(r.x1, 0, r.z1), V(r.x0, 0, r.z1), V(0, 0, -1)], W: [V(r.x0, 0, r.z1), V(r.x0, 0, r.z0), V(1, 0, 0)],
    };
    for (const [f, [a, b, inward]] of Object.entries(faces)) {
      const len = a.distanceTo(b), u = b.clone().sub(a).divideScalar(len);
      const spans = r.doors.some(d => d.face === f) ? [[0, len / 2 - 1.1], [len / 2 + 1.1, len]] : [[0, len]];
      for (const [s0, s1] of spans) {
        const p = a.clone().addScaledVector(u, s0), q = a.clone().addScaledVector(u, s1);
        const o = inward.clone().multiplyScalar(0.003);
        strip(p.clone().add(o).setY(0.003), q.clone().add(o).setY(0.003), inward, 0.4);                  // on the floor
        strip(p.clone().add(o).setY(0.12), q.clone().add(o).setY(0.12), UP, 0.35);                         // above the skirting
        strip(p.clone().add(o).setY(H - 0.003), q.clone().add(o).setY(H - 0.003), inward, 0.6);            // on the ceiling
        strip(p.clone().add(o).setY(H), q.clone().add(o).setY(H), DOWN, 0.5);                              // top of the wall
      }
      // Up the corner at this wall's start, on this wall.
      const o = inward.clone().multiplyScalar(0.003);
      strip(a.clone().add(o).setY(H), a.clone().add(o).setY(0), u, 0.35);
      strip(b.clone().add(o).setY(0), b.clone().add(o).setY(H), u.clone().negate(), 0.35);
    }
  }
  const mesh = mergedMesh(geos, M.seam);
  if (mesh) { mesh.renderOrder = 1; group.add(mesh); }
}

// Track lights on the ceiling: a rail round each gallery, a spot on it aimed at each work.
function buildTrackLights() {
  const H = museum.height, OFF = 1.15, rails = [], spots = [];
  for (const r of floor.rooms) {
    if (r.kind !== "gallery") continue;
    const x0 = r.x0 + OFF, x1 = r.x1 - OFF, z0 = r.z0 + OFF, z1 = r.z1 - OFF, y = H - 0.03;
    rails.push(new THREE.BoxGeometry(x1 - x0, 0.03, 0.04).translate((x0 + x1) / 2, y, z0), new THREE.BoxGeometry(x1 - x0, 0.03, 0.04).translate((x0 + x1) / 2, y, z1),
               new THREE.BoxGeometry(0.04, 0.03, z1 - z0).translate(x0, y, (z0 + z1) / 2), new THREE.BoxGeometry(0.04, 0.03, z1 - z0).translate(x1, y, (z0 + z1) / 2));
  }
  let last = null;
  for (const w of floor.works) {
    if (floor.rooms[w.room].kind !== "gallery") continue;
    const n = new THREE.Vector3(Math.sin(w.rot), 0, Math.cos(w.rot));
    const p = new THREE.Vector3(w.x, H - 0.16, w.z).addScaledVector(n, OFF);
    if (last && last.distanceTo(p) < 0.75) continue;       // closely hung: one spot lights a few
    last = p;
    spots.push({ p, aim: new THREE.Vector3(w.x, w.y + 0.1, w.z) });
  }
  const railMesh = mergedMesh(rails, M.fixture);
  if (railMesh) group.add(railMesh);
  if (!spots.length) return;
  const body = track(new THREE.CylinderGeometry(0.045, 0.038, 0.18, 12).rotateX(Math.PI / 2));
  const lens = track(new THREE.CircleGeometry(0.034, 12).translate(0, 0, 0.091));
  const stem = track(new THREE.CylinderGeometry(0.008, 0.008, 0.13, 6));
  const bodies = new THREE.InstancedMesh(body, M.fixture, spots.length), lenses = new THREE.InstancedMesh(lens, M.lens, spots.length);
  const stems = new THREE.InstancedMesh(stem, M.fixture, spots.length);
  const o = new THREE.Object3D();
  spots.forEach(({ p, aim }, k) => {
    o.position.copy(p); o.lookAt(aim); o.updateMatrix();
    bodies.setMatrixAt(k, o.matrix); lenses.setMatrixAt(k, o.matrix);
    o.position.set(p.x, H - 0.09, p.z); o.rotation.set(0, 0, 0); o.updateMatrix();
    stems.setMatrixAt(k, o.matrix);
  });
  for (const m of [bodies, lenses, stems]) { m.computeBoundingSphere(); group.add(m); disposables.push(m); }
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
  // Low warm lamps toward the walls: the spill of the track lights.
  [[0.2, 0.22], [0.8, 0.22], [0.2, 0.78], [0.8, 0.78]].forEach(([u, v], k) => {
    lamps[k].position.set(r.x0 + u * w, H - 1.1, r.z0 + v * d);
    lamps[k].intensity = 20 * Math.min(1, Math.sqrt((w * d) / 110));   // gentler in a small room
  });
  // The diffusers: this room's, and dimmer, the rooms either side, so the doorways glow.
  [[ri, PANEL_CD], [ri - 1, PANEL_CD * 0.56], [ri + 1, PANEL_CD * 0.56]].forEach(([n, power], k) => {
    const nr = floor.rooms[n], l = panels[k];
    if (!nr) { l.intensity = 0; return; }
    const cx = (nr.x0 + nr.x1) / 2, cz = (nr.z0 + nr.z1) / 2;
    l.position.set(cx, H - 0.05, cz);
    l.target.position.set(cx, 0, cz);
    l.target.updateMatrixWorld();
    l.intensity = power * Math.sqrt(((nr.x1 - nr.x0) * (nr.z1 - nr.z0)) / 120);   // bigger rooms, bigger diffusers
  });
  // Light the garden lanterns outside this room's windows (or the nearest ones).
  const near = floor.windows.filter(wn => Math.abs(wn.room - ri) <= 1).map(wn => new THREE.Vector3(wn.x, 1.8, wn.z));
  garden.focus(near.length ? near : [new THREE.Vector3((r.x0 + r.x1) / 2, 1.8, (r.z0 + r.z1) / 2)]);
  const name = r.kind === "gallery" ? `${r.id} · ${r.title}` : r.title;
  $("where-room").textContent = name + (r.subtitle ? ` · ${r.subtitle}` : "");
  $("where-floor").textContent = floor.label === "G" ? "Ground floor" : `Floor ${floor.label} · ${floor.artist}`;
}

// ── Streaming the images ─────────────────────────────────────────────────────

let inflight = 0;
// Decoded images wait here and go to the GPU one per frame, so walking up to a wall of works
// doesn't freeze while several big pictures upload at once.
const uploads = [];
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
// Commons only serves set widths, so a tall work gets a narrower one: a 1920-wide copy of a
// tall panel is ~5000 px high, three times the pixels, and its upload stalls a frame by 100 ms.
const COMMONS_PX = { sm: 500, md: 1920, lg: 3840 };
const COMMONS_STEPS = [250, 330, 500, 960, 1280, 1920, 3840];
function commonsWidth(w, size) {
  const want = COMMONS_PX[size], tall = w.px ? Math.max(1, w.px[1] / w.px[0]) : 1;
  return COMMONS_STEPS.filter(s => s <= want && s * tall <= want * 1.15).pop() ?? COMMONS_STEPS[0];
}
const imgUrl = (w, size) => w.thumb ? w.thumb.replace("{px}", commonsWidth(w, size)) : `img/${size}/${w.id}.jpg`;

function load(i, size) {
  const s = workState[i];
  s.loading.add(size);
  inflight++;
  const myFloor = floorIdx;
  // Decode (and colour-convert) off the main thread into an ImageBitmap, which uploads without
  // decoding again. A plain <img> gets re-decoded at upload when the JPEG has a colour profile,
  // as Wikimedia's often do, freezing the frame.
  decodeImage(imgUrl(floor.works[i], size)).then((src) => {
    inflight--;
    uploads.push(() => {
      if (myFloor !== floorIdx || workState[i] !== s) { src.close?.(); return; }
      s.loading.delete(size);
      const t = new THREE.Texture(src);
      if (src.close) {       // ImageBitmaps can't be flipped at upload: flip the texture coordinates
        t.flipY = false; t.repeat.y = -1; t.offset.y = 1;
        t.addEventListener("dispose", () => src.close());
      }
      t.colorSpace = THREE.SRGBColorSpace;
      t.anisotropy = ANISO;
      t.needsUpdate = true;
      s[size]?.dispose();
      s[size] = t;
      setArtMap(i);
      renderer.initTexture(t);    // upload now, in this frame's slot, not whenever it's first seen
    });
  }, () => { inflight--; s.loading.delete(size); });
}

const BITMAPS = typeof createImageBitmap === "function";
async function decodeImage(url) {
  if (BITMAPS) {
    const res = await fetch(url, { mode: "cors" });
    if (!res.ok) throw new Error(res.status);
    return createImageBitmap(await res.blob());
  }
  const img = new Image();
  img.crossOrigin = "anonymous";
  img.src = url;
  await img.decode();
  return img;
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
  render();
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
  // Windows: a pale line in the wall.
  g.strokeStyle = "#8fa6d6"; g.lineWidth = 2.5;
  for (const w of f.windows ?? []) {
    const ax = Math.cos(w.rot) * w.w / 2, az = -Math.sin(w.rot) * w.w / 2;
    const ox = -Math.sin(w.rot) * 0.15, oz = -Math.cos(w.rot) * 0.15;
    g.beginPath(); g.moveTo(X(w.x + ox - ax), Z(w.z + oz - az)); g.lineTo(X(w.x + ox + ax), Z(w.z + oz + az)); g.stroke();
  }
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
  adapt(now, now - last);
  const dt = Math.min(0.05, (now - last) / 1000);
  last = now;
  if (!floor) return;
  if (started && !anyOverlay()) move(dt);
  const ri = roomAt(player.x, player.z);
  if (ri >= 0 && ri !== roomIdx) { roomIdx = ri; placeLamps(ri); }
  if (now > streamAt) { stream(); streamAt = now + 250; }
  uploads.shift()?.();
  if (now > hintAt) { updateHint(); hintAt = now + 120; }
  if (now > saveAt) { savePos(); saveAt = now + 2000; }
  if (ui.map && now % 500 < 20) drawMap();
  garden.update(camera, now / 1000, pxScale);
  shaftMaterial.uniforms.uTime.value = now / 1000;
  render();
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

// For the console (and screenshots): gallery.goTo(floor, x, z, yaw), gallery.player, and the
// scenes, renderer and camera for poking at the lighting.
window.gallery = { player, goTo: (f, x, z, yaw) => goTo(f, x, z, yaw), openViewer, openMap, get museum() { return museum; }, get floor() { return floor; },
  scene, garden, renderer, camera, THREE, get pixelRatio() { return pixelRatio; } };
