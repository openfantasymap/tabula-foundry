// The bastion's two maps and the graph of places GlassBox runs on.
//
// Above ground is an OpenDorf sandbox realm (hex tiles), below ground an OpenDelve sandbox
// dungeon (rooms and corridors). The bastion keeps only the moves that built them (which tile or
// piece, where, turned how) and replays them with the two games' own rules, which are pure and
// seeded: the same moves always make the same maps, on every client.
//
// Places: every tile above (`a:q,r`), every piece below (`b:<id>`), and, when no world host is
// attached, the built-in surroundings (`w:wilds`, `w:village`, `w:market`). Tiles that touch are
// neighbours, so are pieces joined by a door; the keep's tile (the gate) and the stairs below it
// are neighbours too, which is how the two views make one bastion. The wilds touch every tile at
// the edge of the land; the village lies beyond the gate, the market beyond the village.
import * as Dorf from './dorf/rules.js';
import * as Delve from './delve/rules.js';
import { PIECES } from './delve/pieces.js';
import { BASES } from './dorf/tiles.js';
import { roomList, roomKey, roomIdOf, links, boundaryRooms } from './blueprint.js';

const cache = { above: null, below: null };

/** The OpenDorf state for the bastion's surface (`above`: { seed, moves }), replayed and cached. */
export function aboveState(above) {
  let c = cache.above;
  const fits = c && c.seed === above.seed && c.n <= above.moves.length && c.moves.every((m, i) => m === above.moves[i]);
  if (!fits) c = cache.above = { seed: above.seed, n: 0, moves: [], state: Dorf.newGame(above.seed, { mode: 'sandbox' }) };
  for (let i = c.n; i < above.moves.length; i++) {
    const m = above.moves[i];
    Dorf.choose(c.state, m.kind);
    if (!Dorf.place(c.state, m.q, m.r, m.rot)) throw new Error(`above: move ${i} (${JSON.stringify(m)}) does not fit`);
    c.moves.push(m);
    c.n++;
  }
  return c.state;
}

/** The OpenDelve state for the bastion's cellars (`below`: { seed, moves }), replayed and cached. */
export function belowState(below) {
  let c = cache.below;
  const fits = c && c.seed === below.seed && c.n <= below.moves.length && c.moves.every((m, i) => m === below.moves[i]);
  if (!fits) c = cache.below = { seed: below.seed, n: 0, moves: [], state: Delve.newGame(below.seed, { mode: 'sandbox' }) };
  for (let i = c.n; i < below.moves.length; i++) {
    const m = below.moves[i];
    Delve.choose(c.state, m.kind, m.style);
    if (!Delve.place(c.state, m.rot, m.x, m.y)) throw new Error(`below: move ${i} (${JSON.stringify(m)}) does not fit`);
    c.moves.push(m);
    c.n++;
  }
  return c.state;
}

/** Forgets the replays (after loading another bastion, or in tests). */
export function forget() {
  cache.above = null;
  cache.below = null;
}

/** Would this tile fit there? Returns the rotations it fits in (OpenDorf's rules). */
export function aboveFits(above, kind, q, r) {
  const s = structuredClone(aboveState(above));
  if (!Dorf.choose(s, kind)) return [];
  return Dorf.legalRotations(s, s.queue[0], q, r);
}

/** Where a tile of `kind` fits: [{ q, r, rots }]. */
export function aboveSpots(above, kind) {
  const s = structuredClone(aboveState(above));
  if (!Dorf.choose(s, kind)) return [];
  return Dorf.legalSpots(s, s.queue[0]).map((x) => ({ q: x.q, r: x.r, rots: x.rots || Dorf.legalRotations(s, s.queue[0], x.q, x.r) }));
}

/** Where a piece of `kind` and `style` fits below: [{ x, y, options: [{ rot, x, y }] }]. */
export function belowSpots(below, kind, style) {
  const s = structuredClone(belowState(below));
  const piece = Delve.choose(s, kind, style);
  if (!piece) return [];
  return Delve.legalSpots(s, piece);
}

/** The words a tile answers to, for seats and lands: its land(s) and its base. */
export function tileWords(t) {
  const out = [];
  if (t.feature) out.push(t.feature);
  if (t.mix) out.push(t.mix);
  const b = t.base;
  if (b === 'grass') { if (!t.feature) out.push('grass'); } else if (b.startsWith('water')) out.push('sea');
  else if (b.startsWith('coast')) out.push('coast');
  else if (b.startsWith('river')) out.push('river');
  else if (b.startsWith('ford')) out.push('ford', 'river', 'road');
  else if (b === 'bridge') out.push('bridge', 'river', 'road');
  else if (b.startsWith('road')) out.push('road');
  return out;
}

/** The cells a piece covers, and its area (cells / 9, rounded up; corridors 0). */
export function pieceArea(p) {
  if (!PIECES[p.kind]?.room) return 0;
  return Math.max(1, Math.ceil(Delve.pieceCells(p).length / 9));
}

/** Pieces joined to piece `id` by a door. */
export function pieceLinks(dstate, id) {
  const p = dstate.pieces[id];
  return p ? Delve.linksOf(dstate, p) : [];
}

export const aKey = (q, r) => `a:${q},${r}`;
export const bKey = (id) => `b:${id}`;
export const WORLD_PLACES = ['w:wilds', 'w:village', 'w:market'];

/**
 * The graph: { keys: [place keys], index: Map key -> i, edges: [[i, j]...], graph: neighbours per
 * place, gate, boundary: [tile keys at the edge] }. `gate` is the keep's tile key; `standalone`
 * adds the built-in surroundings.
 */
export function buildGraph(state, { standalone = true, gate = null } = {}) {
  if (state.site === 'building') return buildingGraph(state, { standalone, gate });
  const ds = aboveState(state.above);
  const bs = belowState(state.below);
  const keys = [];
  for (const t of Object.values(ds.tiles)) keys.push(aKey(t.q, t.r));
  for (const p of Object.values(bs.pieces)) keys.push(bKey(p.id));
  if (standalone) keys.push(...WORLD_PLACES);
  const index = new Map(keys.map((k, i) => [k, i]));
  const graph = keys.map(() => []);
  const link = (a, b) => {
    const i = index.get(a);
    const j = index.get(b);
    if (i === undefined || j === undefined || i === j || graph[i].includes(j)) return;
    graph[i].push(j);
    graph[j].push(i);
  };
  const boundary = [];
  for (const t of Object.values(ds.tiles)) {
    let n = 0;
    for (const nb of Dorf.neighbours(t.q, t.r)) {
      if (ds.tiles[Dorf.key(nb.q, nb.r)]) { n++; link(aKey(t.q, t.r), aKey(nb.q, nb.r)); }
    }
    if (n < 6) boundary.push(aKey(t.q, t.r));
  }
  for (const p of Object.values(bs.pieces)) for (const id of Delve.linksOf(bs, p)) link(bKey(p.id), bKey(id));
  const gateKey = gate || aKey(0, 0);
  // The stairs down stand under the gate.
  link(gateKey, bKey(bs.entrance || 1));
  if (standalone) {
    for (const b of boundary) link('w:wilds', b);
    link('w:village', gateKey);
    link('w:market', 'w:village');
  }
  // Neighbours in a fixed order, so GlassBox's breadth-first searches are the same everywhere.
  for (const g of graph) g.sort((a, b) => a - b);
  return { keys, index, graph, gate: gateKey, boundary, above: ds, below: bs };
}

/**
 * One building's graph: every room of its plan (`r:<id>`), joined by doors, arches, gates and
 * stairs; the gate is the keep's room (else the entrance); the wilds touch every room with a wall
 * on the outside, the village lies beyond the gate.
 */
function buildingGraph(state, { standalone, gate }) {
  const plan = state.plan;
  const keys = roomList(plan).map((r) => roomKey(r.id));
  if (standalone) keys.push(...WORLD_PLACES);
  const index = new Map(keys.map((k, i) => [k, i]));
  const graph = keys.map(() => []);
  const link = (a, b) => {
    const i = index.get(a);
    const j = index.get(b);
    if (i === undefined || j === undefined || i === j || graph[i].includes(j)) return;
    graph[i].push(j);
    graph[j].push(i);
  };
  const L = links(plan, roomIdOf(gate));
  for (const [a, b] of L.pairs) link(roomKey(a), roomKey(b));
  const gateKey = gate || (L.entrance ? roomKey(L.entrance) : keys[0] || 'r:1');
  const boundary = boundaryRooms(plan).map(roomKey);
  if (standalone) {
    for (const b of boundary) link('w:wilds', b);
    link('w:village', gateKey);
    link('w:market', 'w:village');
  }
  for (const g of graph) g.sort((a, b) => a - b);
  return { keys, index, graph, gate: gateKey, boundary, above: { tiles: {} }, below: { pieces: {}, cells: {} } };
}

/** Is a place inside the bastion (not one of the world's)? */
export const inBastion = (k) => k.startsWith('a:') || k.startsWith('b:') || k.startsWith('r:');

export { BASES, PIECES };
