// The night garden outside the windows. It is a scene of its own, lit only by the moon and
// its lanterns, drawn before the gallery: the gallery's walls then cover all of it except
// what the windows show, and neither scene's lights spill into the other.
//
// Each window looks down its own vista (an allée of cypresses, a reflecting pool, a parterre,
// a specimen tree), joined by a gravel walk around the building; woods close the view beyond.
// There is one garden for the whole building, laid out around every floor's windows; on an
// upper floor it is lowered by that floor's height, so you look down on it.

import * as THREE from "three";
import { mergeGeometries, mergeVertices } from "three/addons/utils/BufferGeometryUtils.js";

// Low in the north-west sky, where most of the windows look (layout.ts prefers those walls).
const EL = (24 * Math.PI) / 180, AZ = (35 * Math.PI) / 180;   // AZ: west of north
export const MOON_DIR = new THREE.Vector3(-Math.cos(EL) * Math.sin(AZ), Math.sin(EL), -Math.cos(EL) * Math.cos(AZ));
export const MOON_COLOR = 0x9fb6ff;

const FOG = 0x0a111d;

function rng(seed) {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function canvasTex(w, h, draw, aniso, srgb = true) {
  const c = document.createElement("canvas");
  c.width = w; c.height = h;
  draw(c.getContext("2d"), w, h);
  const t = new THREE.CanvasTexture(c);
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = aniso;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  return t;
}

// Speckle a texture with many small marks.
function speckle(g, W, H, n, r, pick, seed) {
  const rnd = rng(seed);
  for (let i = 0; i < n; i++) {
    g.fillStyle = pick(rnd);
    const x = rnd() * W, y = rnd() * H, s = r * (0.4 + rnd());
    g.beginPath(); g.ellipse(x, y, s, s * (0.5 + rnd() * 0.6), rnd() * Math.PI, 0, Math.PI * 2); g.fill();
  }
}

function textures(aniso) {
  const lawn = canvasTex(512, 512, (g, W, H) => {
    g.fillStyle = "#33452c"; g.fillRect(0, 0, W, H);
    const rnd = rng(3);
    for (let i = 0; i < 40; i++) {           // soft patches
      const x = rnd() * W, y = rnd() * H, r = 40 + rnd() * 90;
      const gr = g.createRadialGradient(x, y, 0, x, y, r);
      gr.addColorStop(0, `rgba(${rnd() < 0.5 ? "20,30,16" : "70,88,52"},0.35)`); gr.addColorStop(1, "rgba(0,0,0,0)");
      g.fillStyle = gr; g.fillRect(x - r, y - r, 2 * r, 2 * r);
    }
    for (let i = 0; i < 14000; i++) {        // blades
      const x = rnd() * W, y = rnd() * H, l = 3 + rnd() * 5, a = -Math.PI / 2 + (rnd() - 0.5) * 0.9;
      g.strokeStyle = `hsla(${90 + rnd() * 25}, ${25 + rnd() * 20}%, ${12 + rnd() * 22}%, 0.7)`;
      g.lineWidth = 1;
      g.beginPath(); g.moveTo(x, y); g.lineTo(x + Math.cos(a) * l, y + Math.sin(a) * l); g.stroke();
    }
  }, aniso);
  const gravel = canvasTex(512, 512, (g, W, H) => {
    g.fillStyle = "#8a8172"; g.fillRect(0, 0, W, H);
    speckle(g, W, H, 9000, 2.6, (r) => `hsl(${30 + r() * 20}, ${6 + r() * 10}%, ${36 + r() * 34}%)`, 5);
    speckle(g, W, H, 3000, 1.6, () => "rgba(30,26,22,0.6)", 6);
  }, aniso);
  const paving = canvasTex(512, 512, (g, W, H) => {
    const rnd = rng(9);
    g.fillStyle = "#4c463f"; g.fillRect(0, 0, W, H);
    const rows = 4, rh = H / rows;
    for (let r = 0; r < rows; r++) {
      let x = r % 2 ? -rh * 0.6 : 0;
      while (x < W) {
        const w = rh * (1 + Math.floor(rnd() * 2) * 0.5);
        g.fillStyle = `hsl(${30 + rnd() * 12}, ${6 + rnd() * 6}%, ${48 + rnd() * 12}%)`;
        g.fillRect(x + 3, r * rh + 3, w - 6, rh - 6);
        x += w;
      }
    }
    speckle(g, W, H, 5000, 1.2, (r) => `rgba(${r() < 0.5 ? "20,18,16" : "200,190,175"},0.18)`, 10);
  }, aniso);
  const leaf = canvasTex(256, 256, (g, W, H) => {
    g.fillStyle = "#1c2a1a"; g.fillRect(0, 0, W, H);
    speckle(g, W, H, 5000, 3.2, (r) => `hsl(${95 + r() * 40}, ${22 + r() * 22}%, ${10 + r() * 24}%)`, 12);
    speckle(g, W, H, 1500, 2, () => "rgba(4,8,4,0.6)", 13);
  }, aniso);
  const stone = canvasTex(256, 256, (g, W, H) => {
    g.fillStyle = "#a8a297"; g.fillRect(0, 0, W, H);
    speckle(g, W, H, 4000, 1.4, (r) => `rgba(${r() < 0.5 ? "60,56,50" : "235,230,220"},0.15)`, 14);
  }, aniso);
  const glow = canvasTex(128, 128, (g, W) => {
    const gr = g.createRadialGradient(W / 2, W / 2, 0, W / 2, W / 2, W / 2);
    gr.addColorStop(0, "rgba(255,255,255,1)"); gr.addColorStop(0.25, "rgba(255,255,255,0.45)");
    gr.addColorStop(0.6, "rgba(255,255,255,0.1)"); gr.addColorStop(1, "rgba(255,255,255,0)");
    g.fillStyle = gr; g.fillRect(0, 0, W, W);
  }, aniso, false);
  glow.wrapS = glow.wrapT = THREE.ClampToEdgeWrapping;
  return { lawn, gravel, paving, leaf, stone, glow };
}

// ── Shapes ───────────────────────────────────────────────────────────────────

// A lumpy ball of foliage: an icosphere pushed in and out by smooth noise.
function blob(detail, seed) {
  let g = new THREE.IcosahedronGeometry(1, detail);
  g.deleteAttribute("normal");
  g = mergeVertices(g);
  const p = g.attributes.position, v = new THREE.Vector3();
  const r = rng(seed), k = [r() * 6, r() * 6, r() * 6];
  for (let i = 0; i < p.count; i++) {
    v.fromBufferAttribute(p, i);
    const n = Math.sin(v.x * 3.1 + k[0]) * Math.sin(v.y * 2.7 + k[1]) * Math.sin(v.z * 3.3 + k[2]);
    const m = Math.sin(v.x * 7.3 + k[1]) * Math.sin(v.y * 6.1 + k[2]) * Math.sin(v.z * 6.9 + k[0]);
    v.multiplyScalar(1 + 0.16 * n + 0.06 * m);
    p.setXYZ(i, v.x, v.y, v.z);
  }
  g.computeVertexNormals();
  return g;
}

function cypressGeo() {
  const prof = [[0, 0], [0.32, 0.04], [0.48, 0.18], [0.5, 0.32], [0.44, 0.55], [0.32, 0.76], [0.16, 0.92], [0.02, 1]];
  let g = new THREE.LatheGeometry(prof.map(([r, y]) => new THREE.Vector2(r, y)), 9);
  g.deleteAttribute("normal");
  g = mergeVertices(g);
  const p = g.attributes.position, v = new THREE.Vector3();
  for (let i = 0; i < p.count; i++) {
    v.fromBufferAttribute(p, i);
    const n = 1 + 0.12 * Math.sin(v.y * 23) * Math.sin(Math.atan2(v.z, v.x) * 3 + v.y * 9);
    p.setXYZ(i, v.x * n, v.y, v.z * n);
  }
  g.computeVertexNormals();
  return g;
}

function urnGeo() {
  const prof = [[0, 0], [0.2, 0], [0.2, 0.05], [0.1, 0.1], [0.09, 0.18], [0.24, 0.32], [0.3, 0.45], [0.26, 0.58],
                [0.2, 0.62], [0.27, 0.66], [0.27, 0.7], [0.2, 0.7]];
  return new THREE.LatheGeometry(prof.map(([r, y]) => new THREE.Vector2(r, y)), 20);
}

// A horizontal rectangle at height y, its texture laid in world metres (tile = metres per repeat).
function rectXZ(x0, z0, x1, z1, y, tile) {
  const g = new THREE.PlaneGeometry(x1 - x0, z1 - z0);
  g.rotateX(-Math.PI / 2);
  g.translate((x0 + x1) / 2, y, (z0 + z1) / 2);
  worldUV(g, tile);
  return g;
}

// Texture by world position, projected along each face's main axis (good enough for boxes).
function worldUV(g, tile) {
  const p = g.attributes.position, n = g.attributes.normal;
  const uv = new Float32Array(p.count * 2);
  for (let i = 0; i < p.count; i++) {
    const ax = Math.abs(n.getX(i)), ay = Math.abs(n.getY(i)), az = Math.abs(n.getZ(i));
    const [u, v] = ay >= ax && ay >= az ? [p.getX(i), p.getZ(i)] : ax >= az ? [p.getZ(i), p.getY(i)] : [p.getX(i), p.getY(i)];
    uv[2 * i] = u / tile; uv[2 * i + 1] = v / tile;
  }
  g.setAttribute("uv", new THREE.BufferAttribute(uv, 2));
  return g;
}

function box(w, h, d, x, y, z, rotY = 0, tile = 0) {
  const g = new THREE.BoxGeometry(w, h, d);
  if (rotY) g.rotateY(rotY);
  g.translate(x, y, z);
  return tile ? worldUV(g, tile) : g;
}

// ── Sky ──────────────────────────────────────────────────────────────────────

function skyMaterial() {
  return new THREE.ShaderMaterial({
    side: THREE.BackSide, depthWrite: false, fog: false,
    uniforms: { uMoon: { value: MOON_DIR }, uFog: { value: new THREE.Color(FOG) } },
    vertexShader: `varying vec3 vDir;
      void main() { vDir = normalize(position); vec4 p = projectionMatrix * modelViewMatrix * vec4(position, 1.0); gl_Position = p.xyww; }`,
    fragmentShader: `varying vec3 vDir; uniform vec3 uMoon, uFog;
      void main() {
        float h = max(vDir.y, 0.0);
        vec3 col = mix(vec3(0.075, 0.105, 0.17), vec3(0.012, 0.018, 0.04), pow(h, 0.55));
        // Below the horizon: the fog, put through the same tone mapping and encoding as the
        // fogged ground, so where the ground gives out (seen from an upper floor) there's no seam.
        vec3 haze = uFog;
        #ifdef TONE_MAPPING
          haze = toneMapping(haze);
        #endif
        haze = linearToOutputTexel(vec4(haze, 1.0)).rgb;
        col = mix(haze, col, smoothstep(-0.08, 0.02, vDir.y));
        float m = max(dot(vDir, uMoon), 0.0);
        col += vec3(0.16, 0.2, 0.3) * pow(m, 18.0) + vec3(0.05, 0.065, 0.1) * pow(m, 4.0);
        gl_FragColor = vec4(col, 1.0);
      }`,
  });
}

function moonTexture(aniso) {
  return canvasTex(256, 256, (g, W) => {
    const r = W * 0.3;
    const grd = g.createRadialGradient(W / 2, W / 2, r * 0.9, W / 2, W / 2, W / 2);
    grd.addColorStop(0, "rgba(190,205,255,0.35)"); grd.addColorStop(1, "rgba(190,205,255,0)");
    g.fillStyle = grd; g.fillRect(0, 0, W, W);
    g.fillStyle = "#eef1fa";
    g.beginPath(); g.arc(W / 2, W / 2, r, 0, Math.PI * 2); g.fill();
    const rnd = rng(21);
    for (let i = 0; i < 9; i++) {           // maria
      const a = rnd() * Math.PI * 2, d = rnd() * r * 0.6, s = r * (0.12 + rnd() * 0.25);
      g.fillStyle = "rgba(150,160,185,0.35)";
      g.beginPath(); g.arc(W / 2 + Math.cos(a) * d, W / 2 + Math.sin(a) * d, s, 0, Math.PI * 2); g.fill();
    }
  }, aniso);
}

function stars(radius, n) {
  const r = rng(77), pos = [], col = [];
  while (pos.length < n * 3) {
    const v = new THREE.Vector3(r() * 2 - 1, r(), r() * 2 - 1);
    if (v.lengthSq() > 1 || v.y < 0.06) continue;
    v.normalize().multiplyScalar(radius);
    if (v.clone().normalize().dot(MOON_DIR) > 0.97) continue;   // washed out near the moon
    pos.push(v.x, v.y, v.z);
    const b = Math.pow(r(), 3) * 0.8 + 0.15, t = r();
    col.push(b * (0.8 + 0.2 * t), b * 0.88, b * (1.05 - 0.15 * t));
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute("color", new THREE.Float32BufferAttribute(col, 3));
  return new THREE.Points(g, new THREE.PointsMaterial({ size: 1.6, sizeAttenuation: false, vertexColors: true, fog: false, depthWrite: false }));
}

function makeSky(radius, aniso) {
  const g = new THREE.Group();
  g.add(new THREE.Mesh(new THREE.SphereGeometry(radius, 32, 16), skyMaterial()));
  g.add(stars(radius * 0.98, 1400));
  const moon = new THREE.Sprite(new THREE.SpriteMaterial({ map: moonTexture(aniso), fog: false, depthWrite: false, color: 0xffffff }));
  moon.position.copy(MOON_DIR).multiplyScalar(radius * 0.95);
  moon.scale.setScalar(radius * 0.95 * 0.075);
  g.add(moon);
  g.renderOrder = -10;
  g.traverse(o => { o.renderOrder = -10; o.frustumCulled = false; });
  return g;
}

// ── Glows: lantern halos and fireflies, as point sprites sized in metres ─────

function glowMaterial(animated) {
  return new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
    uniforms: { uTime: { value: 0 }, uScale: { value: 800 }, uFog: { value: 0.02 } },
    vertexShader: `
      attribute float aSize; attribute vec3 aColor; attribute float aPhase;
      uniform float uTime, uScale, uFog;
      varying vec3 vColor; varying float vA;
      void main() {
        vec3 p = position;
        float a = 1.0;
        ${animated ? `
        p += vec3(sin(uTime * 0.23 + aPhase * 6.3) * 0.9, sin(uTime * 0.41 + aPhase * 3.1) * 0.35, cos(uTime * 0.19 + aPhase * 4.7) * 0.9);
        a = pow(max(0.0, sin(uTime * (0.5 + fract(aPhase * 7.1) * 0.6) + aPhase * 40.0)), 5.0);` : ``}
        vec4 mv = modelViewMatrix * vec4(p, 1.0);
        gl_Position = projectionMatrix * mv;
        float d = -mv.z;
        vA = a * exp(-pow(uFog * d, 2.0));
        vColor = aColor;
        gl_PointSize = clamp(aSize * uScale / d, 1.0, 400.0);
      }`,
    fragmentShader: `
      varying vec3 vColor; varying float vA;
      void main() {
        float r = length(gl_PointCoord - 0.5) * 2.0;
        float a = 0.5 * exp(-r * r * 4.0) + exp(-r * r * 30.0);
        gl_FragColor = vec4(vColor * a * vA, 1.0);
      }`,
  });
}

function glowPoints(items, animated) {
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(items.flatMap(i => i.p), 3));
  g.setAttribute("aSize", new THREE.Float32BufferAttribute(items.map(i => i.size), 1));
  g.setAttribute("aColor", new THREE.Float32BufferAttribute(items.flatMap(i => i.color), 3));
  g.setAttribute("aPhase", new THREE.Float32BufferAttribute(items.map(i => i.phase ?? 0), 1));
  const pts = new THREE.Points(g, glowMaterial(animated));
  pts.frustumCulled = false;
  return pts;
}

// ── The garden ───────────────────────────────────────────────────────────────

export function createGarden(renderer, { touch }) {
  const aniso = renderer.capabilities.getMaxAnisotropy();
  const T = textures(aniso);
  const scene = new THREE.Scene();
  scene.fog = new THREE.FogExp2(FOG, 0.016);

  const sky = makeSky(140, aniso);
  scene.add(sky);

  // Reflections for the pools: the same sky, small enough for PMREM's cube camera.
  const pmrem = new THREE.PMREMGenerator(renderer);
  const envScene = new THREE.Scene();
  envScene.add(makeSky(40, aniso));
  const skyEnv = pmrem.fromScene(envScene, 0.01, 0.1, 100).texture;
  pmrem.dispose();

  const moon = new THREE.DirectionalLight(MOON_COLOR, 2.8);
  moon.castShadow = true;
  moon.shadow.mapSize.set(touch ? 1024 : 2048, touch ? 1024 : 2048);
  moon.shadow.bias = -0.0006;
  moon.shadow.normalBias = 0.04;
  moon.shadow.radius = 3;
  // Everything on the ground (and the lights that go with it) sits in `world`, which drops by
  // the height of the floor you're on. The sky stays put: it's only directions.
  const world = new THREE.Group();
  scene.add(world);
  world.add(moon, moon.target);
  scene.add(new THREE.HemisphereLight(0x3a5080, 0x0c100b, 1.4));

  // A few real lights for the lanterns nearest the room you're in; the rest only glow.
  const lanternLights = Array.from({ length: 4 }, () => {
    const l = new THREE.PointLight(0xffb066, 0, 9, 2);
    world.add(l);
    return l;
  });

  const M = {
    lawn:   new THREE.MeshLambertMaterial({ map: T.lawn, color: 0xb8c4b0 }),
    gravel: new THREE.MeshLambertMaterial({ map: T.gravel, color: 0x9a968e }),
    paving: new THREE.MeshLambertMaterial({ map: T.paving, color: 0xa8a49c }),
    hedge:  new THREE.MeshLambertMaterial({ map: T.leaf, color: 0xc4d0bc }),
    leaf:   new THREE.MeshLambertMaterial({ map: T.leaf, color: 0xd8e2d0 }),
    bark:   new THREE.MeshLambertMaterial({ color: 0x2a221c }),
    stone:  new THREE.MeshLambertMaterial({ map: T.stone, color: 0xd6d2ca }),
    iron:   new THREE.MeshLambertMaterial({ color: 0x1b1a18 }),
    flame:  new THREE.MeshBasicMaterial({ color: 0xffc27a }),
    water:  new THREE.MeshStandardMaterial({ color: 0x010203, roughness: 0.03, metalness: 0, envMap: skyEnv, envMapIntensity: 2.2 }),
    pool:   new THREE.MeshBasicMaterial({ map: T.glow, color: 0xffa860, transparent: true, opacity: 0.32,
                                          blending: THREE.AdditiveBlending, depthWrite: false, fog: false }),
    hidden: new THREE.MeshBasicMaterial({ colorWrite: false, depthWrite: false }),
  };
  const blobs = [blob(2, 1), blob(2, 2), blob(2, 3)];
  const blobsLo = [blob(1, 4), blob(1, 5)];
  const cypress = cypressGeo(), urn = urnGeo();
  const trunkGeo = new THREE.CylinderGeometry(0.1, 0.17, 1, 6).translate(0, 0.5, 0);
  const glows = [glowMaterial(false), glowMaterial(true)];

  let group = null, disposables = [], lanterns = [], fireflies = null, halos = null;

  function clear() {
    if (group) world.remove(group);
    for (const d of disposables.splice(0)) d.dispose();
    lanterns = []; fireflies = halos = null;
  }

  // Lay out the garden around the whole building: every cell any floor uses, and a vista for
  // every window position on any floor.
  function build(museum, { cellW, cellD, wallT, storey, seed = 1 }) {
    clear();
    group = new THREE.Group();
    group.position.y = -0.03;      // the garden's ground just below the gallery floor, which is drawn over it
    world.add(group);
    const r = rng(seed * 7919 + 13);
    const W = Math.max(...museum.floors.map(f => f.size.w)), D = Math.max(...museum.floors.map(f => f.size.d));
    const cx = W / 2, cz = D / 2, top = museum.floors.length * storey;
    // A room smaller than its grid cell (an elevator hall) still has the whole cell's building around it.
    const cellMap = new Map();
    for (const f of museum.floors) for (const rm of f.rooms) {
      const c = rm.cell ?? rm;
      cellMap.set(`${Math.round(c.x0)},${Math.round(c.z0)}`, { x0: c.x0 - wallT / 2, z0: c.z0 - wallT / 2, x1: c.x1 + wallT / 2, z1: c.z1 + wallT / 2 });
    }
    const cells = [...cellMap.values()];
    // Windows at the same place on different floors share a vista, as do windows on the same wall
    // closer together than a vista is wide (the lobby's pair): they look down one between them.
    const windows = [];
    for (const f of museum.floors) for (const w of f.windows) {
      const near = windows.find(o => o.rot === w.rot && Math.hypot(o.x - w.x, o.z - w.z) < 8);
      if (!near) windows.push({ ...w });
      else if (Math.hypot(near.x - w.x, near.z - w.z) > 0.5) Object.assign(near, { x: (near.x + w.x) / 2, z: (near.z + w.z) / 2 });
    }
    const inBuilding = (x, z, m = 0) => cells.some(c => x > c.x0 - m && x < c.x1 + m && z > c.z0 - m && z < c.z1 + m);

    const geos = { lawn: [], gravel: [], paving: [], hedge: [], stone: [], iron: [], flame: [], bark: [], water: [], pool: [], hidden: [] };
    const inst = { blob: [], blobLo: [], cypress: [], trunk: [], urn: [] };   // [x, y, z, sx, sy, sz, rotY, tint]
    const lanternAt = [];

    // The ground: lawn everywhere, a paved terrace along the building, a gravel walk around it.
    geos.lawn.push(rectXZ(cx - 130, cz - 130, cx + 130, cz + 130, -0.005, 5));
    for (const c of cells) geos.paving.push(rectXZ(c.x0 - 2.4, c.z0 - 2.4, c.x1 + 2.4, c.z1 + 2.4, 0.004, 2.4));
    const RING = 4.6, PATH = 1.7;
    const ring = { x0: -RING, z0: -RING, x1: W + RING, z1: D + RING };
    geos.gravel.push(
      rectXZ(ring.x0 - PATH / 2, ring.z0 - PATH / 2, ring.x1 + PATH / 2, ring.z0 + PATH / 2, 0.002, 3),
      rectXZ(ring.x0 - PATH / 2, ring.z1 - PATH / 2, ring.x1 + PATH / 2, ring.z1 + PATH / 2, 0.002, 3),
      rectXZ(ring.x0 - PATH / 2, ring.z0 + PATH / 2, ring.x0 + PATH / 2, ring.z1 - PATH / 2, 0.002, 3),
      rectXZ(ring.x1 - PATH / 2, ring.z0 + PATH / 2, ring.x1 + PATH / 2, ring.z1 - PATH / 2, 0.002, 3));

    // Each window's vista: a frame of reference with s running away from the wall, t across.
    const vistas = windows.map(w => {
      const nx = Math.sin(w.rot), nz = Math.cos(w.rot);     // into the room
      const ox = w.x - nx * wallT, oz = w.z - nz * wallT;     // outside face of the wall
      const at = (s, t) => [ox - nx * s + nz * t, oz - nz * s - nx * t];
      return { w, nx, nz, at, yaw: Math.atan2(-nx, -nz) };
    });
    const nearAxis = (x, z, half) => vistas.some(v => {
      const dx = x - (v.w.x - v.nx * wallT), dz = z - (v.w.z - v.nz * wallT);
      const s = -(dx * v.nx + dz * v.nz), t = dx * v.nz - dz * v.nx;
      return s > -1 && Math.abs(t) < half;
    });

    // Low hedge outside the walk, broken where each vista crosses it, with clipped balls at the breaks.
    const HEDGE = RING + PATH / 2 + 0.55;
    const sides = [
      { a: [-HEDGE, -HEDGE], b: [W + HEDGE, -HEDGE] }, { a: [-HEDGE, D + HEDGE], b: [W + HEDGE, D + HEDGE] },
      { a: [-HEDGE, -HEDGE], b: [-HEDGE, D + HEDGE] }, { a: [W + HEDGE, -HEDGE], b: [W + HEDGE, D + HEDGE] },
    ];
    for (const sd of sides) {
      const len = Math.hypot(sd.b[0] - sd.a[0], sd.b[1] - sd.a[1]), ux = (sd.b[0] - sd.a[0]) / len, uz = (sd.b[1] - sd.a[1]) / len;
      let run = null;
      const flush = (end) => {
        if (run == null || end - run < 0.6) { run = null; return; }
        const m = (run + end) / 2, x = sd.a[0] + ux * m, z = sd.a[1] + uz * m;
        geos.hedge.push(box(end - run, 0.62, 0.55, x, 0.31, z, Math.atan2(-uz, ux), 1.5));
        for (const e of [run, end]) inst.blob.push([sd.a[0] + ux * e, 0.5, sd.a[1] + uz * e, 0.48, 0.48, 0.48, r() * 6, 0.9 + r() * 0.2]);
        run = null;
      };
      for (let s = 0.3; s < len - 0.3; s += 0.25) {
        const x = sd.a[0] + ux * s, z = sd.a[1] + uz * s;
        if (nearAxis(x, z, 1.7)) flush(s); else if (run == null) run = s;
      }
      flush(len - 0.3);
    }
    // Lanterns along the walk, on its building side.
    for (const sd of sides) {
      const len = Math.hypot(sd.b[0] - sd.a[0], sd.b[1] - sd.a[1]);
      const ux = (sd.b[0] - sd.a[0]) / len, uz = (sd.b[1] - sd.a[1]) / len;
      for (let s = 5; s < len - 3; s += 11) {
        const x = sd.a[0] + ux * s, z = sd.a[1] + uz * s;
        // From the hedge line in to just inside the walk.
        const px = x < 0 ? -RING + PATH / 2 + 0.3 : x > W ? W + RING - PATH / 2 - 0.3 : x;
        const pz = z < 0 ? -RING + PATH / 2 + 0.3 : z > D ? D + RING - PATH / 2 - 0.3 : z;
        if (!nearAxis(px, pz, 2.2) && !inBuilding(px, pz, 1)) lanternAt.push([px, pz]);
      }
    }

    // The vistas themselves.
    const kinds = ["allee", "pool", "parterre", "tree", "allee", "pool"];
    let poolCount = 0;
    vistas.forEach((v, i) => {
      let kind = kinds[Math.floor(r() * kinds.length)];
      if (i === 0) kind = windows.length > 2 ? "pool" : "allee";
      if (kind === "pool" && poolCount >= 2) kind = "parterre";
      if (kind === "pool") poolCount++;
      const P = (s, t) => v.at(s, t);
      const strip = (s0, s1, t0, t1, y, tile, list) => {
        const corners = [P(s0, t0), P(s1, t1)];
        list.push(rectXZ(Math.min(corners[0][0], corners[1][0]), Math.min(corners[0][1], corners[1][1]),
          Math.max(corners[0][0], corners[1][0]), Math.max(corners[0][1], corners[1][1]), y, tile));
      };
      strip(2.4, 34, -0.9, 0.9, 0.003, 3, geos.gravel);
      const lamp = (s, t) => lanternAt.push(P(s, t));
      const cyp = (s, t, h) => { const [x, z] = P(s, t); inst.cypress.push([x, 0, z, h * 0.26, h, h * 0.26, r() * 6, 0.85 + r() * 0.3]); };
      const ball = (s, t, rad) => { const [x, z] = P(s, t); inst.blob.push([x, rad * 0.85, z, rad, rad * 0.95, rad, r() * 6, 0.85 + r() * 0.3]); };
      const urnOn = (s, t) => {
        const [x, z] = P(s, t);
        geos.stone.push(box(0.62, 1.0, 0.62, x, 0.5, z, v.yaw, 0.8), box(0.74, 0.08, 0.74, x, 1.04, z, v.yaw, 0.8), box(0.74, 0.1, 0.74, x, 0.05, z, v.yaw, 0.8));
        inst.urn.push([x, 1.08, z, 1.3, 1.3, 1.3, 0, 1]);
      };
      const tree = (s, t, scale) => { const [x, z] = P(s, t); addTree(x, z, scale); };

      if (kind === "allee") {
        for (let s = 6; s <= 26; s += 4.5) { const h = 5.2 + r() * 1.6; cyp(s, -2.6, h); cyp(s, 2.6, h + (r() - 0.5) * 0.5); }
        urnOn(30, 0);
        lamp(3.4, -1.5); lamp(3.4, 1.5);
      } else if (kind === "pool") {
        const s0 = 7.5, s1 = 16.5, hw = 1.7;
        for (const [a0, a1, b0, b1] of [[s0 - 0.25, s0, -hw - 0.25, hw + 0.25], [s1, s1 + 0.25, -hw - 0.25, hw + 0.25],
                                        [s0, s1, -hw - 0.25, -hw], [s0, s1, hw, hw + 0.25]]) {
          const [p, q] = [P(a0, b0), P(a1, b1)];
          const x0 = Math.min(p[0], q[0]), x1 = Math.max(p[0], q[0]), z0 = Math.min(p[1], q[1]), z1 = Math.max(p[1], q[1]);
          geos.stone.push(box(x1 - x0, 0.3, z1 - z0, (x0 + x1) / 2, 0.15, (z0 + z1) / 2, 0, 0.8));
        }
        strip(s0, s1, -hw, hw, 0.2, 4, geos.water);
        strip(s0 - 1.2, s1 + 1.2, -hw - 1.2, hw + 1.2, 0.0035, 2.4, geos.paving);
        lamp(s0 - 0.8, -hw - 0.7); lamp(s0 - 0.8, hw + 0.7); lamp(s1 + 0.8, -hw - 0.7); lamp(s1 + 0.8, hw + 0.7);
        ball(s1 + 3, -2, 0.6); ball(s1 + 3, 2, 0.6);
        for (let s = 21; s <= 30; s += 4.5) { cyp(s, -2.8, 6 + r()); cyp(s, 2.8, 6 + r()); }
      } else if (kind === "parterre") {
        for (const s of [6.5, 11]) for (const t of [-2.6, 2.6]) {
          const [x, z] = P(s, t), sz = 3.2;
          for (const [dx, dz, w, d] of [[0, -sz / 2, sz, 0.35], [0, sz / 2, sz, 0.35], [-sz / 2, 0, 0.35, sz], [sz / 2, 0, 0.35, sz]]) {
            geos.hedge.push(box(w, 0.42, d, x + dx, 0.21, z + dz, 0, 1.5));
          }
          inst.cypress.push([x, 0, z, 0.42, 1.5, 0.42, r() * 6, 1]);
        }
        urnOn(15.5, 0);
        lamp(4.2, -1.4); lamp(4.2, 1.4);
        tree(23, -4, 1); tree(25, 5, 0.9);
      } else {
        tree(13, 0.2, 1.25);
        lamp(10, 1.6);
        // A stone bench beside it.
        const [x, z] = P(10.5, -1.9), [lx, lz] = P(10.5, -2.5), [rx, rz] = P(10.5, -1.3);
        geos.stone.push(box(0.5, 0.08, 1.6, x, 0.46, z, v.yaw, 0.8),
          box(0.42, 0.42, 0.3, lx, 0.21, lz, v.yaw, 0.8), box(0.42, 0.42, 0.3, rx, 0.21, rz, v.yaw, 0.8));
        ball(6.5, -2.2, 0.55); ball(6.5, 2.2, 0.55);
      }
    });

    function addTree(x, z, scale = 1, lo = false) {
      const h = (3.4 + r() * 2.2) * scale, tint = 0.75 + r() * 0.4;
      inst.trunk.push([x, 0, z, scale * (0.9 + r() * 0.4), h * 0.75, scale * (0.9 + r() * 0.4), r() * 6, 1]);
      const n = 3 + Math.floor(r() * 3), list = lo ? inst.blobLo : inst.blob;
      for (let k = 0; k < n; k++) {
        const a = r() * Math.PI * 2, d = r() * 1.3 * scale, rad = (1.3 + r() * 1.1) * scale;
        list.push([x + Math.cos(a) * d, h + (r() - 0.3) * 1.4 * scale, z + Math.sin(a) * d, rad, rad * (0.75 + r() * 0.2), rad, r() * 6, tint]);
      }
    }

    // Woods beyond, kept out of each vista; nearer, a few trees off the axes.
    const R0 = 26, R1 = 75;
    for (let tries = 0, n = 0; tries < 4000 && n < (touch ? 110 : 190); tries++) {
      const x = cx + (r() * 2 - 1) * (W / 2 + R1), z = cz + (r() * 2 - 1) * (D / 2 + R1);
      const dx = Math.max(0, Math.abs(x - cx) - W / 2), dz = Math.max(0, Math.abs(z - cz) - D / 2);
      const d = Math.hypot(dx, dz);
      if (d < R0 || d > R1 || nearAxis(x, z, 4.5)) continue;
      addTree(x, z, 1 + r() * 0.6 + d / 70, d > 40);
      n++;
    }
    // And far off, a ring of woods on the horizon for the upper floors to look across to.
    for (let tries = 0, n = 0; tries < 3000 && n < (touch ? 70 : 160); tries++) {
      const a = r() * Math.PI * 2, d = 85 + r() * 60;
      const x = cx + Math.cos(a) * (W / 2 + d), z = cz + Math.sin(a) * (D / 2 + d);
      addTree(x, z, 1.6 + r() * 0.8, true);
      n++;
    }
    for (let tries = 0, n = 0; tries < 400 && n < 10; tries++) {
      const x = cx + (r() * 2 - 1) * (W / 2 + R0), z = cz + (r() * 2 - 1) * (D / 2 + R0);
      const dx = Math.max(0, Math.abs(x - cx) - W / 2), dz = Math.max(0, Math.abs(z - cz) - D / 2);
      const d = Math.hypot(dx, dz);
      if (d < 11 || nearAxis(x, z, 6)) continue;
      addTree(x, z, 0.8 + r() * 0.4);
      n++;
    }
    // A courtyard left by a short last row of rooms: a lawn with a few clipped shapes.
    const cols = Math.round(W / cellW), rows = Math.round(D / cellD);
    for (let row = 0; row < rows; row++) for (let col = 0; col < cols; col++) {
      const x = (col + 0.5) * cellW, z = (row + 0.5) * cellD;
      if (inBuilding(x, z)) continue;
      inst.cypress.push([x, 0, z, 0.6, 2.4, 0.6, 0, 1]);
      for (const [a, b] of [[-3, -2.5], [3, -2.5], [-3, 2.5], [3, 2.5]]) inst.blob.push([x + a, 0.45, z + b, 0.5, 0.5, 0.5, r() * 6, 1]);
      lanternAt.push([x + 1.4, z]);
    }

    // Lanterns: an iron post, a lit glass box, and the pool of light they throw.
    const halo = [];
    lanterns = lanternAt.filter(([x, z]) => !inBuilding(x, z, 0.4)).map(([x, z]) => {
      geos.iron.push(box(0.07, 1.62, 0.07, x, 0.81, z), box(0.26, 0.04, 0.26, x, 1.62, z), box(0.3, 0.05, 0.3, x, 1.98, z), box(0.22, 0.06, 0.22, x, 0.03, z));
      geos.flame.push(box(0.2, 0.32, 0.2, x, 1.8, z));
      const pg = new THREE.PlaneGeometry(5.5, 5.5); pg.rotateX(-Math.PI / 2); pg.translate(x, 0.02, z);
      geos.pool.push(pg);
      halo.push({ p: [x, 1.8, z], size: 1.8, color: [1.0, 0.6, 0.28] }, { p: [x, 1.8, z], size: 0.5, color: [1.0, 0.85, 0.6] });
      return new THREE.Vector3(x, 1.8, z);
    });

    // The building itself, all its storeys, unseen, so it shades the garden from the moon.
    for (const c of cells) geos.hidden.push(box(c.x1 - c.x0, top, c.z1 - c.z0, (c.x0 + c.x1) / 2, top / 2, (c.z0 + c.z1) / 2));

    const castOn = new Set(["hedge", "stone", "iron", "bark", "hidden"]), receiveOn = new Set(["lawn", "gravel", "paving", "hedge", "stone", "water"]);
    for (const [k, list] of Object.entries(geos)) {
      if (!list.length) continue;
      const g = mergeGeometries(list, false);
      for (const x of list) x.dispose();
      disposables.push(g);
      const mesh = new THREE.Mesh(g, M[k]);
      mesh.castShadow = castOn.has(k); mesh.receiveShadow = receiveOn.has(k);
      if (k === "pool") mesh.renderOrder = 1;
      group.add(mesh);
    }
    const instanced = (geoms, mat, list) => {
      if (!list.length) return;
      // Spread the instances over the geometry variants.
      geoms.forEach((geo, gi) => {
        const mine = list.filter((_, i) => i % geoms.length === gi);
        if (!mine.length) return;
        const im = new THREE.InstancedMesh(geo, mat, mine.length);
        const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), c = new THREE.Color();
        mine.forEach(([x, y, z, sx, sy, sz, ry, tint], i) => {
          q.setFromAxisAngle(new THREE.Vector3(0, 1, 0), ry);
          im.setMatrixAt(i, m4.compose(new THREE.Vector3(x, y, z), q, new THREE.Vector3(sx, sy, sz)));
          im.setColorAt(i, c.setScalar(tint));
        });
        im.castShadow = true; im.receiveShadow = true;
        im.computeBoundingSphere();
        disposables.push({ dispose: () => im.dispose() });
        group.add(im);
      });
    };
    instanced(blobs, M.leaf, inst.blob);
    instanced(blobsLo, M.leaf, inst.blobLo);
    instanced([cypress], M.hedge, inst.cypress);
    instanced([trunkGeo], M.bark, inst.trunk);
    instanced([urn], M.stone, inst.urn);

    halos = glowPoints(halo, false);
    halos.material = glows[0];
    group.add(halos);
    disposables.push(halos.geometry);

    // Fireflies over the lawns in front of the windows.
    const flies = [];
    for (const v of vistas) for (let k = 0; k < 24; k++) {
      const [x, z] = v.at(3 + r() * 20, (r() - 0.5) * 16);
      if (inBuilding(x, z, 1.5)) continue;
      flies.push({ p: [x, 0.3 + r() * 1.6, z], size: 0.12 + r() * 0.06, color: [0.8, 1.0, 0.45], phase: r() });
    }
    if (flies.length) {
      fireflies = glowPoints(flies, true);
      fireflies.material = glows[1];
      group.add(fireflies);
      disposables.push(fireflies.geometry);
    }

    // Aim the moon's shadows over the whole garden.
    const ext = Math.max(W, D) / 2 + 60;
    moon.target.position.set(cx, 0, cz);
    moon.position.set(cx, 0, cz).addScaledVector(MOON_DIR, 160);
    Object.assign(moon.shadow.camera, { left: -ext, right: ext, top: ext, bottom: -ext, near: 1, far: 340 });
    moon.shadow.camera.updateProjectionMatrix();
    moon.shadow.needsUpdate = true;
  }

  // Light the lanterns nearest to where you are.
  function focus(points) {
    const ranked = lanterns.map(l => [l, Math.min(...points.map(p => p.distanceTo(l)))]).sort((a, b) => a[1] - b[1]);
    lanternLights.forEach((l, i) => {
      const hit = ranked[i];
      if (hit && hit[1] < 30) { l.position.copy(hit[0]).y -= 0.05; l.intensity = 5; } else l.intensity = 0;
    });
  }

  function update(camera, t, pxScale) {
    sky.position.copy(camera.position);
    for (const g of glows) { g.uniforms.uTime.value = t; g.uniforms.uScale.value = pxScale; g.uniforms.uFog.value = scene.fog.density; }
  }

  // Put the garden below the floor you're on (metres from the ground floor up to it).
  // The mist thins a little with height, so the upper floors see out across it.
  function setLevel(elevation) {
    world.position.y = -elevation;
    scene.fog.density = Math.max(0.0115, 0.016 - 0.000125 * elevation);
  }

  return { scene, build, setLevel, focus, update };
}
