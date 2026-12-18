// The blueprint of a one-building bastion: rooms drawn on a grid of 5-foot squares, storey by
// storey, with their doors, windows, gates and stairs. Pure and deterministic (no DOM, no
// randomness), so the engine, the editor, the 3D view, the sheet and the tests read it alike.
//
// A plan is plain JSON, part of the bastion's state and changed only by commands:
//
//   { w, h,                         the grid, in squares (x right, y down)
//     rooms: { "<id>": { id, s, kind, rects: [[x, y, w, h], ...], name, built, left, style, grow } },
//     next,                         the next room id
//     open: [{ s, x, y, d, t }],    openings: on the east (d = "e") or south ("s") side of cell
//                                   (x, y) of storey s; t: door, arch, window or gate
//     stairs: [{ s, x, y }],        a flight from storey s up to s + 1, in cell (x, y)
//     style }                       the building's style (a room may have its own: a wing)
//
// Storeys: -1 is the cellar, 0 the ground floor, 1 and up the upper floors. Kinds: a `room`
// (walled and roofed), a `tower` (a room that rises with crenellations), a `yard` (an open
// courtyard on the ground, walled where it meets the outside: the outer wall, with its gate).
// A room is the union of its rectangles (L-shapes and merged rectangles), and must hold together.

export const GRID = 48;
export const STOREYS = [-1, 0, 1, 2, 3];
export const KINDS = ['room', 'tower', 'yard'];
export const OPENINGS = ['door', 'arch', 'window', 'gate'];
export const STYLES = ['stone', 'timber', 'dwarven', 'elven', 'desert'];
export const MAX_RECTS = 16;
const MIN_AREA = { room: 2, tower: 4, yard: 4 };
const DIRS = { n: [0, -1], e: [1, 0], s: [0, 1], w: [-1, 0] };

export const enclosed = (r) => !!r && (r.kind === 'room' || r.kind === 'tower');
export const roomKey = (id) => `r:${id}`;
export const roomIdOf = (key) => (typeof key === 'string' && key.startsWith('r:') ? Number(key.slice(2)) : null);
const ck = (x, y) => `${x},${y}`;

/** An empty plan. */
export function newPlan(style = 'stone') {
  return { w: GRID, h: GRID, rooms: {}, next: 1, open: [], stairs: [], style };
}

/** The rooms in id order. */
export const roomList = (plan) => Object.values(plan.rooms).sort((a, b) => a.id - b.id);

/** The cells of a set of rectangles, unique, in row order: [[x, y], ...]. */
export function rectCells(rects) {
  const seen = new Set();
  const out = [];
  for (const [x0, y0, w, h] of rects) {
    for (let y = y0; y < y0 + h; y++) for (let x = x0; x < x0 + w; x++) {
      const k = ck(x, y);
      if (!seen.has(k)) { seen.add(k); out.push([x, y]); }
    }
  }
  return out.sort((a, b) => a[1] - b[1] || a[0] - b[0]);
}

/** A room's cells (its shape now; `future`: with the part being added, if it is growing). */
export const cellsOf = (room, future = false) => rectCells(future && room.grow ? room.grow : room.rects);
/** A room's area in squares. */
export const areaOfRoom = (room, future = false) => cellsOf(room, future).length;

/** The bounding box of a room: { x0, y0, x1, y1 } (x1, y1 exclusive). */
export function boundsOf(cells) {
  let x0 = Infinity; let y0 = Infinity; let x1 = -Infinity; let y1 = -Infinity;
  for (const [x, y] of cells) { x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x + 1); y1 = Math.max(y1, y + 1); }
  return { x0, y0, x1, y1 };
}

/** Which room holds each cell of storey `s`: Map "x,y" -> room. Growing rooms reserve their new shape. */
export function storeyMap(plan, s, { future = true } = {}) {
  const m = new Map();
  for (const r of roomList(plan)) {
    if (r.s !== s) continue;
    for (const [x, y] of cellsOf(r, future)) m.set(ck(x, y), r);
  }
  return m;
}

/** The room at a cell of a storey, or null. */
export function roomAt(plan, s, x, y) {
  for (const r of roomList(plan)) {
    if (r.s !== s) continue;
    if ((r.grow || r.rects).some(([rx, ry, w, h]) => x >= rx && x < rx + w && y >= ry && y < ry + h)) return r;
  }
  return null;
}

/** Is a set of cells all of one piece (four-way)? */
export function connected(cells) {
  if (!cells.length) return false;
  const set = new Set(cells.map(([x, y]) => ck(x, y)));
  const seen = new Set([ck(...cells[0])]);
  const q = [cells[0]];
  while (q.length) {
    const [x, y] = q.shift();
    for (const [dx, dy] of Object.values(DIRS)) {
      const k = ck(x + dx, y + dy);
      if (set.has(k) && !seen.has(k)) { seen.add(k); q.push([x + dx, y + dy]); }
    }
  }
  return seen.size === set.size;
}

/** Cuts a set of cells into rectangles (rows first, then rows of the same span stacked). */
export function cellsToRects(cells) {
  const set = new Set(cells.map(([x, y]) => ck(x, y)));
  const rows = new Map();
  for (const [x, y] of [...cells].sort((a, b) => a[1] - b[1] || a[0] - b[0])) {
    if (!rows.has(y)) rows.set(y, []);
    rows.get(y).push(x);
  }
  // Runs along each row.
  const runs = [];
  for (const [y, xs] of [...rows.entries()].sort((a, b) => a[0] - b[0])) {
    let start = xs[0]; let prev = xs[0];
    for (let i = 1; i <= xs.length; i++) {
      if (i < xs.length && xs[i] === prev + 1) { prev = xs[i]; continue; }
      runs.push({ x: start, y, w: prev - start + 1 });
      if (i < xs.length) { start = xs[i]; prev = xs[i]; }
    }
  }
  // Stack runs of the same span on consecutive rows.
  const out = [];
  const open = new Map(); // "x,w" -> rect being stacked
  for (const r of runs) {
    const k = `${r.x},${r.w}`;
    const o = open.get(k);
    if (o && o[1] + o[3] === r.y) o[3]++;
    else { const n = [r.x, r.y, r.w, 1]; out.push(n); open.set(k, n); }
  }
  void set;
  return out;
}

// ---------------------------------------------------------------------------------------------
// Edges, openings and stairs

/** An edge in its canonical form: the east or south side of a cell. */
export function edgeOf(x, y, d) {
  if (d === 'e' || d === 's') return { x, y, d };
  if (d === 'w') return { x: x - 1, y, d: 'e' };
  if (d === 'n') return { x, y: y - 1, d: 's' };
  return null;
}
/** The two cells an edge parts. */
export const edgeCells = ({ x, y, d }) => [[x, y], d === 'e' ? [x + 1, y] : [x, y + 1]];

/** The rooms on either side of an edge of storey s (null: outside). */
export function edgeRooms(plan, s, e, map = null) {
  const m = map || storeyMap(plan, s);
  const [[ax, ay], [bx, by]] = edgeCells(e);
  return [m.get(ck(ax, ay)) || null, m.get(ck(bx, by)) || null];
}

/** Why an opening cannot go on its edge (null: it can). */
export function openingProblem(plan, o, map = null) {
  if (!OPENINGS.includes(o.t)) return 'kind';
  if (!STOREYS.includes(o.s)) return 'storey';
  const [a, b] = edgeRooms(plan, o.s, o, map);
  if (a === b) return a ? 'inside' : 'nowall';
  const outside = !a || !b;
  const inner = a || b;
  const other = a && b ? (a === inner ? b : a) : null;
  switch (o.t) {
    case 'door':
      if (outside) return o.s === 0 ? null : 'outdoorUp';
      return null;
    case 'arch':
      return outside ? 'outside' : null;
    case 'window':
      if (o.s < 0) return 'cellarWindow';
      if (outside) return enclosed(inner) ? null : 'yardWindow';
      return (enclosed(a) && b.kind === 'yard') || (enclosed(b) && a.kind === 'yard') ? null : 'innerWindow';
    case 'gate':
      if (o.s !== 0) return 'gateUp';
      return outside ? null : 'gateInside';
  }
  void other;
  return 'kind';
}

/** Why a flight of stairs cannot go up from storey s at (x, y) (null: it can). */
export function stairsProblem(plan, st) {
  if (!STOREYS.includes(st.s) || !STOREYS.includes(st.s + 1)) return 'storey';
  if (!enclosed(roomAt(plan, st.s, st.x, st.y))) return 'noRoomBelow';
  if (!enclosed(roomAt(plan, st.s + 1, st.x, st.y))) return 'noRoomAbove';
  return null;
}

/** Drops the openings and stairs the plan no longer has walls or rooms for. Returns what went. */
export function prune(plan) {
  const maps = new Map();
  const mapOf = (s) => { if (!maps.has(s)) maps.set(s, storeyMap(plan, s)); return maps.get(s); };
  const gone = { open: 0, stairs: 0 };
  const seen = new Set();
  plan.open = plan.open.filter((o) => {
    const k = `${o.s},${o.x},${o.y},${o.d}`;
    const ok = !seen.has(k) && !openingProblem(plan, o, mapOf(o.s));
    seen.add(k);
    if (!ok) gone.open++;
    return ok;
  });
  const seenS = new Set();
  plan.stairs = plan.stairs.filter((st) => {
    const k = `${st.s},${st.x},${st.y}`;
    // One flight up from a cell (flights may stack, storey on storey, as in a stair tower).
    const ok = !seenS.has(k) && !stairsProblem(plan, st);
    seenS.add(k);
    if (!ok) gone.stairs++;
    return ok;
  });
  return gone;
}

// ---------------------------------------------------------------------------------------------
// Checking a plan

/**
 * Why a room's shape cannot stand (null: it can): its rectangles, the grid, its kind and
 * storey, one piece, no overlap with the storey's other rooms, and something to stand on.
 * Returns { code, ...args } so the page can say it in either language.
 */
export function shapeProblem(plan, { id = null, s, kind, rects }) {
  if (!KINDS.includes(kind)) return { code: 'kind' };
  if (!STOREYS.includes(s)) return { code: 'storey' };
  if (kind === 'yard' && s !== 0) return { code: 'yardUp' };
  if (!Array.isArray(rects) || !rects.length || rects.length > MAX_RECTS) return { code: 'rects' };
  for (const r of rects) {
    if (!Array.isArray(r) || r.length !== 4 || !r.every(Number.isInteger)) return { code: 'rects' };
    const [x, y, w, h] = r;
    if (w < 1 || h < 1 || x < 0 || y < 0 || x + w > plan.w || y + h > plan.h) return { code: 'grid' };
  }
  const cells = rectCells(rects);
  if (cells.length < MIN_AREA[kind]) return { code: 'small', min: MIN_AREA[kind] };
  if (!connected(cells)) return { code: 'apart' };
  const m = storeyMap(plan, s);
  for (const [x, y] of cells) {
    const o = m.get(ck(x, y));
    if (o && o.id !== id) return { code: 'overlap', with: o.id };
  }
  if (s >= 1) {
    const below = storeyMap(plan, s - 1);
    for (const [x, y] of cells) if (!enclosed(below.get(ck(x, y)))) return { code: 'float', x, y };
  }
  return null;
}

/** Every room above rests on enclosed rooms (the whole plan). Returns the first problem or null. */
export function supportProblem(plan) {
  for (const r of roomList(plan)) {
    if (r.s < 1) continue;
    const below = storeyMap(plan, r.s - 1);
    for (const [x, y] of cellsOf(r, true)) if (!enclosed(below.get(ck(x, y)))) return { code: 'carries', id: r.id, x, y };
  }
  return null;
}

// ---------------------------------------------------------------------------------------------
// The plan as places: rooms joined by doors, arches, gates and stairs

/**
 * The rooms' links: [[idA, idB], ...] (sorted, each once), the rooms with a way out (an outer
 * door or gate on the ground), and the entrance (the first gate's room, else the first outer
 * door's, else `fallback`).
 */
export function links(plan, fallback = null) {
  const pairs = new Set();
  const out = [];
  const add = (a, b) => {
    if (a === b) return;
    const k = a < b ? `${a},${b}` : `${b},${a}`;
    if (!pairs.has(k)) { pairs.add(k); out.push(a < b ? [a, b] : [b, a]); }
  };
  const exits = [];
  const maps = new Map();
  const mapOf = (s) => { if (!maps.has(s)) maps.set(s, storeyMap(plan, s, { future: false })); return maps.get(s); };
  const ordered = [...plan.open].sort((p, q) => p.s - q.s || p.y - q.y || p.x - q.x || p.d.localeCompare(q.d));
  for (const o of ordered) {
    if (o.t === 'window') continue;
    const [a, b] = edgeRooms(plan, o.s, o, mapOf(o.s));
    if (a && b) add(a.id, b.id);
    else if (a || b) exits.push({ id: (a || b).id, t: o.t });
  }
  // Rooms of one yard and the open ground: a yard is joined to a room only by a door.
  for (const st of [...plan.stairs].sort((p, q) => p.s - q.s || p.y - q.y || p.x - q.x)) {
    const a = roomAt(plan, st.s, st.x, st.y);
    const b = roomAt(plan, st.s + 1, st.x, st.y);
    if (a && b) add(a.id, b.id);
  }
  out.sort((p, q) => p[0] - q[0] || p[1] - q[1]);
  const gate = exits.find((e) => e.t === 'gate') || exits[0];
  return { pairs: out, exits: [...new Set(exits.map((e) => e.id))], entrance: gate ? gate.id : fallback };
}

/** Rooms that cannot be reached from the entrance (by doors, arches, gates and stairs). */
export function unreachable(plan, entrance) {
  if (entrance === null || entrance === undefined) return roomList(plan).map((r) => r.id);
  const { pairs } = links(plan, entrance);
  const nb = new Map();
  for (const [a, b] of pairs) { (nb.get(a) || nb.set(a, []).get(a)).push(b); (nb.get(b) || nb.set(b, []).get(b)).push(a); }
  const seen = new Set([entrance]);
  const q = [entrance];
  while (q.length) for (const n of nb.get(q.shift()) || []) if (!seen.has(n)) { seen.add(n); q.push(n); }
  return roomList(plan).map((r) => r.id).filter((id) => !seen.has(id));
}

/** Rooms with a wall on the outside (or yards): where the wilds come in. */
export function boundaryRooms(plan) {
  const out = [];
  for (const r of roomList(plan)) {
    if (r.s < 0) continue;
    const m = storeyMap(plan, r.s, { future: false });
    if (r.kind === 'yard' || cellsOf(r).some(([x, y]) => Object.values(DIRS).some(([dx, dy]) => !m.get(ck(x + dx, y + dy))))) out.push(r.id);
  }
  return out;
}

// ---------------------------------------------------------------------------------------------
// What a facility asks of a room

/**
 * The kinds of room a facility may stand in: its catalogue's `rooms` ("room": any walled room,
 * towers too; "cellar": a walled room below ground; "tower"; "yard"; "any"), or, when it says
 * none: anything, for a bastion system; a walled room for one that stood in a cellar (a cave's
 * room for those that need one); and nothing for one that needs land round it.
 */
export function roomsFor(def, sys = null) {
  if (Array.isArray(def.rooms)) return def.rooms;
  if (sys) return ['any'];
  const seat = def.seat || [];
  if (def.where === 'below') return seat.every((k) => ['mine', 'lake', 'grove', 'grotto'].includes(k)) ? ['cellar'] : ['room'];
  return [];
}

/** May a facility with these `rooms` stand in this room? */
export function roomTakes(rooms, room) {
  if (!room) return false;
  return rooms.some((k) => k === 'any'
    || (k === 'room' && enclosed(room))
    || (k === 'cellar' && enclosed(room) && room.s < 0)
    || (k === 'upper' && enclosed(room) && room.s > 0)
    || (k === 'tower' && room.kind === 'tower')
    || (k === 'yard' && room.kind === 'yard'));
}

/** A room's name for people: its own, else "<Kind> <id>". */
export function roomLabel(room, words = { room: 'Room', tower: 'Tower', yard: 'Yard' }) {
  return room.name || `${words[room.kind] || 'Room'} ${room.id}`;
}

/** A plan's own fingerprint-friendly copy, with the rooms' keys in id order. */
export function tidy(plan) {
  const rooms = {};
  for (const r of roomList(plan)) rooms[r.id] = r;
  plan.rooms = rooms;
  return plan;
}

export { DIRS };
