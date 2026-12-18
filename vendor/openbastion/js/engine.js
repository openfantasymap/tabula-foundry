// OpenBastion's engine: pure, seeded and deterministic, with no DOM, so the tests, the balance
// tool, every player's browser and the Dungeon Master's run it alike.
//
// The bastion's state is plain JSON. Everything that changes it is a command (`apply`), so a
// bastion is its first state plus its commands, and two clients that apply the same commands get
// the same fingerprint. Time passes by days: one GlassBox tick a day (the rules package's units
// and rules, js/glassbox/glassbox.js), and every `turn_days` a bastion turn: storage, loyalty,
// training, omens, rumours, an event (maybe an attack), and the turn's log.
//
// `ctx` is a compiled rules set (js/package.js: compileRules) for the state's settings.
import { newState as gbNewState, addUnit, step, around } from './glassbox/glassbox.js';
import { seedFrom, rand, weighted } from './glassbox/rng.js';
import { fingerprint as fp } from './glassbox/fingerprint.js';
import { roll, die, average, parseAmount } from './dice.js';
import { cmpTest } from './glassbox/glassbox.js';
import { aboveState, belowState, buildGraph, tileWords, pieceArea, aKey, bKey, inBastion } from './places.js';
import * as Dorf from './dorf/rules.js';
import * as Delve from './delve/rules.js';
import { PIECES } from './delve/pieces.js';
import {
  newPlan, roomList, roomKey, roomIdOf, cellsOf, areaOfRoom, rectCells, shapeProblem, supportProblem, prune, openingProblem,
  stairsProblem, edgeOf, roomsFor, roomTakes, links, STYLES, KINDS, tidy,
} from './blueprint.js';
import { CREW_OPS, newCrew, crewCommand, settle as crewSettle, endDowntime, crewAttack, crewBuildCheck } from './crew.js';

export const FORMAT = 'openbastion/1';
export const DM = 'dm';
export const SEASONS = ['spring', 'summer', 'autumn', 'winter'];
const SEASON_VALUE = { spring: 0.75, summer: 1, autumn: 0.6, winter: 0.25 };
const DM_ONLY = new Set(['advance', 'settings', 'adjust', 'character', 'give', 'event', 'raid', 'rename', 'location', 'forgive', 'roll']);
export const ACCOUNT = 0;

export class CommandError extends Error {
  constructor(code, message, args = {}) {
    super(message);
    this.code = code;
    this.args = args;
  }
}
const fail = (code, message, args) => { throw new CommandError(code, message, args); };

// ---------------------------------------------------------------------------------------------
// Creating a bastion

/**
 * A new bastion: its keep stands on the hearth tile, the stairs go down from it, and its stores
 * are the rules' starting ones. `opts`: { seed, name, preset, toggles, params, characters,
 * location, turnDays }.
 */
export function createBastion(ctx, opts = {}) {
  const seed = String(opts.seed ?? Math.floor(Math.random() * 1e9));
  const state = {
    format: FORMAT,
    id: opts.id || `b${seedFrom(`${seed}|${opts.name || ''}`).toString(36)}`,
    name: opts.name || 'The Bastion',
    seed,
    rng: seedFrom(`bastion|${seed}`),
    location: { world: '', place: '', lon: null, lat: null, ...(opts.location || {}) },
    day: 0,
    turn: 0,
    settings: { preset: opts.preset || 'keep', toggles: { ...(opts.toggles || {}) }, params: { ...(opts.params || {}) }, turnDays: opts.turnDays || null },
    rules: rulesRecord(ctx),
    characters: (opts.characters || []).map((c, i) => ({ id: c.id || `c${i + 1}`, name: c.name || `Character ${i + 1}`, player: c.player || '' })),
    above: { seed: `${seed}-above`, moves: [] },
    below: { seed: `${seed}-below`, moves: [] },
    facilities: {},
    staff: {},
    defenders: {},
    nextId: 1,
    stores: {},
    tick: 0,
    places: [],
    maps: {},
    units: {},
    modifiers: [],
    pending: [],
    foretold: null,
    fired: {},
    rumoursUsed: [],
    flags: {},
    turnStart: null,
    ledger: {},
    log: [],
    journal: [],
    history: [],
  };
  for (const [r, v] of Object.entries(ctx.engine.start || {})) state.stores[r] = Number(v);
  // A crew's lair (js/crew.js): the crew's tracks, its factions, its scoundrels.
  if (ctx.crew) newCrew(ctx, state);
  const keep = Object.values(ctx.cat.facilities).find((f) => f.start);
  if (opts.site === 'building') {
    // One building: its blueprint starts with a hall on the ground floor, built, with a door out;
    // the keep (the rules' starting facility, if they have one) stands in it.
    state.site = 'building';
    state.plan = newPlan(STYLES.includes(opts.style) ? opts.style : 'stone');
    const W = keep ? Math.max(4, Math.ceil(Math.sqrt(squaresNeeded(ctx, keep)))) : 4;
    const H = keep ? Math.max(4, Math.ceil(squaresNeeded(ctx, keep) / W)) : 4;
    const x0 = Math.floor((state.plan.w - W) / 2);
    const y0 = Math.floor((state.plan.h - H) / 2);
    state.plan.rooms[1] = { id: 1, s: 0, kind: 'room', rects: [[x0, y0, W + 1, H]], name: '', built: true, left: 0 };
    state.plan.next = 2;
    state.plan.open.push({ s: 0, x: x0 + Math.floor(W / 2), y: y0 + H - 1, d: 's', t: 'door' });
    if (keep) {
      const id = `f${state.nextId++}`;
      state.facilities[id] = { id, type: keep.id, owner: null, view: 'above', at: [roomKey(1)], status: 'ready', left: 0, order: null, pending: null, per: squaresNeeded(ctx, keep) || 9 };
    }
  } else if (keep) {
    const id = `f${state.nextId++}`;
    state.facilities[id] = { id, type: keep.id, owner: null, view: 'above', at: [aKey(0, 0)], status: 'ready', left: 0, order: null, pending: null };
  }
  state.turnStart = { stores: { ...state.stores } };
  logLine(state, { t: 'founded', name: state.name });
  return state;
}

/**
 * What a bastion remembers of its rules: the set's hash, and each package by id and version (a
 * group's own package also by its own hash, so a save can ask for exactly that file again).
 */
export function rulesRecord(ctx) {
  return { hash: ctx.hash, packages: ctx.packages.map((p) => ({ id: p.id, version: p.version, origin: p.origin, ...(p.origin !== 'shipped' && p.hash ? { hash: p.hash, name: p.name } : {}) })) };
}

// ---------------------------------------------------------------------------------------------
// A bastion system from the group's own book (ctx.sys, RULES-FORMAT.md): sizes, level gates,
// orders with outcomes, event tables, an attack rule. None of it runs when ctx.sys is null.

/** A facility's size (its own, once enlarged, else its kind's). */
export function sizeOf(ctx, f) {
  const id = f.size || facDef(ctx, f)?.size;
  return ctx.sys?.sizes.find((z) => z.id === id) || null;
}

/** The size a facility grows into next, or null. */
export function nextSize(ctx, f) {
  const sizes = ctx.sys?.sizes || [];
  const cur = sizeOf(ctx, f);
  const i = cur ? sizes.indexOf(cur) : -1;
  return i >= 0 && i + 1 < sizes.length ? sizes[i + 1] : null;
}

// ---------------------------------------------------------------------------------------------
// One building (state.site === 'building'): rooms on a blueprint (js/blueprint.js) instead of
// tiles and cellars. A facility stands in a room; the room's squares must fit its size.

/** The squares a facility needs: its size's space (a system's), or its own `squares` (9 if none). */
export function squaresNeeded(ctx, def, sizeId = null) {
  if (ctx.sys) {
    const z = ctx.sys.sizes.find((x) => x.id === (sizeId || def.size));
    return z ? Math.ceil((Number(z.space) || 0) * (Number(ctx.sys.space_squares) || 1)) : 0;
  }
  return Number(def.squares ?? 9);
}

/** What a room too small for its facility does: refuse, warn or nothing (the DM's choice, else the rules'). */
export function fitMode(state, ctx) {
  return state.settings.fit || (ctx.sys ? ctx.sys.room_fit : ctx.engine.room_fit) || 'refuse';
}

/** Does a room fit a facility (of a size)? { ok, need, have, mode }. */
export function roomFit(state, ctx, def, room, sizeId = null, future = false) {
  const need = squaresNeeded(ctx, def, sizeId);
  const have = room ? areaOfRoom(room, future) : 0;
  const mode = fitMode(state, ctx);
  return { ok: mode !== 'refuse' || have >= need, short: mode !== 'off' && have < need, need, have, mode };
}

/** A blueprint room by its place key. */
export const roomOf = (state, key) => (state.plan ? state.plan.rooms[roomIdOf(key)] || null : null);

const ROOM_KIND_COST = { room: 1, tower: 2, yard: 0.5 };
/** What raising `squares` squares of a kind of room costs, in coin. */
export function roomCost(ctx, kind, squares) {
  if (!ctx.toggles.costs) return 0;
  const per = ctx.engine.room_cost_per_square ?? (ctx.sys ? 0 : ctx.engine.dig_cost_per_cell ?? 2);
  return Math.round(per * squares * (ROOM_KIND_COST[kind] ?? 1) * 10) / 10;
}
/** The days raising them takes. */
export function roomDays(ctx, kind, squares) {
  if (!ctx.toggles.buildtime) return 0;
  const per = ctx.engine.room_days_per_square ?? (ctx.sys ? 0 : 0.25);
  return Math.ceil(per * squares * (ROOM_KIND_COST[kind] ?? 1));
}

/** A character's level (the system's starting level until the DM sets it). */
export function levelOf(state, ctx, who) {
  const c = state.characters.find((x) => x.id === who);
  return c?.level ?? ctx.sys?.start_level ?? 1;
}

/** How many facilities of a category a character of `level` may have (Infinity: no limit). */
export function allowance(ctx, level, category) {
  const cat = ctx.sys?.categories[category];
  if (!cat || !cat.counts) return Infinity;
  let n = 0;
  for (const row of ctx.sys.levels) if (row.level <= level) n = row.counts[category] ?? n;
  return n;
}

/** Level gates: may `owner` have one more facility of `type`? { ok, why, level, have, may }. */
export function gate(state, ctx, type, owner) {
  if (!ctx.sys || ctx.toggles.gates === false || !owner || owner === DM) return { ok: true };
  const def = ctx.cat.facilities[type];
  const level = levelOf(state, ctx, owner);
  if (def.level && level < def.level) return { ok: false, why: 'level', level, need: def.level };
  const may = allowance(ctx, level, def.category);
  if (may !== Infinity) {
    const have = Object.values(state.facilities).filter((f) => f.owner === owner && facDef(ctx, f)?.category === def.category).length;
    if (have >= may) return { ok: false, why: 'count', level, have, may, category: def.category };
  }
  return { ok: true };
}

/** The facilities that could take an order of `kind`. */
const takes = (ctx, f, kind) => Object.values(facDef(ctx, f).orders).some((o) => o.kind === kind);

/** Starts the order's work (pays what the chosen outcome costs). Returns false if it cannot pay. */
function startTask(state, ctx, f, o, out, strict) {
  try { pay(state, ctx, out?.costs || {}); } catch (e) { if (strict) throw e; return false; }
  const days = out?.days ?? o.days ?? turnDays(state, ctx);
  f.task = { order: o.id, option: out?.id || null, left: days };
  return true;
}

/** An order's work is done: the check (if any), what it gives, then again or idle. */
function finishTask(state, ctx, f, say) {
  const def = facDef(ctx, f);
  const o = def.orders[f.task.order];
  const out = o?.outcomes?.find((x) => x.id === f.task.option) || null;
  const line = { t: 'orderDone', fid: f.id, type: f.type, order: f.task.order, option: out?.id || null, label: out ? { en: out.name, ...(out.name_it ? { it: out.name_it } : {}) } : null, got: {} };
  let ok = true;
  if (out?.rollDice) {
    line.roll = roll(state, out.rollDice);
    line.dc = out.dc ?? 0;
    ok = line.roll >= line.dc;
    line.ok = ok;
  }
  for (const [res, a] of Object.entries(ok ? out?.gives || {} : out?.fails || {})) {
    const n = roll(state, a);
    state.stores[res] = Math.max(0, (state.stores[res] || 0) + n);
    line.got[res] = n;
  }
  say(line);
  if (ok) for (const [kind, a] of Object.entries(out?.defenders || {})) doEffect(state, ctx, { t: 'defendersJoin', id: kind, amount: a }, say);
  if (o?.repeat && startTask(state, ctx, f, o, out, false)) return;
  if (o?.repeat) say({ t: 'orderStopped', fid: f.id, type: f.type, order: o.id });
  f.task = null;
  f.order = null;
}

/** Each day: orders at work count down, and those done give what they make. Returns true if any ended. */
function progressTasks(state, ctx) {
  let changed = false;
  for (const f of Object.values(state.facilities).sort(byId)) {
    if (!f.task || !isReady(f)) continue;
    f.task.left = Math.max(0, f.task.left - 1);
    if (f.task.left) continue;
    const before = f.order;
    finishTask(state, ctx, f, (...ls) => { for (const l of ls) logLine(state, l); });
    if (f.order !== before) changed = true;
  }
  return changed;
}

/** Does an event table roll at the end of this turn? */
function tableDue(state, ctx, tb) {
  switch (tb.when) {
    case 'manual': return false;
    case 'order_all':
    case 'order_any': {
      const able = Object.values(state.facilities).filter((f) => isReady(f) && takes(ctx, f, tb.order_kind));
      const issued = able.filter((f) => state.issued?.[f.id] === tb.order_kind);
      return tb.when === 'order_any' ? issued.length > 0 : able.length > 0 && issued.length === able.length;
    }
    default: return state.turn % (tb.every || 1) === 0;
  }
}

/** Rolls on an event table and does what its row says. */
function rollTable(state, ctx, tb, say) {
  const r = roll(state, tb.dice);
  const row = tb.rows.find((x) => r >= x.min && r <= x.max) || null;
  say({ t: 'tableRoll', table: tb.id, name: { en: tb.name, ...(tb.name_it ? { it: tb.name_it } : {}) }, dice: tb.diceText, roll: r, label: row?.label || null, text: row?.text || null });
  if (row) for (const x of row.effects) doEffect(state, ctx, x, say);
}

/**
 * The attack rule of a bastion system, `dice`: roll a number of dice (its own, or the event row's,
 * with each facility's modifier); every die that shows one of `lose_on` takes a defender; with no
 * defenders, `undefended_damage` facilities are damaged instead. Returns log lines.
 */
export function bookAttack(state, ctx, dice = null, faction = null) {
  const A = ctx.sys?.attack;
  if (!A || A.method === 'none') return [];
  if (!ctx.toggles.attacks) return [{ t: 'attacksOff', id: 'book', label: { en: A.name || 'An attack', ...(A.name_it ? { it: A.name_it } : {}) } }];
  // A crew's lair: a faction's raid, fought out with fortune rolls (js/crew.js).
  if (A.method === 'fitd') return ctx.crew ? crewAttack(state, ctx, faction) : [];
  if (A.method === 'sum') {
    const a = ctx.script.attacks.find((x) => x.id === A.attackId);
    return a ? attack(state, ctx, a) : [];
  }
  let n = roll(state, dice || A.count);
  const mods = [];
  for (const m of A.modifiers) {
    const have = readyCount(state, m.facility);
    if (!have) continue;
    const k = m.dice * (m.each ? have : 1);
    n += k;
    mods.push({ facility: m.facility, dice: k });
  }
  n = Math.max(0, Math.round(n));
  const faces = [];
  for (let i = 0; i < n; i++) faces.push(die(state, A.sides));
  const hits = faces.filter((x) => A.lose_on.includes(x)).length;
  const had = Object.keys(state.defenders).length;
  const lines = [];
  const line = { t: 'bookAttack', label: { en: A.name || 'An attack', ...(A.name_it ? { it: A.name_it } : {}) }, n, sides: A.sides, faces, hits, lose_on: A.lose_on, mods, defenders: had, lost: 0, undefended: had === 0 };
  lines.push(line);
  const say = (...ls) => lines.push(...ls);
  if (had) {
    const pool = Object.values(state.defenders).sort(byId);
    for (let i = 0; i < hits && pool.length; i++) {
      const d = pool.splice(Math.floor(rand(state) * pool.length), 1)[0];
      delete state.defenders[d.id];
      line.lost++;
    }
  } else if (A.undefended_damage) doEffect(state, ctx, { t: 'damage', target: 'any', n: A.undefended_damage }, say);
  state.flags.lastAttack = { turn: state.turn, id: 'book', lost: line.lost };
  return lines;
}

// ---------------------------------------------------------------------------------------------
// Reading the state

export const turnDays = (state, ctx) => state.settings.turnDays || ctx.engine.turn_days || 10;
export const fingerprint = (state) => fp({ ...state, history: undefined });

export function seasonOf(state, ctx) {
  const d = ((ctx.engine.start_season_day ?? 90) + state.day) % 360;
  return SEASONS[Math.floor(d / 90)];
}

/** A facility's catalogue entry. */
export const facDef = (ctx, f) => ctx.cat.facilities[f.type];

/** A facility's area: its tiles above, or its rooms' cells / 9 below. */
export function areaOf(state, f) {
  if (f.at[0].startsWith('r:')) {
    // One building: how many times its room holds the squares it needs (at least once).
    const room = roomOf(state, f.at[0]);
    return Math.max(1, Math.floor((room ? areaOfRoom(room) : 0) / (f.per || 9)));
  }
  if (f.view === 'above') return f.at.length;
  const bs = belowState(state.below);
  let n = 0;
  for (const k of f.at) n += pieceArea(bs.pieces[Number(k.slice(2))] || { kind: 'corridor' });
  return Math.max(1, n);
}

export const isReady = (f) => f.status === 'ready';
export const facilitiesOf = (state, type) => Object.values(state.facilities).filter((f) => f.type === type);
export const readyCount = (state, type) => facilitiesOf(state, type).filter(isReady).length;

/** Which facility stands on a place key, if any. */
export function facilityAt(state, key) {
  return Object.values(state.facilities).find((f) => f.at.includes(key) || f.pending?.at === key) || null;
}

/** Staff allowed at a facility, by role. */
export function staffRoom(state, ctx, f) {
  const def = facDef(ctx, f);
  const a = areaOf(state, f);
  return { skilled: (def.staff?.skilled || 0) * a, untrained: (def.staff?.untrained || 0) * a };
}

export const staffAt = (state, fid) => Object.values(state.staff).filter((s) => s.at === fid);

/** Defenders the ready facilities can house. */
export function housing(state, ctx) {
  if (ctx.sys && !Object.values(ctx.cat.facilities).some((d) => d.houses)) return Infinity;
  let n = 0;
  for (const f of Object.values(state.facilities)) if (isReady(f)) n += (facDef(ctx, f).houses || 0) * areaOf(state, f);
  return n;
}

export const creatureOf = (ctx, kind) => ctx.cat.creatures[ctx.cat.defenders[kind]?.creature];
export const threatOf = (ctx, creature) => (creature ? creature.xp / (ctx.engine.threat_xp || 25) : 0);

/** The place where a facility stands (its first tile or room). */
export const seatOf = (f) => f.at[0];

// ---------------------------------------------------------------------------------------------
// The GlassBox world: places, units and their state

function unitPlan(state, ctx, standalone, host = null) {
  const g = buildGraph(state, { standalone, gate: gateOf(state) });
  const units = [];
  if (host) {
    // A world host's own places, joined to the bastion: `links` pair a host place with a bastion
    // place (or 'gate', or 'boundary' for every tile at the edge of the land).
    for (const k of host.places || []) { g.index.set(k, g.keys.length); g.keys.push(k); g.graph.push([]); }
    const join = (a, b) => {
      const i = g.index.get(a);
      const j = g.index.get(b);
      if (i === undefined || j === undefined || i === j || g.graph[i].includes(j)) return;
      g.graph[i].push(j);
      g.graph[j].push(i);
    };
    for (const [a, b] of host.links || []) {
      if (b === 'boundary') for (const x of g.boundary) join(a, x);
      else join(a, b === 'gate' ? g.gate : b);
    }
    for (const x of g.graph) x.sort((p, q) => p - q);
    for (const u of host.units || []) units.push(u);
  }
  if (standalone) {
    for (const [def, place] of [['World.wilds', 'w:wilds'], ['World.village', 'w:village'], ['World.market', 'w:market']]) {
      if (ctx.gb.unit(def) !== null) units.push({ key: `world:${place}`, def, place });
    }
  }
  for (const t of Object.values(g.above.tiles)) {
    const words = tileWords(t);
    for (const land of ctx.cat.lands) if (land.tiles.some((w) => words.includes(w))) units.push({ key: `land:${t.q},${t.r}:${land.id}`, def: land.unit, place: aKey(t.q, t.r) });
  }
  const facs = Object.values(state.facilities).sort((a, b) => Number(a.id.slice(1)) - Number(b.id.slice(1)));
  for (const f of facs) {
    if (!isReady(f)) continue;
    const def = facDef(ctx, f);
    const unit = f.order && def.orders[f.order] ? def.orders[f.order].unit : def.unit;
    const n = areaOf(state, f);
    for (let i = 0; i < n; i++) units.push({ key: `fac:${f.id}:${i}`, def: unit, place: seatOf(f) });
  }
  const staff = Object.values(state.staff).sort((a, b) => Number(a.id.slice(1)) - Number(b.id.slice(1)));
  for (const s of staff) {
    const f = s.at && state.facilities[s.at];
    units.push({ key: `staff:${s.id}`, def: s.role === 'skilled' ? 'Srd.hireling.skilled' : 'Srd.hireling.untrained', place: f ? seatOf(f) : g.gate });
  }
  const defs = Object.values(state.defenders).sort((a, b) => Number(a.id.slice(1)) - Number(b.id.slice(1)));
  for (const d of defs) {
    const f = d.at && state.facilities[d.at];
    units.push({ key: `def:${d.id}`, def: ctx.cat.defenders[d.kind]?.unit, place: f ? seatOf(f) : g.gate });
  }
  return { g, units: units.filter((u) => u.def && ctx.gb.unit(u.def) !== null) };
}

export const gateOf = (state) => {
  const keep = Object.values(state.facilities).find((f) => f.type === 'keep');
  if (keep) return seatOf(keep);
  if (state.site === 'building') {
    const e = links(state.plan).entrance ?? roomList(state.plan)[0]?.id;
    return e ? roomKey(e) : 'r:1';
  }
  return aKey(0, 0);
};

/**
 * Builds a working GlassBox state from the bastion's portable one. Returns { s, g, units }.
 * `host` (optional) lets a world host add its own places and units: see RULES-FORMAT.md.
 */
export function materialize(state, ctx, { standalone = true, host = null } = {}) {
  const { g, units } = unitPlan(state, ctx, standalone && !host, host);
  const rules = ctx.gb;
  const s = gbNewState(rules, g.keys.length, 1);
  s.tick = state.tick;
  rules.maps.forEach((m, mi) => {
    const vals = state.maps[m.id];
    if (!vals) return;
    g.keys.forEach((k, p) => { if (vals[k] !== undefined) s.maps[mi][p] = vals[k]; });
  });
  rules.resources.forEach((r, ri) => { if (r.scope === 'global') s.accounts[ACCOUNT][ri] = state.stores[r.id] || 0; });
  for (const u of units) {
    const i = addUnit(rules, s, rules.unit(u.def), g.index.get(u.place), ACCOUNT);
    const old = state.units[u.key];
    const unit = s.units[i];
    unit.key = u.key;
    if (old) {
      rules.resources.forEach((r, ri) => {
        if (old.stock?.[r.id]) unit.stock[ri] = old.stock[r.id];
        if (old.outbox?.[r.id]) unit.outbox[ri] = old.outbox[r.id];
      });
      unit.satisfaction = old.satisfaction ?? 1;
    }
  }
  return { s, g, units };
}

/** Writes a working GlassBox state back into the bastion's portable state. */
export function dematerialize(state, ctx, { s, g }) {
  const rules = ctx.gb;
  state.tick = s.tick;
  state.places = g.keys.slice();
  const maps = {};
  rules.maps.forEach((m, mi) => {
    const vals = {};
    g.keys.forEach((k, p) => { if (s.maps[mi][p] !== 0) vals[k] = s.maps[mi][p]; });
    maps[m.id] = vals;
  });
  state.maps = maps;
  rules.resources.forEach((r, ri) => { if (r.scope === 'global' && !r.id.includes('.Switch.')) state.stores[r.id] = s.accounts[ACCOUNT][ri]; });
  const units = {};
  for (const u of s.units) {
    const rec = { satisfaction: u.satisfaction };
    rules.resources.forEach((r, ri) => {
      if (u.stock[ri]) (rec.stock ||= {})[r.id] = u.stock[ri];
      if (u.outbox[ri]) (rec.outbox ||= {})[r.id] = u.outbox[ri];
    });
    units[u.key] = rec;
  }
  state.units = units;
}

/** Before each tick: switches, the season, and modifiers on the places of facilities. */
function prepareDay(state, ctx, w) {
  const { s, g } = w;
  const rules = ctx.gb;
  for (const t of ctx.cat.toggles) {
    const ri = rules.resource(`Bastion.Switch.${t.id}`);
    if (ri !== null) s.accounts[ACCOUNT][ri] = ctx.toggles[t.id] ? 1 : 0;
  }
  const mi = rules.map('World.Season');
  if (mi !== null) {
    const v = ctx.toggles.seasons === false ? 1 : SEASON_VALUE[seasonOf(state, ctx)];
    s.maps[mi].fill(v);
  }
  s.factor.fill(1);
  for (const m of state.modifiers) {
    for (const f of Object.values(state.facilities)) {
      if (m.facility && f.type !== m.facility) continue;
      for (const k of f.at) { const p = g.index.get(k); if (p !== undefined) s.factor[p] *= m.factor; }
    }
  }
}

// ---------------------------------------------------------------------------------------------
// Time

/**
 * Lets `days` days pass: a GlassBox tick each, and a bastion turn whenever one ends. Returns the
 * turns that ended (their log entries).
 */
export function advance(state, ctx, days, opts = {}) {
  const ended = [];
  let w = materialize(state, ctx, opts);
  for (let d = 0; d < days; d++) {
    prepareDay(state, ctx, w);
    step(ctx.gb, w.g.graph, w.s);
    ledgerDay(state, ctx, w.s);
    state.flags.drill = metric(ctx, w.s, 'Drill') > 0.5;
    state.flags.watch = metric(ctx, w.s, 'Watch') > 0.5;
    state.day++;
    let changed = progressBuilding(state, ctx);
    // An order of a bastion system that is done today changes the stores: GlassBox's copy of them
    // comes back first.
    const finishing = !!ctx.sys && Object.values(state.facilities).some((f) => f.task && isReady(f) && f.task.left <= 1);
    if (changed || finishing || state.day % turnDays(state, ctx) === 0) dematerialize(state, ctx, w);
    if (ctx.sys && progressTasks(state, ctx)) changed = true;
    if (state.day % turnDays(state, ctx) === 0) ended.push(endTurn(state, ctx));
    if (changed || finishing || ended.length && state.day % turnDays(state, ctx) === 0) w = materialize(state, ctx, opts);
  }
  dematerialize(state, ctx, w);
  return ended;
}

const metric = (ctx, s, id) => { const i = ctx.gb.metrics.indexOf(id); return i < 0 ? 0 : s.metrics[i]; };

/** Adds the day's flows into the turn's ledger, by the rule that made them. */
function ledgerDay(state, ctx, s) {
  const rules = ctx.gb;
  const nr = rules.resources.length;
  rules.unitRules.forEach((r, ri) => {
    const f = s.flows[ri];
    if (!f) return;
    for (let x = 0; x < nr; x++) {
      const v = f[ACCOUNT * nr + x];
      if (!v) continue;
      const res = rules.resources[x].id;
      const row = (state.ledger[r.name] ||= {});
      row[res] = (row[res] || 0) + v;
    }
  });
}

/** Building, enlarging and repairing go on by the day. Returns true if anything finished. */
function progressBuilding(state, ctx) {
  let changed = false;
  for (const f of Object.values(state.facilities)) {
    if (f.status === 'building' || f.status === 'repairing') {
      f.left = Math.max(0, f.left - 1);
      if (!f.left) {
        logLine(state, { t: f.status === 'building' ? 'built' : 'repaired', fid: f.id, type: f.type });
        f.status = 'ready';
        changed = true;
      }
    }
    if (f.pending) {
      f.pending.left = Math.max(0, f.pending.left - 1);
      if (!f.pending.left && f.pending.rid) {
        // One building: the room takes its new shape (and the facility its next size).
        const room = state.plan.rooms[f.pending.rid];
        if (room?.grow) { room.rects = room.grow; delete room.grow; }
        if (f.pending.size) f.size = f.pending.size;
        logLine(state, { t: 'enlarged', fid: f.id, type: f.type, ...(f.pending.size ? { size: f.size } : { area: areaOf(state, f) }) });
        f.pending = null;
        changed = true;
      } else if (!f.pending.left && f.pending.size) {
        f.size = f.pending.size;
        logLine(state, { t: 'enlarged', fid: f.id, type: f.type, size: f.size });
        f.pending = null;
        changed = true;
      } else if (!f.pending.left) {
        f.at.push(f.pending.at);
        logLine(state, { t: 'enlarged', fid: f.id, type: f.type, area: areaOf(state, f) });
        f.pending = null;
        changed = true;
      }
    }
  }
  if (state.site === 'building') {
    for (const room of roomList(state.plan)) {
      if (!room.left) continue;
      room.left = Math.max(0, room.left - 1);
      if (!room.left) { logLine(state, { t: 'raised', rid: room.id, kind: room.kind }); changed = true; }
    }
  }
  return changed;
}

// ---------------------------------------------------------------------------------------------
// The end of a turn

function endTurn(state, ctx) {
  const E = ctx.engine;
  const entry = { turn: state.turn, day: state.day, season: seasonOf(state, ctx), lines: [], stores: {}, ledger: state.ledger };
  const say = (...ls) => entry.lines.push(...ls);
  entry.actions = state.journal || [];
  state.journal = [];
  state.log.push(entry);
  state.current = entry;
  // Storage: goods beyond what the bastion can keep spoil.
  const cap = storageCap(state, ctx);
  for (const r of Object.values(ctx.cat.resources)) {
    if (!r.goods || r.unit === 'gp') continue;
    const v = state.stores[r.id] || 0;
    if (v > cap) { say({ t: 'spoiled', res: r.id, n: v - cap, cap }); state.stores[r.id] = cap; }
  }
  // Loyalty: unhappy hirelings may walk out, unless calm keeps them.
  if (ctx.toggles.loyalty) {
    for (const st of Object.values(state.staff).sort(byId)) {
      const u = state.units[`staff:${st.id}`];
      if (!u || u.satisfaction >= (E.leave_below ?? 0.5)) continue;
      const f = st.at && state.facilities[st.at];
      const calm = f ? mapAt(state, 'Bastion.Calm', seatOf(f)) : 0;
      if (calm >= (E.calm_keeps ?? 2)) continue;
      if (rand(state) < (E.leave_chance ?? 0.4)) {
        say({ t: 'left', role: st.role, fid: st.at, why: 'unhappy' });
        delete state.staff[st.id];
      }
    }
  }
  // Training: a Guard becomes a Scout for each full point.
  while ((state.stores['Bastion.Training'] || 0) >= 1) {
    const g = Object.values(state.defenders).sort(byId).find((d) => d.kind === 'guard');
    if (!g || !ctx.cat.defenders.scout) break;
    g.kind = 'scout';
    state.stores['Bastion.Training'] -= 1;
    say({ t: 'trained', from: 'guard', to: 'scout' });
  }
  // Intelligence brings rumours.
  const per = E.intel_per_rumour || 5;
  while ((state.stores['Bastion.Intel'] || 0) >= per) {
    state.stores['Bastion.Intel'] -= per;
    say(rumour(state, ctx));
  }
  // Questions left unanswered: the default answer.
  for (const p of state.pending.filter((x) => x.turn < state.turn)) say(...answer(state, ctx, p, null));
  // Omens foretell the next event.
  if ((state.stores['Bastion.Omens'] || 0) >= 1 && !state.foretold) {
    state.stores['Bastion.Omens'] -= 1;
    foretell(state, ctx, say);
  }
  // This turn's event. (A bastion system with no scripted events rolls its own tables instead.)
  if (ctx.toggles.events && !(ctx.sys && !ctx.script.events.length)) {
    let ev = null;
    if (state.foretold) {
      ev = ctx.script.events.find((e) => e.id === state.foretold.event) || null;
      state.foretold = null;
    } else if (rand(state) < (E.event_chance ?? 0.5)) ev = pickEvent(state, ctx);
    if (ev) runEvent(state, ctx, ev, say);
    else say({ t: 'quiet' });
  }
  // A crew's downtime ends with the turn (js/crew.js).
  if (ctx.crew) endDowntime(state, ctx, say);
  if (ctx.sys) {
    if (ctx.toggles.events) for (const tb of ctx.sys.tables) if (tableDue(state, ctx, tb) && (tb.chance >= 1 || rand(state) < tb.chance)) rollTable(state, ctx, tb, say);
    state.issued = {};
  }
  // Modifiers run out.
  state.modifiers = state.modifiers.filter((m) => {
    if (m.until > state.turn) return true;
    say({ t: 'modifierEnds', id: m.id });
    return false;
  });
  // What the turn made and spent.
  for (const [k, v] of Object.entries(state.stores)) {
    const d = v - (state.turnStart?.stores[k] || 0);
    if (Math.abs(d) > 1e-9) entry.stores[k] = d;
  }
  state.turnStart = { stores: { ...state.stores } };
  state.ledger = {};
  state.turn++;
  delete state.current;
  return entry;
}

const byId = (a, b) => Number(a.id.slice(1)) - Number(b.id.slice(1));

export function storageCap(state, ctx) {
  let a = 0;
  for (const f of facilitiesOf(state, 'storeroom')) if (isReady(f)) a += areaOf(state, f);
  return (ctx.engine.storage_base ?? 150) + a * (ctx.engine.storage_per_area ?? 100);
}

/**
 * What the land round a place gives a map each day: the sum of what every land unit within reach
 * emits there (amount / (1 + steps)). It is what a facility built there will find, before any day
 * has passed: the map holds about this much at the end of a day, and twice it while the day's rules
 * run (the map fades by half a day).
 */
export function landPreview(state, ctx, mapId, key) {
  const mi = ctx.gb.map(mapId);
  if (mi === null) return 0;
  const g = buildGraph(state, { standalone: false, gate: gateOf(state) });
  const p0 = g.index.get(key);
  if (p0 === undefined) return 0;
  const emit = new Map();
  for (const r of ctx.gb.unitRules) for (const mo of r.body.mapOut) if (mo.map === mi) for (const u of r.units) { if (!emit.has(u)) emit.set(u, []); emit.get(u).push(mo); }
  const dist = new Map(around(g.graph, p0, 3));
  let total = 0;
  for (const t of Object.values(g.above.tiles)) {
    const d = dist.get(g.index.get(aKey(t.q, t.r)));
    if (d === undefined) continue;
    const words = tileWords(t);
    for (const land of ctx.cat.lands) {
      if (!land.tiles.some((w) => words.includes(w))) continue;
      for (const mo of emit.get(ctx.gb.unit(land.unit)) || []) if (d <= mo.radius) total += mo.amount / (1 + d);
    }
  }
  return total;
}

/** A map's value at a place. */
export const mapAt = (state, map, key) => state.maps[map]?.[key] || 0;

/** A map read the way conditions read it: at the gate, the highest, or the mean in the bastion. */
export function mapRead(state, map, at = 'gate') {
  if (at === 'gate') return mapAt(state, map, gateOf(state));
  const keys = state.places.filter(inBastion);
  const vals = keys.map((k) => mapAt(state, map, k));
  if (!vals.length) return 0;
  return at === 'max' ? Math.max(...vals) : vals.reduce((a, b) => a + b, 0) / vals.length;
}

// ---------------------------------------------------------------------------------------------
// Events

function counts(state, ctx, q) {
  switch (q) {
    case 'day': return state.day;
    case 'turn': return state.turn;
    case 'facilities': return Object.values(state.facilities).filter(isReady).length;
    case 'damaged': return Object.values(state.facilities).filter((f) => f.status === 'damaged').length;
    case 'staff': return Object.keys(state.staff).length;
    case 'defenders': return Object.keys(state.defenders).length;
    case 'defense': return defenseOf(state, ctx, 'wilds').total;
    case 'characters': return state.characters.length;
  }
  return 0;
}

function holds(state, ctx, c, drawChance = true) {
  switch (c.t) {
    case 'chance': return drawChance ? rand(state) < c.p : true;
    case 'global': return cmpTest(c.cmp, state.stores[c.res] || 0, c.value);
    case 'map': return cmpTest(c.cmp, mapRead(state, c.map, c.at), c.value);
    case 'facility': return cmpTest(c.cmp, readyCount(state, c.id), c.value);
    case 'count': return cmpTest(c.cmp, counts(state, ctx, c.q), c.value);
    case 'season': return seasonOf(state, ctx) === c.season;
    case 'toggle': return !!ctx.toggles[c.id] === c.on;
    case 'preset': return state.settings.preset === c.id;
    case 'fired': return c.event in state.fired;
    case 'notFired': return !(c.event in state.fired);
  }
  return false;
}

const allHold = (state, ctx, b, chance) => b.conds.every((c) => holds(state, ctx, c, chance));

function weightOf(state, ctx, b) {
  if (!b.weights.length) return 1;
  let w = 0;
  for (const x of b.weights) {
    if ('map' in x) w += x.k * mapRead(state, x.map, 'gate');
    else if ('global' in x) w += x.k * (state.stores[x.global] || 0);
    else if ('count' in x) w += x.k * counts(state, ctx, x.count);
    else w += x.k;
  }
  return Math.max(0, w);
}

function eligible(state, ctx, e) {
  if (e.once && e.id in state.fired) return false;
  if (e.cooldown && e.id in state.fired && state.turn - state.fired[e.id] < e.cooldown) return false;
  return e.conds.every((c) => c.t === 'chance' || holds(state, ctx, c, false));
}

/** Draws this turn's event: a table by its weight, then an event of it by theirs. */
export function pickEvent(state, ctx, tableId = null) {
  const tables = ctx.cat.tables.filter((t) => (tableId ? t.id === tableId : true) && !(t.attacks && !ctx.toggles.attacks));
  const options = tables.map((t) => ctx.script.events.filter((e) => e.table === t.id && eligible(state, ctx, e)));
  const tw = tables.map((t, i) => (options[i].length ? (tableId ? 1 : t.weight) : 0));
  if (!tw.some((x) => x > 0)) return null;
  const ti = weighted(state, tw);
  const list = options[ti];
  const ew = list.map((e) => weightOf(state, ctx, e));
  if (!ew.some((x) => x > 0)) return null;
  return list[weighted(state, ew)];
}

function runEvent(state, ctx, ev, say) {
  // Its `chance` conditions are drawn now (the others held when it was picked).
  if (!ev.conds.filter((c) => c.t === 'chance').every((c) => holds(state, ctx, c))) { say({ t: 'quiet' }); return; }
  state.fired[ev.id] = state.turn;
  say({ t: 'event', id: ev.id, table: ev.table, label: ev.label, text: ev.text });
  for (const x of ev.effects) doEffect(state, ctx, x, say, { event: ev });
}

function foretell(state, ctx, say) {
  const ev = pickEvent(state, ctx);
  if (!ev) return;
  state.foretold = { event: ev.id, label: ev.label };
  say({ t: 'foretold', id: ev.id, label: ev.label });
}

function rumour(state, ctx) {
  const all = ctx.script.rumours.filter((r) => r.conds.every((c) => c.t === 'chance' || holds(state, ctx, c, false)));
  let list = all.filter((r) => !state.rumoursUsed.includes(r.id));
  if (!list.length) { state.rumoursUsed = []; list = all; }
  if (!list.length) return { t: 'note', text: { en: 'The talk is all of the weather.' } };
  const r = list[weighted(state, list.map((x) => weightOf(state, ctx, x)))];
  state.rumoursUsed.push(r.id);
  return { t: 'rumour', id: r.id, text: r.text };
}

/** Applies one effect. `say` adds a line to the turn's (or the command's) log. */
function doEffect(state, ctx, x, say, scope = {}) {
  const store = (r, v) => { state.stores[r] = Math.max(0, v); };
  switch (x.t) {
    case 'global': {
      const before = state.stores[x.res] || 0;
      const n = roll(state, x.amount);
      if (x.op === 'add') store(x.res, before + n);
      else if (x.op === 'mul') store(x.res, before * n);
      else store(x.res, n);
      const d = (state.stores[x.res] || 0) - before;
      if (Math.abs(d) > 1e-9) say({ t: 'delta', res: x.res, n: d });
      break;
    }
    case 'map': {
      const key = x.at === 'max' ? argmaxPlace(state, x.map) : gateOf(state);
      mapEffect(state, ctx, x, key);
      break;
    }
    case 'ask': {
      const options = ctx.script.decisions.filter((d) => d.for === x.kind && allHold(state, ctx, d, false));
      const p = { id: `p${state.nextId++}`, kind: x.kind, event: scope.event?.id || null, turn: state.turn, day: state.day, options: options.map((d) => d.id) };
      state.pending.push(p);
      say({ t: 'asked', pid: p.id, kind: x.kind, options: p.options });
      break;
    }
    case 'attack': {
      const a = ctx.script.attacks.find((y) => y.id === x.id);
      if (!a) break;
      if (!ctx.toggles.attacks) { say({ t: 'attacksOff', id: a.id, label: a.label }); break; }
      say(...attack(state, ctx, a));
      break;
    }
    case 'damage': {
      const pool = Object.values(state.facilities).filter((f) => isReady(f) && (f.type === x.target || !facDef(ctx, f).start) && (
        x.target === 'any' || (x.target === 'above' && f.view === 'above') || (x.target === 'below' && f.view === 'below')
        || (x.target === 'target' && f.view === (scope.from === 'deep' ? 'below' : 'above')) || f.type === x.target)).sort(byId);
      for (let i = 0; i < x.n && pool.length; i++) {
        const f = pool.splice(Math.floor(rand(state) * pool.length), 1)[0];
        f.status = 'damaged';
        say({ t: 'damaged', fid: f.id, type: f.type });
      }
      break;
    }
    case 'repair': {
      const pool = Object.values(state.facilities).filter((f) => f.status === 'damaged').sort(byId);
      for (let i = 0; i < x.n && pool.length; i++) {
        const f = pool.shift();
        f.status = 'ready';
        say({ t: 'repaired', fid: f.id, type: f.type });
      }
      break;
    }
    case 'staffLeave': {
      const n = Math.max(0, Math.round(roll(state, x.amount)));
      const pool = Object.values(state.staff).sort(byId);
      for (let i = 0; i < n && pool.length; i++) {
        const s = pool.splice(Math.floor(rand(state) * pool.length), 1)[0];
        delete state.staff[s.id];
        say({ t: 'left', role: s.role, fid: s.at, why: 'event' });
      }
      break;
    }
    case 'staffJoin': {
      const n = Math.max(0, Math.round(roll(state, x.amount)));
      for (let i = 0; i < n; i++) {
        const id = `s${state.nextId++}`;
        state.staff[id] = { id, role: x.role, at: null };
      }
      if (n) say({ t: 'joined', role: x.role, n });
      break;
    }
    case 'defendersLose': {
      const pool = Object.values(state.defenders).sort(byId);
      const n = x.half ? Math.floor(pool.length / 2) : Math.max(0, Math.round(roll(state, x.amount)));
      let lost = 0;
      for (let i = 0; i < n && pool.length; i++) {
        const d = pool.splice(Math.floor(rand(state) * pool.length), 1)[0];
        delete state.defenders[d.id];
        lost++;
      }
      if (lost) say({ t: 'defendersLost', n: lost });
      break;
    }
    case 'defendersJoin': {
      const n = Math.max(0, Math.round(roll(state, x.amount)));
      let joined = 0;
      for (let i = 0; i < n; i++) {
        if (Object.keys(state.defenders).length >= housing(state, ctx)) break;
        const id = `d${state.nextId++}`;
        state.defenders[id] = { id, kind: x.id, at: houseFor(state, ctx) };
        joined++;
      }
      say({ t: 'defendersJoined', kind: x.id, n: joined, turnedAway: n - joined });
      break;
    }
    case 'modifier':
      state.modifiers.push({ id: x.id, factor: x.factor, facility: x.facility, until: state.turn + x.turns });
      say({ t: 'modifier', id: x.id, factor: x.factor, facility: x.facility, turns: x.turns });
      break;
    case 'plunder': {
      const vault = readyCount(state, 'vault') > 0;
      const taken = {};
      for (const r of Object.values(ctx.cat.resources)) {
        if (r.scope !== 'global' || !(r.goods || r.equipment || r.id === 'Coin')) continue;
        const share = r.id === 'Coin' && vault ? x.share * 0.2 : x.share;
        const v = state.stores[r.id] || 0;
        const n = v * share;
        if (n > 1e-9) { taken[r.id] = n; state.stores[r.id] = v - n; }
      }
      say({ t: 'plundered', taken, vault });
      break;
    }
    case 'captives': {
      const n = Math.max(0, Math.round(roll(state, x.amount)));
      if (!n) break;
      if (readyCount(state, 'prison') > 0) { state.stores['Bastion.Captives'] = (state.stores['Bastion.Captives'] || 0) + n; say({ t: 'captives', n }); } else say({ t: 'captivesFreed', n });
      break;
    }
    case 'bookAttack': say(...bookAttack(state, ctx, x.dice)); break;
    case 'foretell': foretell(state, ctx, say); break;
    case 'rumour': say(rumour(state, ctx)); break;
    case 'note': say({ t: 'note', text: { en: x.text } }); break;
    case 'log': break;
  }
}

function argmaxPlace(state, map) {
  let best = gateOf(state);
  let v = -Infinity;
  for (const k of state.places.filter(inBastion)) { const x = mapAt(state, map, k); if (x > v) { v = x; best = k; } }
  return best;
}

/** `do map M add|set|mul n [radius r]` at a place: `add` spreads as n / (1 + steps). */
function mapEffect(state, ctx, x, key) {
  const g = buildGraph(state, { standalone: state.places.some((k) => k.startsWith('w:')), gate: gateOf(state) });
  const p0 = g.index.get(key);
  if (p0 === undefined) return;
  const vals = (state.maps[x.map] ||= {});
  const def = ctx.cat.maps[x.map] || {};
  for (const [p, d] of around(g.graph, p0, x.radius)) {
    const k = g.keys[p];
    const v = vals[k] || 0;
    let nv = x.op === 'add' ? v + x.value / (1 + d) : x.op === 'mul' ? v * x.value : x.value;
    nv = Math.min(def.max ?? Infinity, Math.max(def.min ?? 0, nv));
    if (nv) vals[k] = nv; else delete vals[k];
  }
}

/** Answers a pending question with a decision (null: the default). Returns log lines. */
function answer(state, ctx, p, decisionId) {
  const lines = [];
  const say = (...ls) => lines.push(...ls);
  const all = ctx.script.decisions.filter((d) => d.for === p.kind);
  let d = decisionId ? all.find((x) => x.id === decisionId) : all.find((x) => x.default);
  if (!d) d = all[0];
  state.pending = state.pending.filter((x) => x.id !== p.id);
  if (!d) return lines;
  say({ t: 'answered', pid: p.id, kind: p.kind, decision: d.id, label: d.label, auto: !decisionId });
  for (const x of d.effects) doEffect(state, ctx, x, say, { event: { id: p.event } });
  return lines;
}

// ---------------------------------------------------------------------------------------------
// Defence and attacks

/**
 * The defence the bastion would fight with against an attack `from` wilds, sea, road or deep,
 * with every part of the sum: { total, parts: [{ what, n }], factors: [...] }.
 */
export function defenseOf(state, ctx, from = 'wilds') {
  const E = ctx.engine;
  const parts = [];
  const deep = from === 'deep';
  // Defenders, by kind: half for one unpaid or unfed.
  const byKind = {};
  const count = {};
  for (const d of Object.values(state.defenders)) {
    const u = state.units[`def:${d.id}`];
    const k = (u?.satisfaction ?? 1) >= 0.5 ? 1 : 0.5;
    byKind[d.kind] = (byKind[d.kind] || 0) + threatOf(ctx, creatureOf(ctx, d.kind)) * k;
    count[d.kind] = (count[d.kind] || 0) + 1;
  }
  let men = 0;
  for (const [kind, n] of Object.entries(byKind)) { parts.push({ what: 'defenders', kind, count: count[kind], n }); men += n; }
  const factors = [];
  if (state.flags.drill) factors.push({ what: 'drilled', k: E.drilled ?? 1.25 });
  // The armoury arms up to 6 a area, with 15 gp of weapons and 45 of armour each.
  let arm = 0;
  for (const f of facilitiesOf(state, 'armoury')) if (isReady(f)) arm += 6 * areaOf(state, f);
  const kits = Math.min(arm, Math.floor((state.stores['Bastion.Stock.arms'] || 0) / 15), Math.floor((state.stores['Bastion.Stock.armour'] || 0) / 45));
  const nDef = Object.keys(state.defenders).length;
  if (kits > 0 && nDef > 0) factors.push({ what: 'armed', k: 1 + ((E.armed ?? 1.5) - 1) * Math.min(1, kits / nDef) });
  let k = 1;
  for (const f of factors) k *= f.k;
  let total = men * k;
  // Fortifications: above ground they face the wilds, the road and the sea; below, the deep.
  for (const f of Object.values(state.facilities)) {
    if (!isReady(f)) continue;
    const def = facDef(ctx, f);
    if (!def.defense) continue;
    if (deep !== (f.view === 'below') && f.type !== 'keep') continue;
    if (def.staffed && !staffAt(state, f.id).length) continue;
    const n = def.defense * areaOf(state, f) * (deep && f.type === 'keep' ? 0.5 : 1);
    parts.push({ what: 'facility', fid: f.id, type: f.type, n });
    total += n;
  }
  // Tenants take up arms.
  if (!deep && state.site !== 'building') {
    for (const land of ctx.cat.lands) {
      if (!land.defense) continue;
      const tiles = Object.values(aboveState(state.above).tiles).filter((t) => land.tiles.some((w) => tileWords(t).includes(w))).length;
      if (tiles) { parts.push({ what: 'land', land: land.id, tiles, n: tiles * land.defense }); total += tiles * land.defense; }
    }
  }
  if (state.flags.watch && !deep) { factors.push({ what: 'warned', k: E.warned ?? 1.25 }); total *= E.warned ?? 1.25; }
  return { total, men, parts, factors };
}

/** Fights an attack out. Returns log lines: the full sum, the dice, the outcome and its effects. */
export function attack(state, ctx, a) {
  const E = ctx.engine;
  const lines = [];
  const foes = [];
  let A = 0;
  for (const f of a.foes) {
    const n = Math.max(0, Math.round(roll(state, f.count) * (E.attack_scale ?? 1)));
    if (!n) continue;
    const c = ctx.cat.creatures[f.creature];
    const t = threatOf(ctx, c);
    foes.push({ creature: f.creature, n, threat: t });
    A += n * t;
  }
  if (A <= 0) return [{ t: 'attackFizzled', id: a.id, label: a.label }];
  const def = defenseOf(state, ctx, a.from);
  let D = def.total;
  // Allies answer: each favour called in adds 8, while the bastion would lose.
  const allies = [];
  while (D < A && (state.stores['Bastion.Favour'] || 0) >= 1 && allies.length < 3) {
    state.stores['Bastion.Favour'] -= 1;
    allies.push(8);
    D += 8;
  }
  const fortune = E.fortune || [1];
  const face = die(state, fortune.length);
  const luck = fortune[face - 1];
  D *= luck;
  const ratio = D / A;
  const outcome = ctx.script.outcomes.find((o) => o.ratio.every((r) => cmpTest(r.cmp, ratio, r.value))) || ctx.script.outcomes[ctx.script.outcomes.length - 1];
  lines.push({ t: 'attack', id: a.id, label: a.label, text: a.text, from: a.from, foes, A, defense: def, allies, die: face, luck, D, ratio, outcome: outcome?.id, outcomeLabel: outcome?.label, outcomeText: outcome?.text });
  if (outcome) for (const x of outcome.effects) doEffect(state, ctx, x, (...ls) => lines.push(...ls), { from: a.from });
  state.flags.lastAttack = { turn: state.turn, id: a.id, outcome: outcome?.id };
  return lines;
}

// ---------------------------------------------------------------------------------------------
// Commands

// Lines of what commands and days did between turns: the next turn's entry carries them as its
// `actions`; lines made while a turn ends go into that turn's own entry.
function logLine(state, line) {
  if (state.current) state.current.lines.push(line);
  else (state.journal ||= []).push({ ...line, day: state.day });
}

function pay(state, ctx, cost, mult = 1) {
  if (!ctx.toggles.costs || !cost) return;
  const need = {};
  for (const [k, v] of Object.entries(cost)) if (k !== 'days' && v) need[k] = v * mult;
  for (const [k, v] of Object.entries(need)) {
    if ((state.stores[k] || 0) + 1e-9 < v) fail('cost', `Not enough ${k}: ${round1(v)} needed, ${round1(state.stores[k] || 0)} in store`, { res: k, need: v, have: state.stores[k] || 0 });
  }
  for (const [k, v] of Object.entries(need)) state.stores[k] -= v;
}
const round1 = (x) => Math.round(x * 10) / 10;

function canTouch(state, f, by) {
  if (by === DM || !state.characters.length) return;
  if (f.owner && f.owner !== by) fail('owner', 'This facility belongs to another character');
}

/** The cost of laying a tile above. */
export function tileCost(ctx, kind) {
  if (!ctx.toggles.costs) return 0;
  return kind.feature === 'village' || kind.mix ? ctx.engine.village_cost ?? 25 : ctx.engine.tile_cost ?? 10;
}
/** The cost of digging a piece below. */
export function digCost(ctx, kind) {
  if (!ctx.toggles.costs) return 0;
  const p = PIECES[kind];
  const cells = p.cells ? p.cells.length : p.w * p.h;
  return cells * (ctx.engine.dig_cost_per_cell ?? 2);
}

/** Can facility `type` be built at place `key` (above: a tile key, below: a piece key)? */
export function canBuild(state, ctx, type, key, owner = null) {
  const def = ctx.cat.facilities[type];
  if (!def) return { ok: false, why: 'unknown' };
  if (facilityAt(state, key)) return { ok: false, why: 'taken' };
  let fit = null;
  if (key.startsWith('r:')) {
    // One building: a room of the kind it asks for, big enough (or the DM lets it pass with a warning).
    const room = roomOf(state, key);
    if (!room) return { ok: false, why: 'nothing' };
    if (room.left || room.grow) return { ok: false, why: 'busy' };
    const rooms = roomsFor(def, ctx.sys);
    if (!roomTakes(rooms, room)) return { ok: false, why: 'room', rooms };
    fit = roomFit(state, ctx, def, room);
    if (!fit.ok) return { ok: false, why: 'fit', need: fit.need, have: fit.have };
  } else {
  const above = key.startsWith('a:');
  if ((above && def.where === 'below') || (!above && def.where === 'above')) return { ok: false, why: 'where' };
  if (above) {
    const [q, r] = key.slice(2).split(',').map(Number);
    const t = aboveState(state.above).tiles[Dorf.key(q, r)];
    if (!t) return { ok: false, why: 'nothing' };
    if (!def.seat.includes('any') && !tileWords(t).some((w) => def.seat.includes(w))) return { ok: false, why: 'seat' };
  } else {
    const p = belowState(state.below).pieces[Number(key.slice(2))];
    if (!p || (!def.seat.includes(p.kind) && !(def.seat.includes('any') && (PIECES[p.kind]?.room || p.kind === 'stairs')))) return { ok: false, why: 'seat' };
  }
  }
  if (def.unique && facilitiesOf(state, type).length) return { ok: false, why: 'unique' };
  for (const r of def.requires || []) if (!readyCount(state, r)) return { ok: false, why: 'requires', requires: r };
  // A crew's lair room that houses a claim needs the claim.
  const cw = ctx.crew ? crewBuildCheck(state, ctx, def) : null;
  if (cw) return cw;
  const g = gate(state, ctx, type, owner);
  if (!g.ok) return g;
  return fit ? { ok: true, fit } : { ok: true };
}

/** Places a facility could grow into: tiles next to its tiles, or rooms joined to its rooms. */
export function enlargeSpots(state, ctx, f) {
  const def = facDef(ctx, f);
  const out = [];
  if (f.at[0].startsWith('r:')) return out; // one building: a room grows on the plan instead
  if (f.view === 'above') {
    const ds = aboveState(state.above);
    for (const k of f.at) {
      const [q, r] = k.slice(2).split(',').map(Number);
      for (const n of Dorf.neighbours(q, r)) {
        const t = ds.tiles[Dorf.key(n.q, n.r)];
        const nk = aKey(n.q, n.r);
        if (!t || out.includes(nk) || facilityAt(state, nk)) continue;
        if (tileWords(t).some((w) => def.seat.includes(w) || ['grass', 'meadow', 'field', 'village', 'road', 'hills'].includes(w))) out.push(nk);
      }
    }
  } else {
    const bs = belowState(state.below);
    for (const k of f.at) {
      for (const id of Delve.linksOf(bs, bs.pieces[Number(k.slice(2))])) {
        const nk = bKey(id);
        const p = bs.pieces[id];
        if (out.includes(nk) || facilityAt(state, nk) || !def.seat.includes(p.kind)) continue;
        out.push(nk);
      }
    }
  }
  return out;
}

/** Defender kinds that can be hired now, and why not the others. */
export function recruitable(state, ctx, kind) {
  const d = ctx.cat.defenders[kind];
  if (!d) return { ok: false, why: 'unknown' };
  if (d.requires?.length && !d.requires.some((r) => readyCount(state, r))) return { ok: false, why: 'requires', requires: d.requires };
  if (d.unique && Object.values(state.defenders).some((x) => x.kind === kind)) return { ok: false, why: 'unique' };
  if (Object.keys(state.defenders).length >= housing(state, ctx)) return { ok: false, why: 'housing' };
  if (d.recruit !== false && (state.stores['Bastion.Recruits'] || 0) < 1) return { ok: false, why: 'recruits' };
  if (ctx.toggles.costs !== false && (state.stores.Coin || 0) < d.hire) return { ok: false, why: 'coin' };
  return { ok: true };
}

function houseFor(state, ctx) {
  const used = {};
  for (const d of Object.values(state.defenders)) used[d.at] = (used[d.at] || 0) + 1;
  const fs = Object.values(state.facilities).filter((f) => isReady(f) && facDef(ctx, f).houses).sort(byId);
  for (const f of fs) if ((used[f.id] || 0) < facDef(ctx, f).houses * areaOf(state, f)) return f.id;
  return fs[0]?.id || null;
}

/**
 * Applies a command to the state. Returns { lines } (what it did, for the log), or throws a
 * CommandError (nothing changed). `cmd.by` is 'dm' or a character's id.
 */
export function apply(state, ctx, cmd) {
  const by = cmd.by || DM;
  if (by !== DM && !state.characters.some((c) => c.id === by)) fail('who', `Unknown character ${by}`);
  if (DM_ONLY.has(cmd.op) && by !== DM) fail('dm', 'Only the Dungeon Master can do that');
  const snapshot = JSON.stringify(state);
  try {
    const lines = run(state, ctx, cmd, by);
    state.history.push({ ...cmd, by });
    return { lines };
  } catch (e) {
    // Leave the state exactly as it was.
    const back = JSON.parse(snapshot);
    for (const k of Object.keys(state)) delete state[k];
    Object.assign(state, back);
    throw e;
  }
}

function run(state, ctx, cmd, by) {
  const lines = [];
  const say = (...ls) => { for (const l of ls) { lines.push(l); logLine(state, l); } };
  const fac = (id) => state.facilities[id] || fail('nofacility', 'No such facility');
  switch (cmd.op) {
    case 'lay': {
      const fits = Dorf.isTileKind(cmd.kind);
      if (!fits) fail('kind', 'Unknown tile');
      const s = structuredClone(aboveState(state.above));
      Dorf.choose(s, cmd.kind);
      if (!Dorf.canPlace(s, s.queue[0], cmd.q, cmd.r, cmd.rot)) fail('fit', 'The tile does not fit there');
      const cost = tileCost(ctx, cmd.kind);
      pay(state, ctx, { Coin: cost });
      state.above.moves.push({ kind: { base: cmd.kind.base, ...(cmd.kind.feature ? { feature: cmd.kind.feature } : {}), ...(cmd.kind.mix ? { mix: cmd.kind.mix, split: cmd.kind.split } : {}) }, q: cmd.q, r: cmd.r, rot: cmd.rot });
      aboveState(state.above);
      say({ t: 'laid', q: cmd.q, r: cmd.r, kind: cmd.kind, cost, by });
      break;
    }
    case 'dig': {
      if (!PIECES[cmd.kind] || cmd.kind === 'stairs' || cmd.kind === 'ruin') fail('kind', 'Unknown piece');
      const s = structuredClone(belowState(state.below));
      const piece = Delve.choose(s, cmd.kind, cmd.style);
      if (!piece) fail('kind', 'Unknown piece');
      if (!Delve.check(s, piece.kind, cmd.rot, cmd.x, cmd.y, Delve.freePorts(s).length)) fail('fit', 'The piece does not fit there');
      const cost = digCost(ctx, cmd.kind);
      pay(state, ctx, { Coin: cost });
      state.below.moves.push({ kind: cmd.kind, style: piece.style, x: cmd.x, y: cmd.y, rot: cmd.rot });
      belowState(state.below);
      say({ t: 'dug', kind: cmd.kind, cost, by });
      break;
    }
    case 'build': {
      const def = ctx.cat.facilities[cmd.type] || fail('kind', 'Unknown facility');
      // A crew's lair rooms are the crew's: anyone in it builds them, for no one in particular.
      const owner = ctx.crew ? null : cmd.owner !== undefined ? cmd.owner : by === DM ? null : by;
      if (!ctx.crew && by !== DM && owner !== by) fail('owner', 'Players build for themselves');
      if (ctx.sys && owner && !state.characters.some((c) => c.id === owner)) fail('who', 'No such character');
      const ok = canBuild(state, ctx, cmd.type, cmd.at, owner);
      if (!ok.ok) fail(ok.why, ok.why === 'level' ? `A ${def.name} needs level ${ok.need} (this character is level ${ok.level})` : ok.why === 'count' ? `At level ${ok.level} a character may have ${ok.may} of these (they have ${ok.have})` : `Cannot build a ${def.name} there (${ok.why}${ok.requires ? `: needs ${ok.requires}` : ''})`, ok);
      const room = cmd.at.startsWith('r:') ? roomOf(state, cmd.at) : null;
      // A room only drawn on the plan is raised with its facility: its squares are paid too.
      const shell = room && !room.built ? areaOfRoom(room) : 0;
      pay(state, ctx, shell ? { ...def.build, Coin: (def.build.Coin || 0) + roomCost(ctx, room.kind, shell) } : def.build);
      const id = `f${state.nextId++}`;
      const days = Math.max(ctx.toggles.buildtime ? def.build.days || 0 : 0, shell ? roomDays(ctx, room.kind, shell) : 0);
      const view = room ? (room.s < 0 ? 'below' : 'above') : cmd.at.startsWith('a:') ? 'above' : 'below';
      state.facilities[id] = { id, type: cmd.type, owner, view, at: [cmd.at], status: days ? 'building' : 'ready', left: days, order: null, pending: null };
      if (room) { room.built = true; Object.assign(state.facilities[id], { per: squaresNeeded(ctx, def) || 9, total: days }); }
      if (ctx.sys) Object.assign(state.facilities[id], { size: def.size || null, task: null });
      say({ t: 'build', fid: id, type: cmd.type, days, by, ...(ok.fit?.short ? { fit: { need: ok.fit.need, have: ok.fit.have } } : {}) });
      break;
    }
    case 'enlarge': {
      const f = fac(cmd.fid);
      canTouch(state, f, by);
      if (f.status !== 'ready' || f.pending) fail('busy', 'Finish building it first');
      if (f.at[0].startsWith('r:')) { say(...enlargeRoom(state, ctx, f, cmd, by)); break; }
      if (ctx.sys?.sizes.length && !cmd.at) {
        // A bastion system's facility grows into the next size.
        const def = facDef(ctx, f);
        if (ctx.sys.categories[def.category]?.enlarge === false) fail('fixed', 'Facilities of this kind are not enlarged');
        const next = nextSize(ctx, f) || fail('max', 'It is as large as it gets');
        pay(state, ctx, next.enlarge);
        const days = ctx.toggles.buildtime ? next.enlarge.days || 0 : 0;
        if (days) f.pending = { size: next.id, left: days }; else f.size = next.id;
        say({ t: 'enlarge', fid: f.id, type: f.type, days, size: next.id, by });
        break;
      }
      if (!enlargeSpots(state, ctx, f).includes(cmd.at)) fail('fit', 'It cannot grow there');
      const def = facDef(ctx, f);
      pay(state, ctx, def.enlarge || def.build);
      const days = ctx.toggles.buildtime ? (def.enlarge || def.build).days || 0 : 0;
      if (days) f.pending = { at: cmd.at, left: days }; else f.at.push(cmd.at);
      say({ t: 'enlarge', fid: f.id, type: f.type, days, by });
      break;
    }
    case 'plan': {
      // Drawing is planning: the plan's own changes are not the turn's news (an import and a new
      // style are).
      for (const l of planCommand(state, ctx, cmd, by)) { if (l.t === 'imported' || l.t === 'styled') say(l); else lines.push(l); }
      break;
    }
    case 'raise': {
      // A room of the plan built with no facility in it (a passage, a stair hall, a yard's wall).
      if (state.site !== 'building') fail('site', 'This bastion is not one building');
      const room = state.plan.rooms[cmd.rid] || fail('noroom', 'No such room');
      if (room.built) fail('built', 'It is built already');
      const n = areaOfRoom(room);
      pay(state, ctx, { Coin: roomCost(ctx, room.kind, n) });
      const days = roomDays(ctx, room.kind, n);
      room.built = true;
      room.left = days;
      if (days) room.total = days;
      say({ t: 'raise', rid: room.id, kind: room.kind, n, days, by });
      break;
    }
    case 'demolish': {
      const f = fac(cmd.fid);
      canTouch(state, f, by);
      if (facDef(ctx, f).start) fail('keep', 'The keep stays');
      for (const s of staffAt(state, f.id)) s.at = null;
      delete state.facilities[f.id];
      for (const d of Object.values(state.defenders)) if (d.at === f.id) d.at = houseFor(state, ctx);
      for (const k of Object.keys(state.units)) if (k.startsWith(`fac:${f.id}:`)) delete state.units[k];
      say({ t: 'demolished', type: f.type, by });
      break;
    }
    case 'order': {
      const f = fac(cmd.fid);
      canTouch(state, f, by);
      const def = facDef(ctx, f);
      if (cmd.order && !def.orders[cmd.order]) fail('order', 'Unknown order');
      f.order = cmd.order || null;
      if (ctx.sys) {
        // An order of a bastion system: the chosen outcome's cost now, its result when the work is done.
        f.task = null;
        if (f.order) {
          const o = def.orders[f.order];
          const out = o.outcomes?.length ? o.outcomes.find((x) => x.id === cmd.option) || (cmd.option ? fail('option', 'Not one of its outcomes') : o.outcomes[0]) : null;
          startTask(state, ctx, f, o, out, true);
          (state.issued ||= {})[f.id] = o.kind || null;
          say({ t: 'order', fid: f.id, type: f.type, order: f.order, option: out?.id || null, days: f.task.left, by });
          if (!f.task.left && isReady(f)) finishTask(state, ctx, f, say);
          break;
        }
      }
      say({ t: 'order', fid: f.id, type: f.type, order: f.order, by });
      break;
    }
    case 'hire': {
      const f = fac(cmd.fid);
      canTouch(state, f, by);
      if (!['skilled', 'untrained'].includes(cmd.role)) fail('role', 'Skilled or untrained?');
      const room = staffRoom(state, ctx, f)[cmd.role];
      if (staffAt(state, f.id).filter((s) => s.role === cmd.role).length >= room) fail('full', 'No room for more of them here');
      if ((state.stores['Bastion.Recruits'] || 0) < 1) fail('recruits', 'Nobody to hire: you need a recruit');
      state.stores['Bastion.Recruits'] -= 1;
      const id = `s${state.nextId++}`;
      state.staff[id] = { id, role: cmd.role, at: f.id };
      say({ t: 'hired', role: cmd.role, fid: f.id, type: f.type, by });
      break;
    }
    case 'assign': {
      const s = state.staff[cmd.sid] || fail('nostaff', 'No such hireling');
      if (cmd.fid) {
        const f = fac(cmd.fid);
        canTouch(state, f, by);
        const room = staffRoom(state, ctx, f)[s.role];
        if (staffAt(state, f.id).filter((x) => x.role === s.role).length >= room) fail('full', 'No room for more of them here');
      }
      s.at = cmd.fid || null;
      delete state.units[`staff:${s.id}`];
      say({ t: 'assigned', role: s.role, fid: s.at, by });
      break;
    }
    case 'dismiss': {
      const s = state.staff[cmd.sid] || fail('nostaff', 'No such hireling');
      if (s.at) canTouch(state, fac(s.at), by);
      delete state.staff[s.id];
      delete state.units[`staff:${s.id}`];
      say({ t: 'dismissed', role: s.role, by });
      break;
    }
    case 'recruit': {
      const ok = recruitable(state, ctx, cmd.kind);
      if (!ok.ok) fail(ok.why, `Cannot hire that defender (${ok.why})`, ok);
      const d = ctx.cat.defenders[cmd.kind];
      if (d.recruit !== false) state.stores['Bastion.Recruits'] -= 1;
      pay(state, ctx, { Coin: d.hire });
      const id = `d${state.nextId++}`;
      state.defenders[id] = { id, kind: cmd.kind, at: houseFor(state, ctx) };
      say({ t: 'recruited', kind: cmd.kind, by });
      break;
    }
    case 'release': {
      const d = state.defenders[cmd.did] || fail('nodefender', 'No such defender');
      delete state.defenders[d.id];
      delete state.units[`def:${d.id}`];
      say({ t: 'released', kind: d.kind, by });
      break;
    }
    case 'repair': {
      const f = fac(cmd.fid);
      if (f.status !== 'damaged') fail('notdamaged', 'It is not damaged');
      const def = facDef(ctx, f);
      // A crew's lair room is mended with coin (its upgrade boxes are not spent again).
      if (ctx.crew) pay(state, ctx, { Coin: ctx.crew.n.repair_coin });
      else pay(state, ctx, def.build, ctx.engine.repair_share ?? 0.25);
      const days = ctx.toggles.buildtime ? Math.ceil((def.build.days || 0) / 2) : 0;
      f.status = days ? 'repairing' : 'ready';
      f.left = days;
      say({ t: 'repair', fid: f.id, type: f.type, days, by });
      break;
    }
    case 'take': {
      const item = ctx.cat.items[cmd.item] || fail('item', 'Unknown item');
      const n = Math.max(1, Math.round(cmd.qty || 1));
      const stock = Object.values(ctx.cat.resources).find((r) => r.stock?.includes(item.kind));
      if (!stock) fail('stock', 'The bastion does not make that');
      const per = stock.unit === 'gp' ? item.price : 1;
      if ((state.stores[stock.id] || 0) + 1e-9 < per * n) fail('stock', `Not enough in stock: ${round1(per * n)} needed`);
      state.stores[stock.id] -= per * n;
      const to = cmd.to || by;
      say({ t: 'took', item: item.id, qty: n, to, value: item.price * n, by });
      break;
    }
    case 'deposit': {
      const n = Number(cmd.amount);
      if (!(n > 0)) fail('amount', 'How much?');
      state.stores.Coin = (state.stores.Coin || 0) + n;
      say({ t: 'deposit', n, by });
      break;
    }
    case 'research': {
      const costs = { foretell: 10, rumour: 3 };
      const c = costs[cmd.what] || fail('what', 'Unknown study');
      if ((state.stores['Bastion.Lore'] || 0) < c) fail('lore', `You need ${c} lore`);
      state.stores['Bastion.Lore'] -= c;
      if (cmd.what === 'foretell') { if (state.foretold) fail('already', 'The next event is already foretold'); foretell(state, ctx, say); } else say(rumour(state, ctx));
      break;
    }
    case 'answer': {
      const p = state.pending.find((x) => x.id === cmd.pid) || fail('nopending', 'That question has been answered');
      if (cmd.decision && !p.options.includes(cmd.decision) && !ctx.script.decisions.find((d) => d.id === cmd.decision && d.for === p.kind && d.default)) fail('decision', 'Not one of the choices');
      for (const l of answer(state, ctx, p, cmd.decision || null)) say(l);
      break;
    }
    case 'advance': {
      const days = Math.round(Number(cmd.days));
      if (!(days >= 1 && days <= 3650)) fail('days', 'Between 1 and 3650 days');
      say({ t: 'advanced', days, from: state.day });
      const ended = advance(state, ctx, days);
      lines.push({ t: 'turns', n: ended.length });
      break;
    }
    case 'settings': {
      if (cmd.preset !== undefined) {
        if (!ctx.cat.presets.some((p) => p.id === cmd.preset)) fail('preset', 'Unknown preset');
        state.settings.preset = cmd.preset;
        state.settings.toggles = {};
      }
      if (cmd.toggles) for (const [k, v] of Object.entries(cmd.toggles)) {
        if (!ctx.cat.toggles.some((t) => t.id === k)) fail('toggle', `Unknown switch ${k}`);
        state.settings.toggles[k] = !!v;
      }
      if (cmd.params) for (const [k, v] of Object.entries(cmd.params)) {
        if (!(k in ctx.params)) fail('param', `Unknown parameter ${k}`);
        if (v === null) delete state.settings.params[k]; else state.settings.params[k] = v;
      }
      if (cmd.fit !== undefined) {
        if (cmd.fit !== null && !['refuse', 'warn', 'off'].includes(cmd.fit)) fail('fit', 'refuse, warn or off');
        if (cmd.fit === null) delete state.settings.fit; else state.settings.fit = cmd.fit;
      }
      if (cmd.turnDays !== undefined) {
        const n = Math.round(Number(cmd.turnDays));
        if (!(n >= 1 && n <= 90)) fail('days', 'A turn is 1 to 90 days');
        state.settings.turnDays = n;
      }
      say({ t: 'settings', by });
      break;
    }
    case 'adjust': {
      if (!(cmd.res in state.stores) && !ctx.cat.resources[cmd.res]) fail('res', 'Unknown resource');
      state.stores[cmd.res] = Math.max(0, (state.stores[cmd.res] || 0) + Number(cmd.delta));
      say({ t: 'adjusted', res: cmd.res, n: Number(cmd.delta), note: cmd.note || '' });
      break;
    }
    case 'character': {
      if (cmd.add) {
        const id = cmd.add.id || `c${state.nextId++}`;
        if (state.characters.some((c) => c.id === id)) fail('exists', 'Already in the party');
        state.characters.push({ id, name: String(cmd.add.name || 'Character').slice(0, 40), player: String(cmd.add.player || '').slice(0, 40) });
        say({ t: 'joinedParty', id, name: cmd.add.name });
      }
      if (cmd.remove) {
        state.characters = state.characters.filter((c) => c.id !== cmd.remove);
        for (const f of Object.values(state.facilities)) if (f.owner === cmd.remove) f.owner = null;
        say({ t: 'leftParty', id: cmd.remove });
      }
      if (cmd.rename) {
        const c = state.characters.find((x) => x.id === cmd.rename.id) || fail('who', 'No such character');
        c.name = String(cmd.rename.name).slice(0, 40);
      }
      if (cmd.level) {
        const c = state.characters.find((x) => x.id === cmd.level.id) || fail('who', 'No such character');
        const n = Math.round(Number(cmd.level.level));
        if (!(n >= 0 && n <= 30)) fail('level', 'A level is 0 to 30');
        c.level = n;
        say({ t: 'levelled', id: c.id, level: n });
      }
      break;
    }
    case 'give': {
      const f = fac(cmd.fid);
      if (cmd.owner && !state.characters.some((c) => c.id === cmd.owner)) fail('who', 'No such character');
      f.owner = cmd.owner || null;
      say({ t: 'given', fid: f.id, type: f.type, owner: f.owner });
      break;
    }
    case 'event': {
      const ev = cmd.id ? ctx.script.events.find((e) => e.id === cmd.id) : pickEvent(state, ctx, cmd.table || null);
      if (!ev) fail('noevent', 'No event fits now');
      const entry = { turn: state.turn, day: state.day, season: seasonOf(state, ctx), lines: [], stores: {}, ledger: {}, staged: true };
      state.log.push(entry);
      state.current = entry;
      runEvent(state, ctx, ev, (...ls) => { entry.lines.push(...ls); lines.push(...ls); });
      delete state.current;
      break;
    }
    case 'roll': {
      const tb = ctx.sys?.tables.find((x) => x.id === cmd.table) || fail('notable', 'Unknown table');
      const entry = { turn: state.turn, day: state.day, season: seasonOf(state, ctx), lines: [], stores: {}, ledger: {}, staged: true };
      state.log.push(entry);
      state.current = entry;
      rollTable(state, ctx, tb, (...ls) => { entry.lines.push(...ls); lines.push(...ls); });
      delete state.current;
      break;
    }
    case 'raid': {
      if (cmd.book) {
        if (!ctx.sys?.attack || ctx.sys.attack.method === 'none') fail('noattack', 'These rules have no attack rule');
        const entry = { turn: state.turn, day: state.day, season: seasonOf(state, ctx), lines: [], stores: {}, ledger: {}, staged: true };
        state.log.push(entry);
        state.current = entry;
        for (const l of bookAttack(state, ctx, cmd.dice ? parseAmount(String(cmd.dice)) : null, cmd.faction || null)) { entry.lines.push(l); lines.push(l); }
        delete state.current;
        break;
      }
      const a = ctx.script.attacks.find((x) => x.id === cmd.id) || fail('noattack', 'Unknown attack');
      const entry = { turn: state.turn, day: state.day, season: seasonOf(state, ctx), lines: [], stores: {}, ledger: {}, staged: true };
      state.log.push(entry);
      for (const l of attack(state, ctx, a)) { entry.lines.push(l); lines.push(l); }
      break;
    }
    case 'rename': state.name = String(cmd.name || '').slice(0, 60) || state.name; say({ t: 'renamed', name: state.name }); break;
    case 'location':
      state.location = { world: String(cmd.world ?? state.location.world).slice(0, 80), place: String(cmd.place ?? state.location.place).slice(0, 80), lon: cmd.lon ?? state.location.lon, lat: cmd.lat ?? state.location.lat };
      say({ t: 'located', ...state.location });
      break;
    default:
      if (ctx.crew && CREW_OPS.has(cmd.op)) { crewCommand(state, ctx, cmd, by, say); break; }
      fail('op', `Unknown command ${cmd.op}`);
  }
  // A crew's numbers stay inside their rules (heat into wanted, coin beyond the vault...).
  if (ctx.crew) crewSettle(state, ctx, say);
  return lines;
}

// ---------------------------------------------------------------------------------------------
// The blueprint's commands (one building)

const sameCells = (a, b) => a.length === b.length && a.every(([x, y], i) => x === b[i][0] && y === b[i][1]);
const facilityIn = (state, rid) => Object.values(state.facilities).find((f) => f.at[0] === roomKey(rid)) || null;
const shapeFail = (p) => fail(p.code === 'overlap' ? 'overlap' : 'shape', {
  kind: 'Not a kind of room', storey: 'No such storey', yardUp: 'A yard is open ground: it stays on the ground floor', rects: 'Not a shape', grid: 'It goes off the plan',
  small: `Too small: at least ${p.min} squares`, apart: 'Its parts must touch', overlap: 'It overlaps another room', float: 'Nothing below to stand on: upper rooms stand on walled rooms',
  carries: 'A room above rests on it',
}[p.code] || 'It cannot be drawn there', p);

/**
 * `plan` changes the blueprint: `do` is room (a new room: s, kind, rects, name), shape (id,
 * rects: move, resize, add or take away a part), remove (id), open (s, x, y, d, t: a door,
 * arch, window or gate on a wall, or t null to take it away), stairs (s, x, y, on), style
 * (style, id: the whole building or one room's wing), name (id, name), or import (plan: a whole
 * blueprint, e.g. from Dwellings, before anything but the keep is built). Drawing is planning:
 * it costs nothing, except reshaping a room already built (its new squares).
 */
function planCommand(state, ctx, cmd, by) {
  if (state.site !== 'building') fail('site', 'This bastion is not one building');
  const plan = structuredClone(state.plan);
  const lines = [];
  const int = (v) => (Number.isInteger(v) ? v : fail('args', 'Whole numbers, please'));
  switch (cmd.do) {
    case 'room': {
      const kind = cmd.kind || 'room';
      const s = int(cmd.s ?? 0);
      const p = shapeProblem(plan, { s, kind, rects: cmd.rects });
      if (p) shapeFail(p);
      const id = plan.next++;
      plan.rooms[id] = { id, s, kind, rects: cmd.rects.map((r) => r.slice()), name: String(cmd.name || '').slice(0, 40), built: false, left: 0 };
      lines.push({ t: 'planned', rid: id, kind, s, n: areaOfRoom(plan.rooms[id]), by });
      break;
    }
    case 'shape': {
      const room = plan.rooms[cmd.id] || fail('noroom', 'No such room');
      if (room.left || room.grow) fail('busy', 'It is being built');
      const f = facilityIn(state, room.id);
      const before = cellsOf(room);
      const after = rectCells(cmd.rects || []);
      if (f && !sameCells(before, after)) fail('use', 'A room with a facility grows from the facility (Enlarge)');
      const p = shapeProblem(plan, { id: room.id, s: room.s, kind: room.kind, rects: cmd.rects });
      if (p) shapeFail(p);
      const had = new Set(before.map(([x, y]) => `${x},${y}`));
      const added = after.filter(([x, y]) => !had.has(`${x},${y}`)).length;
      if (room.built && added) {
        pay(state, ctx, { Coin: roomCost(ctx, room.kind, added) });
        const days = roomDays(ctx, room.kind, added);
        if (days) { room.left = days; room.total = days; }
      }
      room.rects = cmd.rects.map((r) => r.slice());
      lines.push({ t: 'reshaped', rid: room.id, n: after.length, by });
      break;
    }
    case 'remove': {
      const room = plan.rooms[cmd.id] || fail('noroom', 'No such room');
      if (facilityIn(state, room.id)) fail('use', 'A facility stands in it: demolish it first');
      delete plan.rooms[room.id];
      lines.push({ t: 'unplanned', rid: room.id, kind: room.kind, by });
      break;
    }
    case 'open': {
      const e = edgeOf(int(cmd.x), int(cmd.y), cmd.d) || fail('args', 'A side: n, e, s or w');
      const s = int(cmd.s ?? 0);
      plan.open = plan.open.filter((o) => !(o.s === s && o.x === e.x && o.y === e.y && o.d === e.d));
      if (cmd.t) {
        const o = { s, x: e.x, y: e.y, d: e.d, t: cmd.t };
        const why = openingProblem(plan, o);
        if (why) fail('opening', {
          kind: 'Not a kind of opening', storey: 'No such storey', inside: 'That is inside a room', nowall: 'There is no wall there', outdoorUp: 'A door out is on the ground floor (or a window up here)',
          outside: 'An arch joins two rooms', cellarWindow: 'No windows below ground', yardWindow: 'A yard has no walls of its own for a window', innerWindow: 'A window looks outside or onto a yard',
          gateUp: 'A gate is on the ground floor', gateInside: 'A gate leads outside',
        }[why] || 'Not there', { why });
        plan.open.push(o);
        plan.open.sort((a, b) => a.s - b.s || a.y - b.y || a.x - b.x || a.d.localeCompare(b.d));
      }
      lines.push({ t: 'opening', s, t2: cmd.t || null, by });
      break;
    }
    case 'stairs': {
      const st = { s: int(cmd.s ?? 0), x: int(cmd.x), y: int(cmd.y) };
      plan.stairs = plan.stairs.filter((o) => !(o.s === st.s && o.x === st.x && o.y === st.y));
      if (cmd.on !== false) {
        const why = stairsProblem(plan, st);
        if (why) fail('stairs', why === 'noRoomAbove' ? 'Stairs lead up into a room: draw one above first' : why === 'noRoomBelow' ? 'Stairs start in a walled room' : 'No storey there', { why });
        plan.stairs.push(st);
        plan.stairs.sort((a, b) => a.s - b.s || a.y - b.y || a.x - b.x);
      }
      lines.push({ t: 'stairs', s: st.s, on: cmd.on !== false, by });
      break;
    }
    case 'style': {
      if (!STYLES.includes(cmd.style) && !(cmd.id && cmd.style === null)) fail('style', 'Unknown style');
      let from;
      if (cmd.id) {
        const room = plan.rooms[cmd.id] || fail('noroom', 'No such room');
        const f = facilityIn(state, room.id);
        if (f) canTouch(state, f, by);
        from = room.style || null;
        if (cmd.style) room.style = cmd.style; else delete room.style;
      } else {
        if (by !== DM) fail('dm', 'Only the Dungeon Master can do that');
        from = plan.style;
        plan.style = cmd.style;
      }
      // Nothing to say when nothing changed (choosing the style it has).
      if (from !== (cmd.style || null)) lines.push({ t: 'styled', style: cmd.style, from, rid: cmd.id || null, by });
      break;
    }
    case 'name': {
      const room = plan.rooms[cmd.id] || fail('noroom', 'No such room');
      room.name = String(cmd.name || '').slice(0, 40);
      break;
    }
    case 'import': {
      if (by !== DM) fail('dm', 'Only the Dungeon Master can do that');
      const facs = Object.values(state.facilities);
      if (facs.some((f) => !facDef(ctx, f)?.start)) fail('built', 'Import a plan before building anything but the keep');
      const src = cmd.plan || fail('args', 'No plan');
      const fresh = { ...newPlan(STYLES.includes(src.style) ? src.style : plan.style), rooms: {} };
      for (const r of [...(src.rooms || [])].sort((a, b) => a.id - b.id)) {
        const p = shapeProblem(fresh, { s: r.s, kind: r.kind || 'room', rects: r.rects });
        if (p) shapeFail(p);
        const id = fresh.next++;
        fresh.rooms[id] = { id, s: r.s, kind: r.kind || 'room', rects: r.rects.map((x) => x.slice()), name: String(r.name || '').slice(0, 40), built: false, left: 0 };
      }
      fresh.open = (src.open || []).map((o) => ({ s: o.s, x: o.x, y: o.y, d: o.d, t: o.t }));
      fresh.stairs = (src.stairs || []).map((o) => ({ s: o.s, x: o.x, y: o.y }));
      // The keep moves to the largest ground-floor room that fits it, which is built.
      const keep = facs.find((f) => facDef(ctx, f)?.start);
      if (keep) {
        const def = facDef(ctx, keep);
        const home = roomList(fresh).filter((r) => r.s === 0 && roomTakes(roomsFor(def, ctx.sys), r) && roomFit(state, ctx, def, r).ok).sort((a, b) => areaOfRoom(b) - areaOfRoom(a) || a.id - b.id)[0];
        if (!home) fail('fit', 'No room on its ground floor is big enough for the keep');
        home.built = true;
        keep.at = [roomKey(home.id)];
      }
      Object.assign(plan, fresh);
      lines.push({ t: 'imported', rooms: Object.keys(fresh.rooms).length, by });
      break;
    }
    default: fail('op', `Unknown plan change ${cmd.do}`);
  }
  const gone = prune(plan);
  const p = supportProblem(plan);
  if (p) shapeFail(p);
  if (gone.open || gone.stairs) lines.push({ t: 'pruned', ...gone });
  state.plan = tidy(plan);
  return lines;
}

/** Enlarging a facility of one building: its room grows on the plan (cmd.rects, its new shape). */
function enlargeRoom(state, ctx, f, cmd, by) {
  const room = roomOf(state, f.at[0]) || fail('noroom', 'No such room');
  if (room.left || room.grow) fail('busy', 'It is being built');
  const def = facDef(ctx, f);
  const p = shapeProblem(state.plan, { id: room.id, s: room.s, kind: room.kind, rects: cmd.rects });
  if (p) shapeFail(p);
  const before = cellsOf(room);
  const after = rectCells(cmd.rects);
  const has = new Set(after.map(([x, y]) => `${x},${y}`));
  if (!before.every(([x, y]) => has.has(`${x},${y}`))) fail('shrink', 'An enlarged room keeps all its squares');
  const added = after.length - before.length;
  // A bastion system's facility whose room already holds its next size grows without new squares.
  const holdsNext = !!ctx.sys?.sizes.length && !!nextSize(ctx, f) && after.length >= squaresNeeded(ctx, def, nextSize(ctx, f).id);
  if (added < 0 || (added === 0 && !holdsNext)) fail('same', 'Draw it bigger');
  // Above it: a room may not stand over the new part's... (supports are checked below).
  const cost = { Coin: roomCost(ctx, room.kind, added) };
  let days = roomDays(ctx, room.kind, added);
  let size = null;
  if (ctx.sys?.sizes.length) {
    // A bastion system's facility grows into its next size when the room is big enough for it.
    const next = nextSize(ctx, f);
    const cat = ctx.sys.categories[def.category];
    if (next && cat?.enlarge !== false && (fitMode(state, ctx) !== 'refuse' || after.length >= squaresNeeded(ctx, def, next.id))) {
      size = next.id;
      for (const [k, v] of Object.entries(next.enlarge || {})) if (k !== 'days') cost[k] = (cost[k] || 0) + v;
      days = Math.max(days, ctx.toggles.buildtime ? next.enlarge.days || 0 : 0);
    }
  } else {
    // OpenBastion's own: each further area costs the facility's enlarging.
    const dA = Math.max(1, Math.floor(after.length / (f.per || 9))) - areaOf(state, f);
    if (dA > 0) {
      const e = def.enlarge || def.build;
      for (const [k, v] of Object.entries(e)) if (k !== 'days') cost[k] = (cost[k] || 0) + v * dA;
      days = Math.max(days, ctx.toggles.buildtime ? e.days || 0 : 0);
    }
  }
  pay(state, ctx, cost);
  const plan = structuredClone(state.plan);
  plan.rooms[room.id].grow = cmd.rects.map((r) => r.slice());
  const sp = supportProblem(plan);
  if (sp) shapeFail(sp);
  if (days) {
    state.plan.rooms[room.id].grow = cmd.rects.map((r) => r.slice());
    f.pending = { rid: room.id, left: days, total: days, ...(size ? { size } : {}) };
  } else {
    state.plan.rooms[room.id].rects = cmd.rects.map((r) => r.slice());
    if (size) f.size = size;
  }
  return [{ t: 'enlarge', fid: f.id, type: f.type, days, by, n: after.length, ...(size ? { size } : {}) }];
}

/** Replays a bastion from its first state and commands; returns the state. */
export function replay(ctxFor, first, commands) {
  const state = structuredClone(first);
  state.history = [];
  for (const c of commands) apply(state, ctxFor(state), c);
  return state;
}

/** The average of a dice amount, for previews. */
export { average };
