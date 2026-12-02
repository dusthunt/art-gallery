// Lays out the museum: which floor and room each work hangs in, and exactly
// where on which wall. Pure geometry, no I/O, so the browser only has to draw.
//
// Each floor is a grid of equal rooms walked as a snake (an enfilade, like most
// museums): the first cell is the elevator hall, each later room opens into the
// next through one doorway. Each artist starts a new floor; an artist with more
// than one floor's worth of rooms continues on the next. Within an artist,
// paintings, drawings and prints get their own rooms, hung chronologically and
// clockwise from the door you came in by.
//
// Coordinates are metres: x east, z south, y up. Walls are boxes, which the
// browser uses both to draw and to keep you from walking through them.

export type Work = {
  id: string; artist: string; type: "paintings" | "drawings" | "prints";
  title: string; year: number | null;
  w: number; h: number;              // image size on the wall, metres
  px: number[];                      // source pixels
  medium: string; collection: string; dims: string; commons: string; wikidata: string;
};

export type Placed = Work & {
  room: number;
  x: number; y: number; z: number; rot: number;   // centre of the image, on the wall face; yaw of the wall's normal
  frame: { kind: "painting" | "paper"; border: number; mat: number; outerW: number; outerH: number };
  label: { x: number; y: number; z: number };
};

export type Box  = { x0: number; z0: number; x1: number; z1: number; y0: number; y1: number };
// A window in an outside wall: centre of the opening on the wall's room-side face, the yaw of
// that face's normal (pointing into the room), and the opening's width, sill and head heights.
export type Window = { x: number; z: number; rot: number; w: number; sill: number; head: number; room: number };
// "plaque": a small bronze plate (title, then smaller lines); "directory": the same, as a list.
export type Sign = { x: number; y: number; z: number; rot: number; w: number; h: number; lines: string[]; style: "plaque" | "door" | "directory" };
export type Room = { id: number; x0: number; z0: number; x1: number; z1: number; title: string; subtitle: string;
                     kind: "lobby" | "hall" | "gallery"; doors: { face: Face; at: number }[];
                     bench?: { x: number; z: number; w: number; d: number };
                     cell?: { x0: number; z0: number; x1: number; z1: number } };   // set when the room is smaller than its grid cell
export type Floor = {
  label: string; name: string; artist: string | null;
  rooms: Room[]; walls: Box[]; windows: Window[]; signs: Sign[]; works: Placed[];
  elevator: { x: number; z: number; rot: number };
  spawn: { x: number; z: number; yaw: number };
  size: { w: number; d: number };
};
export type Museum = { generatedAt?: string; height: number; storey: number; floors: Floor[] };

type Face = "N" | "E" | "S" | "W";

export const CELL_W = 12, CELL_D = 10;    // room grid, metres (outer, wall centre to wall centre)
export const WALL_T = 0.3, HEIGHT = 4.6;
export const STOREY = 5.2;                // floor to floor: the room's height plus the slab between floors
export const COLS = 4, ROWS = 3;
const MAX_CELLS = COLS * ROWS;
const DOOR_W = 2.2, DOOR_H = 3.0;
const WIN_W = 2.0, WIN_SILL = 0.55, WIN_HEAD = 3.6;
// The moon hangs in the north-west (see public/garden.js), so windows facing that way throw its
// light onto the floor.
const MOON_FACES: Face[] = ["N", "W"];
const DOOR_MARGIN = 0.55;    // no art this close to a doorway
const CORNER = 0.5;          // nor this close to a corner
const LABEL_W = 0.2, LABEL_GAP = 0.07;
const EYE_LINE = 1.6;
const HALL_W = 6.0, HALL_D = 6.0;   // a gallery floor's elevator hall: a small vestibule, not a whole cell

const FACES: Face[] = ["N", "E", "S", "W"];   // clockwise, seen from above with north up
// Rotation (yaw) that turns a plane's +z normal into the room-facing normal of each wall.
const FACE_ROT: Record<Face, number> = { N: 0, E: -Math.PI / 2, S: Math.PI, W: Math.PI / 2 };

const TYPE_LABEL = { paintings: "Paintings", drawings: "Drawings", prints: "Prints" };
const ROMAN = ["", "I", "II", "III", "IV", "V", "VI", "VII", "VIII", "IX", "X", "XI", "XII", "XIII", "XIV", "XV", "XVI"];

function cellPos(i: number): [number, number] {
  const row = Math.floor(i / COLS), k = i % COLS;
  return [row % 2 === 0 ? k : COLS - 1 - k, row];
}

function faceToward(a: number, b: number): Face {
  const [ac, ar] = cellPos(a), [bc, br] = cellPos(b);
  if (bc > ac) return "E"; if (bc < ac) return "W";
  return br > ar ? "S" : "N";
}

function inner(i: number) {
  const [c, r] = cellPos(i);
  return { x0: c * CELL_W + WALL_T / 2, z0: r * CELL_D + WALL_T / 2,
           x1: (c + 1) * CELL_W - WALL_T / 2, z1: (r + 1) * CELL_D - WALL_T / 2 };
}

// A wall face: where it starts, which way it runs (left to right for someone facing it), its length.
function face(rect: ReturnType<typeof inner>, f: Face) {
  switch (f) {
    case "N": return { sx: rect.x0, sz: rect.z0, dx: 1,  dz: 0,  len: rect.x1 - rect.x0 };
    case "E": return { sx: rect.x1, sz: rect.z0, dx: 0,  dz: 1,  len: rect.z1 - rect.z0 };
    case "S": return { sx: rect.x1, sz: rect.z1, dx: -1, dz: 0,  len: rect.x1 - rect.x0 };
    case "W": return { sx: rect.x0, sz: rect.z1, dx: 0,  dz: -1, len: rect.z1 - rect.z0 };
  }
}

function frameFor(w: Work): Placed["frame"] {
  const long = Math.max(w.w, w.h);
  if (w.type === "paintings") {
    const border = Math.min(0.12, Math.max(0.035, 0.03 + 0.035 * long));
    return { kind: "painting", border, mat: 0, outerW: w.w + 2 * border, outerH: w.h + 2 * border };
  }
  const mat = Math.min(0.12, Math.max(0.05, 0.04 + 0.12 * long)), border = 0.022;
  return { kind: "paper", border, mat, outerW: w.w + 2 * (mat + border), outerH: w.h + 2 * (mat + border) };
}

const footprint = (f: Placed["frame"]) => f.outerW + LABEL_GAP + LABEL_W;
const yearSpan = (ws: Work[]) => {
  const ys = ws.map(w => w.year).filter((y): y is number => y != null);
  if (!ys.length) return "";
  const a = Math.min(...ys), b = Math.max(...ys);
  return a === b ? `${a}` : `${a}–${b}`;
};

// Wall text is a small plaque at eye level, never a wall of lettering.
function plaque(fc: ReturnType<typeof face>, f: Face, at: number, lines: string[]): Sign {
  return { x: fc.sx + fc.dx * at, y: 1.55, z: fc.sz + fc.dz * at, rot: FACE_ROT[f], w: 0.8, h: 0.5, style: "plaque", lines };
}
function directory(fc: ReturnType<typeof face>, f: Face, at: number, lines: string[], w = 0.72): Sign {
  const h = 0.16 + 0.052 * lines.length;
  return { x: fc.sx + fc.dx * at, y: Math.max(1.45, 0.35 + h / 2), z: fc.sz + fc.dz * at, rot: FACE_ROT[f], w, h, style: "directory", lines };
}

export function layoutMuseum(works: Work[], artists: { name: string; life: string }[], featuredTitle = "Two Chained Monkeys"): Museum {
  const floors: Floor[] = [];

  // ── Floor scaffolding ──
  type Opening = { face: Face; at: number; w: number };   // at: along the face, from its left end
  type Draft = { floor: Floor; cells: number; roomFaces: Map<number, { entry?: Face; exit?: Face }>; windows: Map<number, Opening[]> };

  function newFloor(name: string, artist: string | null, label: string): Draft {
    const floor: Floor = { label, name, artist, rooms: [], walls: [], windows: [], signs: [], works: [],
      elevator: { x: 0, z: 0, rot: 0 }, spawn: { x: 0, z: 0, yaw: 0 }, size: { w: 0, d: 0 } };
    floors.push(floor);
    return { floor, cells: 0, roomFaces: new Map(), windows: new Map() };
  }

  function addRoom(d: Draft, kind: Room["kind"], title: string, subtitle = ""): Room | null {
    if (d.cells >= MAX_CELLS) return null;
    const i = d.cells++;
    const room: Room = { id: i, ...inner(i), title, subtitle, kind, doors: [] };
    const faces: { entry?: Face; exit?: Face } = {};
    if (i > 0) faces.entry = faceToward(i, i - 1);
    // Assume a way on; finishFloor() removes it from the floor's last room.
    if (i < MAX_CELLS - 1) faces.exit = faceToward(i, i + 1);
    d.roomFaces.set(i, faces);
    d.floor.rooms.push(room);
    // One window, centred on an outside wall (the building's edge, so nothing will ever be
    // built against it), preferring one the moon shines through, then the longer wall.
    if (kind === "gallery" && windowsIn.has(hanging)) {
      const [c, r] = cellPos(i);
      const outside = FACES.filter(f => f !== faces.entry && f !== faces.exit &&
        ((f === "N" && r === 0) || (f === "S" && r === ROWS - 1) || (f === "W" && c === 0) || (f === "E" && c === COLS - 1)));
      const score = (f: Face) => (MOON_FACES.includes(f) ? 10 : 0) + face(room, f).len;
      const best = outside.sort((a, b) => score(b) - score(a))[0];
      if (best) d.windows.set(i, [{ face: best, at: face(room, best).len / 2, w: WIN_W }]);
    }
    return room;
  }

  // Wall stretches free for art: each face minus corners and doorways.
  function pieces(d: Draft, room: Room) {
    const faces = d.roomFaces.get(room.id)!;
    const gaps: Opening[] = [
      ...([faces.entry, faces.exit].filter(Boolean) as Face[]).map(f => ({ face: f, at: face(room, f).len / 2, w: DOOR_W })),
      ...(d.windows.get(room.id) ?? []),
    ];
    const start = faces.entry ? (FACES.indexOf(faces.entry) + 1) % 4 : 0;
    const out: { f: Face; a: number; b: number }[] = [];
    for (let k = 0; k < 4; k++) {
      const f = FACES[(start + k) % 4];
      const { len } = face(room, f);
      let a = CORNER;
      for (const g of gaps.filter(g => g.face === f).sort((x, y) => x.at - y.at)) {
        out.push({ f, a, b: g.at - g.w / 2 - DOOR_MARGIN });
        a = g.at + g.w / 2 + DOOR_MARGIN;
      }
      out.push({ f, a, b: len - CORNER });
    }
    return out;
  }

  function hang(floor: Floor, room: Room, w: Work, fr: Placed["frame"], f: Face, at: number) {
    const fc = face(room, f);
    const x = fc.sx + fc.dx * at, z = fc.sz + fc.dz * at;
    // Centred on a standing visitor's eye line (the browser's camera is at 1.62 m), unless
    // that would bring a large work too near the floor.
    const y = Math.min(HEIGHT - 0.45 - fr.outerH / 2, Math.max(EYE_LINE, fr.outerH / 2 + 0.55));
    const la = at + fr.outerW / 2 + LABEL_GAP + LABEL_W / 2;
    floor.works.push({ ...w, room: room.id, x, y, z, rot: FACE_ROT[f], frame: fr,
      label: { x: fc.sx + fc.dx * la, y: Math.min(1.3, y), z: fc.sz + fc.dz * la } });
  }

  // Fill one room from the queue, chronologically and clockwise. Returns how many were hung.
  function fillRoom(d: Draft, room: Room, queue: Work[]): number {
    const paper = queue[0]?.type !== "paintings";
    const minGap = paper ? 0.3 : 0.55, maxGap = paper ? 0.9 : 1.8;
    let hungCount = 0;
    const ps = pieces(d, room);
    for (const p of ps) {
      const L = p.b - p.a;
      const take: { w: Work; fr: Placed["frame"] }[] = [];
      let used = 0;
      while (queue.length) {
        const fr = frameFor(queue[0]);
        const need = footprint(fr) + (take.length ? minGap : 0);
        if (used + need > L) break;
        take.push({ w: queue.shift()!, fr });
        used += need;
      }
      if (!take.length) continue;
      const total = take.reduce((a, t) => a + footprint(t.fr), 0);
      let gap = (L - total) / (take.length + 1), lead = gap;
      if (gap > maxGap) { gap = maxGap; lead = (L - total - gap * (take.length - 1)) / 2; }
      let cur = p.a + lead;
      for (const t of take) {
        hang(d.floor, room, t.w, t.fr, p.f, cur + t.fr.outerW / 2);
        cur += footprint(t.fr) + gap;
      }
      hungCount += take.length;
    }
    // A work too wide for any stretch of a fresh room: shrink it onto the longest one.
    if (hungCount === 0 && queue.length) {
      const w = queue.shift()!, longest = ps.reduce((a, b) => (b.b - b.a > a.b - a.a ? b : a));
      const s = (longest.b - longest.a - LABEL_W - LABEL_GAP - 0.4) / frameFor(w).outerW;
      const small = { ...w, w: w.w * s, h: w.h * s };
      const fr = frameFor(small);
      hang(d.floor, room, small, fr, longest.f, (longest.a + longest.b) / 2 - (LABEL_GAP + LABEL_W) / 2);
      hungCount = 1;
    }
    return hungCount;
  }

  function finishFloor(d: Draft) {
    const { floor } = d;
    const n = d.cells;
    // The last room has nowhere to lead.
    const last = d.roomFaces.get(n - 1);
    if (last) delete last.exit;
    for (const room of floor.rooms) {
      const f = d.roomFaces.get(room.id)!;
      room.doors = [f.entry, f.exit].filter(Boolean).map(face => ({ face: face as Face, at: 0.5 }));
    }

    // Walls: every grid edge of an occupied cell, once, with a doorway between consecutive rooms.
    const occupied = new Map<string, number>();
    for (let i = 0; i < n; i++) occupied.set(cellPos(i).join(","), i);
    // Each window, as a span along the grid edge it sits in.
    const winOnEdge = new Map<string, { lo: number; hi: number }[]>();
    for (const [i, ws] of d.windows) {
      if (i >= n) continue;
      const [c, r] = cellPos(i), room = floor.rooms[i];
      for (const wn of ws) {
        const fc = face(room, wn.face);
        const x = fc.sx + fc.dx * wn.at, z = fc.sz + fc.dz * wn.at;
        const key = { N: `h${c},${r}`, S: `h${c},${r + 1}`, W: `v${c},${r}`, E: `v${c + 1},${r}` }[wn.face];
        const along = wn.face === "N" || wn.face === "S" ? x : z;
        if (!winOnEdge.has(key)) winOnEdge.set(key, []);
        winOnEdge.get(key)!.push({ lo: along - wn.w / 2, hi: along + wn.w / 2 });
        floor.windows.push({ x, z, rot: FACE_ROT[wn.face], w: wn.w, sill: WIN_SILL, head: WIN_HEAD, room: i });
      }
    }
    const seen = new Set<string>();
    const T = WALL_T;
    for (let i = 0; i < n; i++) {
      const [c, r] = cellPos(i);
      const edges: { key: string; nb: [number, number]; vertical: boolean; at: number; from: number; to: number }[] = [
        { key: `v${c},${r}`,     nb: [c - 1, r], vertical: true,  at: c * CELL_W,       from: r * CELL_D, to: (r + 1) * CELL_D },
        { key: `v${c + 1},${r}`, nb: [c + 1, r], vertical: true,  at: (c + 1) * CELL_W, from: r * CELL_D, to: (r + 1) * CELL_D },
        { key: `h${c},${r}`,     nb: [c, r - 1], vertical: false, at: r * CELL_D,       from: c * CELL_W, to: (c + 1) * CELL_W },
        { key: `h${c},${r + 1}`, nb: [c, r + 1], vertical: false, at: (r + 1) * CELL_D, from: c * CELL_W, to: (c + 1) * CELL_W },
      ];
      for (const e of edges) {
        if (seen.has(e.key)) continue;
        seen.add(e.key);
        const j = occupied.get(e.nb.join(","));
        const door = j != null && Math.abs(j - i) === 1;
        const box = (a: number, b: number, y0 = 0, y1 = HEIGHT): Box => e.vertical
          ? { x0: e.at - T / 2, x1: e.at + T / 2, z0: a, z1: b, y0, y1 }
          : { x0: a, x1: b, z0: e.at - T / 2, z1: e.at + T / 2, y0, y1 };
        const a = e.from - T / 2, b = e.to + T / 2, mid = (e.from + e.to) / 2;
        const wins = winOnEdge.get(e.key);
        if (!door && wins) {
          let lo = a;
          for (const wn of wins.sort((x, y) => x.lo - y.lo)) {
            floor.walls.push(box(lo, wn.lo), box(wn.lo, wn.hi, 0, WIN_SILL), box(wn.lo, wn.hi, WIN_HEAD, HEIGHT));
            lo = wn.hi;
          }
          floor.walls.push(box(lo, b));
          continue;
        }
        if (!door) { floor.walls.push(box(a, b)); continue; }
        floor.walls.push(box(a, mid - DOOR_W / 2), box(mid + DOOR_W / 2, b), box(mid - DOOR_W / 2, mid + DOOR_W / 2, DOOR_H, HEIGHT));
        // Above the doorway, on each side: the name of the room it leads into.
        for (const [from, to] of [[i, j!], [j!, i]]) {
          const target = floor.rooms[to];
          const fFace = faceToward(from, to);
          const fc = face(floor.rooms[from], fFace);
          floor.signs.push({ x: fc.sx + fc.dx * fc.len / 2, y: DOOR_H + 0.42, z: fc.sz + fc.dz * fc.len / 2,
            rot: FACE_ROT[fFace], w: 3.0, h: 0.5, style: "door",
            lines: [target.kind === "gallery" ? `${target.id} · ${target.title}` : target.title, target.subtitle] });
        }
      }
    }
    // A room smaller than its cell is closed off from the rest of it.
    for (const rm of floor.rooms) {
      if (!rm.cell) continue;
      const wall = (x0: number, x1: number, z0: number, z1: number) => floor.walls.push({ x0, x1, z0, z1, y0: 0, y1: HEIGHT });
      if (rm.x0 > rm.cell.x0) wall(rm.x0 - T, rm.x0, rm.z0, rm.z1);
      if (rm.z0 > rm.cell.z0) wall(rm.x0 - T, rm.x1, rm.z0 - T, rm.z0);
      if (rm.z1 < rm.cell.z1) wall(rm.x0 - T, rm.x1, rm.z1, rm.z1 + T);
    }
    floor.size = { w: COLS * CELL_W, d: Math.ceil(n / COLS) * CELL_D };
  }

  // The elevator sits on the hall's west wall; you arrive facing east. The lobby fills its cell;
  // a gallery floor's hall is a small vestibule at the east end of it, by the doorway into the
  // galleries, with the rest of the cell closed off behind the elevator like a lift shaft.
  // Its plaque is on the doorway wall, to the left of the door.
  function elevatorHall(d: Draft, title: string, lines: string[]) {
    const lobby = d.floor.label === "G";
    const hall = addRoom(d, lobby ? "lobby" : "hall", lobby ? "Lobby" : "Elevator hall")!;
    if (!lobby) {
      hall.cell = { x0: hall.x0, z0: hall.z0, x1: hall.x1, z1: hall.z1 };
      const mz = (hall.z0 + hall.z1) / 2;
      hall.x0 = hall.x1 - HALL_W; hall.z0 = mz - HALL_D / 2; hall.z1 = mz + HALL_D / 2;
    }
    const midZ = (hall.z0 + hall.z1) / 2;
    d.floor.elevator = { x: hall.x0, z: midZ, rot: FACE_ROT.W };
    d.floor.spawn = { x: hall.x0 + 1.8, z: midZ, yaw: -Math.PI / 2 };
    if (lobby) {
      const n = face(hall, "N");
      d.floor.signs.push(plaque(n, "N", n.len / 2, [title, ...lines]));
    } else {
      const e = face(hall, "E");
      d.floor.signs.push(plaque(e, "E", (e.len / 2 - DOOR_W / 2) / 2, [title, ...lines]));
    }
    return hall;
  }

  // Which kinds of room get windows: all of them, unless that would cost an artist a floor.
  let windowsIn = new Set<Work["type"]>(["paintings", "drawings", "prints"]);
  let hanging: Work["type"] = "paintings";

  // ── Lobby ──
  const lobby = newFloor("Lobby", null, "G");
  const floorOf = new Map<string, string[]>();   // filled in below; the lobby directory is written at the end
  const lobbyHall = elevatorHall(lobby, "The Collection", ["Paintings, drawings and prints", "Take the elevator to the galleries"]);
  const featured = works.find(w => w.title === featuredTitle);
  if (featured) {
    // Hung alone, centred on the south wall, larger-than-life is not the point: real size.
    const fr = frameFor(featured);
    const s = face(lobbyHall, "S");
    hang(lobby.floor, lobbyHall, featured, fr, "S", s.len / 2);
  }
  { // Two windows onto the garden, either side of the plaque on the north wall. (The south wall
    // backs onto the rest of the building, which the floors above stand over.)
    const n = face(lobbyHall, "N");
    lobby.windows.set(lobbyHall.id, [{ face: "N", at: n.len / 2 - 3.4, w: WIN_W }, { face: "N", at: n.len / 2 + 3.4, w: WIN_W }]);
  }

  // ── Galleries ──
  let label = 1;
  for (const { name, life } of artists) {
    const mine = works.filter(w => w.artist === name);
    if (!mine.length) continue;
    const groups = (["paintings", "drawings", "prints"] as const)
      .map(t => mine.filter(w => w.type === t).sort((a, b) => (a.year ?? 9999) - (b.year ?? 9999) || a.title.localeCompare(b.title)))
      .filter(g => g.length);
    // As many windows as fit without costing the artist a floor: in every room if possible,
    // else not in the most closely hung kind of room (prints, then drawings), else none.
    const kinds = (["prints", "drawings", "paintings"] as const).filter(t => mine.some(w => w.type === t));
    const tries = [...kinds.map((_, k) => new Set<Work["type"]>(kinds.slice(k))), new Set<Work["type"]>()];
    const floorsWith = (t: Set<Work["type"]>) => {
      const keep = floors.length;
      windowsIn = t;
      layoutArtist(name, life, mine, groups, label);
      const used = floors.length - keep;
      floors.length = keep;
      return used;
    };
    const fewest = floorsWith(tries[tries.length - 1]);
    windowsIn = tries.find(t => floorsWith(t) <= fewest)!;
    const used = layoutArtist(name, life, mine, groups, label);
    floorOf.set(name, [String(label), String(label + used - 1)]);
    label += used;
  }

  function layoutArtist(name: string, life: string, mine: Work[], groups: Work[][], first: number): number {
    let label = first;
    let d = newFloor(name, name, String(label++));
    const hallLines = (cont: boolean) => [life ? `${life}` : "", cont ? "continued" : `${mine.length} works`];
    elevatorHall(d, name, hallLines(false));
    const drafts = [d];
    for (const group of groups) {
      const queue = [...group];
      hanging = group[0].type;
      let n = 0;
      while (queue.length) {
        let room = addRoom(d, "gallery", "");
        if (!room) {
          finishFloor(d);
          d = newFloor(`${name} (continued)`, name, String(label++));
          drafts.push(d);
          elevatorHall(d, name, hallLines(true));
          room = addRoom(d, "gallery", "")!;
        }
        const before = d.floor.works.length;
        fillRoom(d, room, queue);
        n++;
        const hung = d.floor.works.slice(before);
        room.title = TYPE_LABEL[group[0].type] + (group.length > hung.length || n > 1 ? ` ${ROMAN[n] ?? n}` : "");
        room.subtitle = yearSpan(hung);
        if (group[0].type === "paintings") {
          room.bench = { x: (room.x0 + room.x1) / 2, z: (room.z0 + room.z1) / 2, w: 2.2, d: 0.55 };
        }
      }
    }
    finishFloor(d);
    // Each hall lists the rooms on its floor, on a plaque to the right of the doorway.
    for (const dr of drafts) {
      const hall = dr.floor.signs.find(s => s.style === "plaque")!;
      hall.lines.push(`Floor ${dr.floor.label}`);
      const list = dr.floor.rooms.filter(r => r.kind === "gallery").map(r => `${r.id}   ${r.title}${r.subtitle ? `  ·  ${r.subtitle}` : ""}`);
      const e = face(dr.floor.rooms[0], "E");
      dr.floor.signs.push(directory(e, "E", e.len - (e.len / 2 - DOOR_W / 2) / 2, ["On this floor", ...list]));
    }
    return drafts.length;
  }
  finishFloor(lobby);

  // Lobby directory, on the east wall.
  const e = face(lobbyHall, "E");
  lobby.floor.signs.push(directory(e, "E", e.len / 2, ["Directory", ...artists.filter(a => floorOf.has(a.name)).map(a => {
      const [f0, f1] = floorOf.get(a.name)!;
      return `${f0 === f1 ? `Floor ${f0}` : `Floors ${f0}–${f1}`}    ${a.name}${a.life ? `  (${a.life})` : ""}`;
    })], 0.9));

  return { height: HEIGHT, storey: STOREY, floors };
}
