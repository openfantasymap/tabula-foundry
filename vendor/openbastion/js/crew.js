// A crew and its lair, the Forged in the Dark way (a package's `[crew]`, RULES-FORMAT.md, "A crew
// and its lair"). When a rules set declares `[crew]` in a catalogue, the bastion is a crew's lair:
// its turn is a downtime phase between scores, and on top of the bastion system (rooms in one
// building, sizes, orders) it keeps the crew's tracks (Tier, hold, rep, heat, wanted level, crew
// xp, upgrade boxes, coin with the vault's limit), the claims on its map, its cohorts, the
// factions round it with their clocks, and each scoundrel's stress, trauma, harm, xp, coin and
// stash. The Dungeon Master says that a score happened (payoff, heat, an entanglement); then the
// scoundrels' downtime activities are rolled here, with the bastion's seeded dice, and read the
// Forged in the Dark way (the highest die: 1-3 poor, 4/5 partial, 6 full, two 6s critical; no
// dice: two, keeping the lowest).
//
// The mechanics follow the Blades in the Dark SRD (CC-BY-3.0); the numbers are the package's
// (rules/forged), so a group can change any of them. None of it runs without `[crew]`.
//
// Pure and seeded like the engine: every client that applies the same commands gets the same
// crew, and the same fingerprint.
import { rand, weighted } from './glassbox/rng.js';
import { die } from './dice.js';
import { CommandError, DM, advance, turnDays, facDef, isReady, sizeOf } from './engine.js';

/** The crew's tracks: global stores, so conditions, the turn's changes and reports see them. */
export const R = { tier: 'Crew.Tier', hold: 'Crew.Hold', rep: 'Crew.Rep', heat: 'Crew.Heat', wanted: 'Crew.Wanted', xp: 'Crew.XP', boxes: 'Crew.Upgrade' };
/** A roll's result levels, worst first. */
export const LEVELS = ['poor', 'partial', 'full', 'critical'];
export const XP_TRACKS = ['insight', 'prowess', 'resolve', 'playbook'];
/** What a scoundrel who clears more stress than they had may do (the SRD's four). */
export const OVERINDULGE = ['trouble', 'brag', 'lost', 'tapped'];
/** The SRD's trauma conditions. */
export const TRAUMAS = ['cold', 'haunted', 'obsessed', 'paranoid', 'reckless', 'soft', 'unstable', 'vicious'];
/** Who a trouble falls on: any faction, a neutral one (0), an enemy (-1 or worse), a negative one, an ally (+3). */
export const FACTION_PICKS = ['none', 'any', 'neutral', 'enemy', 'negative', 'ally'];
/** The kinds of downtime activity the engine knows how to resolve. */
export const ACTIVITY_KINDS = ['asset', 'project', 'recover', 'heat', 'train', 'vice', 'cohort'];
/** What a choice of a trouble (or a band of its fortune roll) can do. */
export const EFFECT_KEYS = ['coin', 'rep', 'heat', 'wanted', 'hold', 'status', 'claim', 'stress', 'harm', 'cohort', 'entangle', 'war', 'clear_heat', 'note', 'note_it'];

// The numbers a `[crew]` may set, and their defaults (the SRD's, where it gives one).
export const NUMBERS = {
  start_tier: 0, start_hold: 1, start_upgrades: 4, rep_track: 12, turf_max: 6, rep_min: 6, tier_cost: 8, tier_max: 4,
  heat_track: 9, wanted_max: 4, vault_base: 4, activities: 2, activities_war: 1, extra_activity: 1, pc_coin_max: 4,
  stress_max: 9, trauma_max: 4, healing_clock: 4, crew_xp_track: 8, advance_boxes: 2, cohort_boxes: 2, war_heat: 1,
  restricted_heat: 2, asset_coin: 2, repair_coin: 1, cohort_replace: 2, project_size: 8, tithe: 1,
};

const fail = (code, message, args) => { throw new CommandError(code, message, args); };
const bySort = (a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);
const clamp = (x, lo, hi) => Math.max(lo, Math.min(hi, x));
const words = (x) => ({ en: x?.name || x?.label || x?.id || '', ...(x?.name_it || x?.label_it ? { it: x.name_it || x.label_it } : {}) });

// ---------------------------------------------------------------------------------------------
// Compiling `[crew]`

/** A small arithmetic expression (an effect's amount): numbers, + - * ( ), and names. */
export function parseExpr(text) {
  const src = String(text).trim();
  const toks = src.match(/\d+(?:\.\d+)?|[a-z_]+|[-+*()]/g) || [];
  if (toks.join('') !== src.replace(/\s+/g, '')) return null;
  let i = 0;
  const peek = () => toks[i];
  const next = () => toks[i++];
  function atom() {
    const t = next();
    if (t === undefined) throw new Error('end');
    if (t === '(') { const e = sum(); if (next() !== ')') throw new Error(')'); return e; }
    if (t === '-') return { op: 'neg', a: atom() };
    if (/^\d/.test(t)) return { n: Number(t) };
    if (/^[a-z_]+$/.test(t)) return { v: t };
    throw new Error(t);
  }
  function prod() { let a = atom(); while (peek() === '*') { next(); a = { op: '*', a, b: atom() }; } return a; }
  function sum() { let a = prod(); while (peek() === '+' || peek() === '-') { const op = next(); a = { op, a, b: prod() }; } return a; }
  try { const e = sum(); return i === toks.length ? e : null; } catch { return null; }
}
const EXPR_VARS = ['tier', 'crew_tier', 'wanted', 'heat'];
function evalExpr(e, vars) {
  if ('n' in e) return e.n;
  if ('v' in e) return vars[e.v] ?? 0;
  if (e.op === 'neg') return -evalExpr(e.a, vars);
  const a = evalExpr(e.a, vars); const b = evalExpr(e.b, vars);
  return e.op === '+' ? a + b : e.op === '-' ? a - b : a * b;
}
const exprNames = (e, out = []) => { if (!e) return out; if ('v' in e) out.push(e.v); if (e.a) exprNames(e.a, out); if (e.b) exprNames(e.b, out); return out; };

/**
 * Checks and compiles a catalogue's `[crew]` (its numbers, activities, claims, upgrades, cohort
 * types, troubles, the entanglement table, factions and the attack's dice). `facilities`: the
 * set's facilities, to check the lair rooms' `[facility.crew]`. Problems go to `errors`.
 */
export function compileCrew(raw, file, facilities, errors) {
  const where = (s) => `${file}: crew${s ? `: ${s}` : ''}`;
  const n = { ...NUMBERS };
  for (const k of Object.keys(NUMBERS)) {
    if (raw[k] === undefined) continue;
    const v = Number(raw[k]);
    if (!Number.isFinite(v) || v < 0) errors.push(where(`${k} must be a number, 0 or more`));
    else n[k] = v;
  }
  const effectsOf = (x, at) => {
    const out = {};
    for (const [k, v] of Object.entries(x || {})) {
      if (!EFFECT_KEYS.includes(k)) { errors.push(`${at}: there is no effect ${k} (${EFFECT_KEYS.join(', ')})`); continue; }
      if (k === 'note' || k === 'note_it') { out[k] = String(v); continue; }
      if (k === 'war' || k === 'clear_heat' || k === 'entangle') { out[k] = !!v; continue; }
      const e = typeof v === 'number' ? { n: v } : parseExpr(v);
      if (!e) { errors.push(`${at}: ${k} = ${JSON.stringify(v)} is not a number or a sum (${EXPR_VARS.join(', ')})`); continue; }
      for (const name of exprNames(e)) if (!EXPR_VARS.includes(name)) errors.push(`${at}: ${k}: there is no value ${name} (${EXPR_VARS.join(', ')})`);
      out[k] = e;
    }
    return out;
  };
  const seen = (kind, list) => { const ids = new Set(); for (const x of list) { if (!x.id) errors.push(where(`a ${kind} has no id`)); else if (ids.has(x.id)) errors.push(where(`${kind} ${x.id} twice`)); ids.add(x.id); } };
  const activities = (raw.activity || []).map((a) => {
    const kind = a.kind || a.id;
    if (!ACTIVITY_KINDS.includes(kind)) errors.push(where(`activity ${a.id}: kind must be one of ${ACTIVITY_KINDS.join(', ')}, not ${JSON.stringify(kind)}`));
    const ladder = a.ladder || (kind === 'asset' ? [-1, 0, 1, 2] : [1, 2, 3, 5]);
    if (!Array.isArray(ladder) || ladder.length !== 4 || ladder.some((x) => !Number.isFinite(Number(x)))) errors.push(where(`activity ${a.id}: ladder is four numbers (1-3, 4/5, 6, critical)`));
    return { ...a, kind, ladder: (ladder || []).map(Number), dice: a.dice || { asset: 'tier', recover: 'quality', vice: 'lowest', train: 'none', cohort: 'none' }[kind] || 'action' };
  });
  seen('activity', activities);
  const claims = (raw.claim || []).map((c) => ({ ...c, at: c.at || null, links: c.links || null, tags: c.tags || [], dice: c.dice || {}, scale: c.scale || {} }));
  seen('claim', claims);
  const claimIds = new Set(claims.map((c) => c.id));
  for (const c of claims) {
    for (const k of Object.keys(c.dice)) if (!activities.some((a) => a.id === k || a.kind === k)) errors.push(where(`claim ${c.id}: dice names ${k}, which is not an activity`));
    for (const l of c.links || []) if (l !== 'lair' && !claimIds.has(l)) errors.push(where(`claim ${c.id}: links to ${l}, which is not a claim`));
    if (c.at && (!Array.isArray(c.at) || c.at.length !== 2)) errors.push(where(`claim ${c.id}: at is [column, row]`));
  }
  const upgrades = (raw.upgrade || []).map((u) => ({ boxes: 1, ...u }));
  seen('upgrade', upgrades);
  const cohortTypes = raw.cohort_type || [];
  seen('cohort type', cohortTypes);
  const troubles = {};
  for (const t of raw.trouble || []) {
    const at = where(`trouble ${t.id}`);
    if (troubles[t.id]) errors.push(`${at}: twice`);
    if (t.faction && !FACTION_PICKS.includes(t.faction)) errors.push(`${at}: faction must be one of ${FACTION_PICKS.join(', ')}`);
    const choices = (t.choice || []).map((c, i) => {
      const cat = `${at}: choice ${c.id || i + 1}`;
      const out = { ...c, id: c.id || `c${i + 1}`, effects: effectsOf(c.effects, cat) };
      if (c.fortune !== undefined) {
        out.fortune = Number(c.fortune);
        for (const b of LEVELS) out[b] = effectsOf(c[b], `${cat}: ${b}`);
      }
      return out;
    });
    if (!choices.length) errors.push(`${at}: needs at least one choice`);
    troubles[t.id] = { ...t, faction: t.faction || 'none', choices };
  }
  const entanglements = (raw.entanglement || []).map((e, i) => {
    const at = where(`entanglement row ${i + 1}`);
    for (const o of e.options || []) if (!troubles[o]) errors.push(`${at}: there is no trouble ${o}`);
    if (!(e.options || []).length) errors.push(`${at}: options name one or two troubles`);
    const heat = e.heat || [0, 99];
    const roll = e.roll || [1, 6];
    return { heat, roll, options: e.options || [] };
  });
  // Every heat and result has its row, and no two rows overlap.
  if (entanglements.length) {
    for (let h = 0; h <= n.heat_track; h++) for (let r = 1; r <= 6; r++) {
      const hits = entanglements.filter((e) => h >= e.heat[0] && h <= e.heat[1] && r >= e.roll[0] && r <= e.roll[1]).length;
      if (hits !== 1) { errors.push(where(`the entanglement table has ${hits ? 'two rows' : 'no row'} for heat ${h} and a result of ${r}`)); h = Infinity; break; }
    }
  }
  const factions = (raw.faction || []).map((f) => ({ tier: 0, hold: 1, status: 0, ...f, clock: f.clock ? { size: 8, ticks: 0, kind: 'other', ...f.clock } : null }));
  seen('faction', factions);
  for (const f of factions) if (f.clock && !['raid', 'claim', 'grow', 'other'].includes(f.clock.kind)) errors.push(where(`faction ${f.id}: clock kind must be raid, claim, grow or other`));
  const attack = { tier: 1, secure: 1, quarters: 1, hidden: 1, gang: 1, scale: 1, weak: 1, ...(raw.attack || {}) };
  // The lair rooms' own crew parts.
  for (const fac of Object.values(facilities)) {
    const c = fac.crew;
    if (!c) continue;
    const at = `${fac.file}: facility ${fac.id}: crew`;
    if (c.claim && !claimIds.has(c.claim)) errors.push(`${at}: houses the claim ${c.claim}, which is not on the claim map`);
    for (const k of Object.keys(c.dice || {})) if (!activities.some((a) => a.id === k || a.kind === k)) errors.push(`${at}: dice names ${k}, which is not an activity`);
    for (const k of ['vault', 'secure']) if (c[k] !== undefined && !Array.isArray(c[k])) errors.push(`${at}: ${k} is a list, one number for each size`);
  }
  const districts = raw.district || [];
  return {
    districts, file, name: raw.name || '', name_it: raw.name_it || '', text: raw.text || '', text_it: raw.text_it || '', n, activities, claims, upgrades, cohortTypes, troubles, entanglements, factions, attack,
    traumas: raw.traumas || TRAUMAS, lair_at: raw.lair_at || [2, 1],
  };
}

/** The crew's resources (its tracks and Coin, if no package has declared it). */
export const CREW_RESOURCES = [
  { id: R.tier, name: 'Tier', name_it: 'Rango', text: 'How much the crew counts in the city: its dice to acquire assets, the quality of its gear and the scale of its gangs.', text_it: 'Quanto conta la banda in città: i suoi dadi per procurarsi risorse, la qualità della sua attrezzatura e la scala delle sue gang.' },
  { id: R.hold, name: 'Hold', name_it: 'Presa', unit: '1 strong, 0 weak', text: 'How firmly the crew holds its place: strong (1) or weak (0).', text_it: 'Quanto saldamente la banda tiene il suo posto: salda (1) o debole (0).' },
  { id: R.rep, name: 'Rep', name_it: 'Reputazione', text: 'Clout: fill the track to grow (turf makes it shorter).', text_it: 'Fama: riempi la traccia per crescere (il territorio la accorcia).' },
  { id: R.heat, name: 'Heat', name_it: 'Calore', text: 'The law’s attention. A full track adds a wanted level.', text_it: 'L’attenzione della legge. Una traccia piena aggiunge un livello di ricercati.' },
  { id: R.wanted, name: 'Wanted level', name_it: 'Livello di ricercati', text: 'How hard the law comes for the crew; it makes entanglements worse.', text_it: 'Quanto duramente la legge cerca la banda; rende peggiori gli intralci.' },
  { id: R.xp, name: 'Crew xp', name_it: 'PE della banda', text: 'Marked at the end of a session; a full track is a crew advance.', text_it: 'Segnati a fine sessione; una traccia piena è un avanzamento della banda.' },
  { id: R.boxes, name: 'Upgrade boxes', name_it: 'Caselle di miglioria', unit: 'boxes', text: 'Unspent crew upgrades: build lair rooms, buy upgrades and cohorts with them.', text_it: 'Migliorie della banda non spese: costruite stanze del covo, migliorie e coorti.' },
];
export const CREW_COIN = { id: 'Coin', name: 'Coin', name_it: 'Monete', unit: 'coin', text: 'The crew’s coin, kept in its lair (the vault holds more).', text_it: 'Le monete della banda, tenute nel covo (il caveau ne tiene di più).' };

// ---------------------------------------------------------------------------------------------
// The crew's state

/** A new crew (at founding): its tracks, the package's factions, no claims yet. */
export function newCrew(ctx, state) {
  const C = ctx.crew;
  state.crew = {
    phase: 'free', score: 0, next: 1, claims: [], housed: {}, cohorts: [], upgrades: {}, pcs: {}, clocks: {}, assets: [], done: [], pending: [], prison: 0,
    factions: C.factions.map((f) => ({ id: f.id, tier: f.tier, hold: f.hold, status: f.status, watch: !!f.clock, clock: f.clock ? { ...f.clock, ticks: f.clock.ticks || 0 } : null })),
  };
  state.stores[R.tier] = C.n.start_tier;
  state.stores[R.hold] = C.n.start_hold;
  state.stores[R.rep] = 0;
  state.stores[R.heat] = 0;
  state.stores[R.wanted] = 0;
  state.stores[R.xp] = 0;
  state.stores[R.boxes] = C.n.start_upgrades;
  for (const c of state.characters) pcOf(state, c.id);
}

const blankPc = () => ({ stress: 0, trauma: 0, conditions: [], harm: [], healing: 0, xp: { insight: 0, prowess: 0, resolve: 0, playbook: 0 }, coin: 0, stash: 0, used: 0, trained: [], indulged: false, satisfied: false, lost: 0, retired: false, vice: '' });
/** A scoundrel's record, made the first time a command needs it (commands only: it changes the state). */
export function pcOf(state, id) {
  const pcs = state.crew.pcs;
  if (!pcs[id]) pcs[id] = blankPc();
  return pcs[id];
}
/** A scoundrel's record to read (a blank one if there is none yet; the state is not changed). */
export const pcRead = (state, id) => state.crew?.pcs[id] || blankPc();

const S = (state, id) => state.stores[id] || 0;
const lineName = (x) => (x ? words(x) : null);
const factionDef = (ctx, id) => ctx.crew.factions.find((f) => f.id === id) || null;
/** A faction's state with its catalogue words. */
export function factionOf(state, ctx, id) {
  const f = state.crew.factions.find((x) => x.id === id);
  if (!f) return null;
  const d = factionDef(ctx, id) || {};
  return { ...d, ...f, name: f.name ?? d.name ?? id, name_it: f.name_it ?? d.name_it };
}
export const claimDef = (ctx, id) => ctx.crew.claims.find((c) => c.id === id) || null;

/** Is the crew at war (−3 status with any faction)? */
export const atWar = (state, ctx) => ctx.toggles.war !== false && state.crew.factions.some((f) => f.status <= -3);

/** The crew's Tier and hold as they count now: at war, hold drops one (and a weak hold drops a Tier). */
export function effective(state, ctx) {
  const tier = S(state, R.tier);
  const hold = S(state, R.hold) >= 1 ? 1 : 0;
  const war = atWar(state, ctx);
  if (!war) return { tier, hold, war };
  return hold ? { tier, hold: 0, war } : { tier: Math.max(0, tier - 1), hold: 0, war };
}

/** A lair room's place in the sizes (0 for the first). */
const sizeIndex = (ctx, f) => { const z = sizeOf(ctx, f); return z ? Math.max(0, ctx.sys.sizes.indexOf(z)) : 0; };
/** The lair's rooms that work (standing, not damaged) and have a crew part. */
const workingRooms = (state, ctx) => Object.values(state.facilities).filter((f) => isReady(f) && facDef(ctx, f)?.crew).sort(bySort);
/** A per-size number of a room's crew part (`vault = [8, 16]`): the one for its size. */
const bySize = (list, i) => (Array.isArray(list) ? Number(list[Math.min(i, list.length - 1)]) || 0 : Number(list) || 0);

/** Claims held, and whether each one works (a claim housed in a damaged room does not). */
export function claimsHeld(state, ctx) {
  return state.crew.claims.map((id) => {
    const def = claimDef(ctx, id);
    const room = Object.values(state.facilities).find((f) => facDef(ctx, f)?.crew?.claim === id);
    return { id, def, room: room || null, works: !!def && (!room || isReady(room) || room.status === 'building') };
  }).filter((c) => c.def);
}

/** Turf: claims that count as turf (at most turf_max). */
export function turf(state, ctx) {
  return Math.min(ctx.crew.n.turf_max, claimsHeld(state, ctx).filter((c) => c.def.turf).length);
}
/** The rep the crew needs to develop: the track, less its turf (never below rep_min). */
export function repNeeded(state, ctx) {
  const n = ctx.crew.n;
  return Math.max(n.rep_min, n.rep_track - turf(state, ctx));
}
/** What the vault holds: the base, or the vault room's (by its size). */
export function vaultCap(state, ctx) {
  let cap = ctx.crew.n.vault_base;
  for (const f of Object.values(state.facilities)) {
    const c = facDef(ctx, f)?.crew;
    if (c?.vault && f.status !== 'building') cap = Math.max(cap, bySize(c.vault, sizeIndex(ctx, f)));
  }
  return cap;
}
/** What it costs to develop to the next Tier, or null if the crew cannot now (and why). */
export function developCost(state, ctx) {
  const n = ctx.crew.n;
  const tier = S(state, R.tier);
  if (tier >= n.tier_max) return { ok: false, why: 'max' };
  if (S(state, R.rep) < repNeeded(state, ctx)) return { ok: false, why: 'rep', need: repNeeded(state, ctx) };
  if (S(state, R.hold) < 1) return { ok: false, why: 'weak' };
  return { ok: true, coin: (tier + 1) * n.tier_cost };
}

/** Downtime activities a scoundrel has left (before paying for more). */
export function activitiesLeft(state, ctx, id) {
  const pc = pcRead(state, id);
  const n = ctx.crew.n;
  return Math.max(0, (atWar(state, ctx) ? n.activities_war : n.activities) - pc.used);
}

/** Extra dice for an activity from claims held and lair rooms: [{ from, id, n }]. */
export function bonusDice(state, ctx, act) {
  const out = [];
  const seen = new Set();
  for (const c of claimsHeld(state, ctx)) {
    if (!c.works) continue;
    const k = c.def.dice[act.id] ?? c.def.dice[act.kind];
    if (k) { out.push({ from: 'claim', id: c.id, n: k }); seen.add(c.id); }
  }
  for (const f of workingRooms(state, ctx)) {
    const c = facDef(ctx, f).crew;
    if (c.claim && seen.has(c.claim)) continue; // the claim's dice already count
    const k = c.dice?.[act.id] ?? c.dice?.[act.kind];
    if (k) out.push({ from: 'room', id: f.type, n: k });
  }
  return out;
}

/** A Forged in the Dark roll of `dice` d6: { dice, faces, result, level, six }. */
export function fitdRoll(st, dice) {
  const n = Math.max(0, Math.floor(dice));
  if (!n) {
    const faces = [die(st, 6), die(st, 6)];
    const result = Math.min(...faces);
    return { dice: 0, faces, result, level: result === 6 ? 'full' : result >= 4 ? 'partial' : 'poor' };
  }
  const faces = [];
  for (let i = 0; i < n; i++) faces.push(die(st, 6));
  const result = Math.max(...faces);
  const sixes = faces.filter((x) => x === 6).length;
  return { dice: n, faces, result, level: sixes >= 2 ? 'critical' : result === 6 ? 'full' : result >= 4 ? 'partial' : 'poor' };
}

/** What a score would bring, before it is rolled: { rep, coin, heat, parts } (the score dialog shows it). */
export function scorePreview(state, ctx, cmd) {
  const n = ctx.crew.n;
  const eff = effective(state, ctx);
  const parts = { rep: [], coin: [], heat: [] };
  const ok = cmd.outcome !== 'failure' && cmd.outcome !== 'none';
  let rep = 0;
  let coin = 0;
  if (ok) {
    if (cmd.quiet) parts.rep.push({ why: 'quiet', n: 0 });
    else {
      const diff = Math.round(Number(cmd.target_tier ?? eff.tier)) - eff.tier;
      rep = Math.max(0, 2 + diff);
      parts.rep.push({ why: 'score', n: 2 }, ...(diff ? [{ why: 'target', n: diff }] : []));
      for (const c of claimsHeld(state, ctx)) if (c.works && c.def.rep) { rep += Number(c.def.rep); parts.rep.push({ why: 'claim', id: c.id, n: Number(c.def.rep) }); }
    }
    coin = Math.max(0, Math.round(Number(cmd.coin) || 0));
    parts.coin.push({ why: 'take', n: coin });
    const tags = new Set(cmd.tags || []);
    for (const c of claimsHeld(state, ctx)) {
      if (!c.works || !c.def.payoff_coin) continue;
      if (!c.def.tags.length || c.def.tags.some((x) => tags.has(x))) { coin += Number(c.def.payoff_coin); parts.coin.push({ why: 'claim', id: c.id, n: Number(c.def.payoff_coin) }); }
    }
    if (cmd.tithe) { const t = Math.min(coin, eff.tier + n.tithe); coin -= t; parts.coin.push({ why: 'tithe', n: -t }); }
  }
  let heat = 0;
  if (cmd.outcome !== 'none' && ctx.toggles.heat !== false) {
    const base = [0, 2, 4, 6].includes(Number(cmd.exposure)) ? Number(cmd.exposure) : 2;
    heat = base;
    parts.heat.push({ why: 'exposure', n: base });
    if (cmd.high_profile) { heat += 1; parts.heat.push({ why: 'profile', n: 1 }); }
    if (cmd.hostile_turf) { heat += 1; parts.heat.push({ why: 'turf', n: 1 }); }
    if (eff.war && n.war_heat) { heat += n.war_heat; parts.heat.push({ why: 'war', n: n.war_heat }); }
    if (cmd.killing) { heat += 2; parts.heat.push({ why: 'killing', n: 2 }); }
    const extra = Math.round(Number(cmd.extra_heat) || 0);
    if (extra) { heat += extra; parts.heat.push({ why: 'extra', n: extra }); }
    for (const c of claimsHeld(state, ctx)) if (c.works && c.def.heat) { heat += Number(c.def.heat); parts.heat.push({ why: 'claim', id: c.id, n: Number(c.def.heat) }); }
    heat = Math.max(0, heat);
  }
  return { rep, coin, heat, parts };
}

// ---------------------------------------------------------------------------------------------
// Changes, all through here: the turn's ledger ("Where it came from") keeps every one.

function led(state, key, res, d) {
  if (!d) return;
  const row = (state.ledger[key] ||= {});
  row[res] = (row[res] || 0) + d;
}
function addStore(state, res, d, key) {
  const before = S(state, res);
  state.stores[res] = Math.max(0, before + d);
  led(state, key, res, state.stores[res] - before);
  return state.stores[res] - before;
}

/**
 * Keeps the crew's numbers inside their rules, after every command and turn: heat rolls over into
 * the wanted level, a full rep track firms a weak hold, crew xp makes advances, coin beyond the
 * vault goes to the scoundrels (and theirs beyond what they can carry to their stash), stress
 * beyond the track is trauma. Each change is a log line.
 */
export function settle(state, ctx, say) {
  const n = ctx.crew.n;
  state.stores[R.tier] = clamp(Math.round(S(state, R.tier)), 0, n.tier_max);
  state.stores[R.hold] = S(state, R.hold) >= 1 ? 1 : 0;
  state.stores[R.wanted] = clamp(Math.round(S(state, R.wanted)), 0, n.wanted_max);
  // Heat: a full track is a wanted level; the rest rolls over. At the highest wanted level it stays full.
  while (S(state, R.heat) >= n.heat_track && n.heat_track > 0) {
    if (S(state, R.wanted) >= n.wanted_max) { state.stores[R.heat] = n.heat_track; break; }
    state.stores[R.wanted] += 1;
    state.stores[R.heat] -= n.heat_track;
    say({ t: 'crewWanted', wanted: S(state, R.wanted), heat: S(state, R.heat) });
  }
  // Rep: never beyond what is needed; a full track firms a weak hold (and starts again).
  const need = repNeeded(state, ctx);
  if (S(state, R.rep) > need) state.stores[R.rep] = need;
  if (S(state, R.rep) >= need && S(state, R.hold) < 1) {
    state.stores[R.hold] = 1;
    state.stores[R.rep] = 0;
    say({ t: 'crewHold', hold: 1, why: 'rep' });
  }
  // Crew xp: a full track is an advance: upgrade boxes, and each scoundrel's share of the profits.
  while (n.crew_xp_track > 0 && S(state, R.xp) >= n.crew_xp_track) {
    state.stores[R.xp] -= n.crew_xp_track;
    state.stores[R.boxes] = S(state, R.boxes) + n.advance_boxes;
    const stash = S(state, R.tier) + 2;
    for (const c of state.characters) pcOf(state, c.id).stash += stash;
    say({ t: 'crewAdvance', boxes: n.advance_boxes, stash, pcs: state.characters.length });
  }
  // Coin beyond the vault: shared out among the scoundrels, or spent if there are none.
  const cap = vaultCap(state, ctx);
  const over = Math.floor(S(state, 'Coin') - cap);
  if (over > 0) {
    state.stores.Coin -= over;
    const who = state.characters.map((c) => c.id).filter((id) => !pcOf(state, id).retired);
    const got = {};
    for (let i = 0; i < over && who.length; i++) { const id = who[i % who.length]; pcOf(state, id).coin += 1; got[id] = (got[id] || 0) + 1; }
    led(state, 'crew:vault', 'Coin', -over);
    say({ t: 'crewVault', cap, n: over, got });
  }
  for (const c of state.characters) {
    const pc = pcOf(state, c.id);
    if (pc.coin > n.pc_coin_max) { const x = pc.coin - n.pc_coin_max; pc.coin = n.pc_coin_max; pc.stash += x; say({ t: 'crewStash', pc: c.id, n: x }); }
    // Marking the last stress box is a trauma: the scoundrel is out of the fight, and comes back
    // with no stress (and their vice satisfied for the next downtime).
    const smax = n.stress_max + (state.crew.upgrades.composed ? 1 : 0);
    if (pc.stress >= smax && smax > 0) {
      pc.stress = 0;
      pc.trauma += 1;
      pc.satisfied = true;
      say({ t: 'crewTrauma', pc: c.id, trauma: pc.trauma });
    }
    pc.stress = clamp(pc.stress, 0, smax);
    const tmax = n.trauma_max + (state.crew.upgrades.hardened ? 1 : 0);
    if (pc.trauma >= tmax && !pc.retired) { pc.retired = true; say({ t: 'crewRetire', pc: c.id }); }
  }
}

// ---------------------------------------------------------------------------------------------
// Commands

/** The commands of a crew; `score`, `claim`, `faction` and `incarcerate` are the master's. */
export const CREW_OPS = new Set(['score', 'downtime', 'improve', 'resolve', 'develop', 'upgrade', 'cohort', 'pc', 'claim', 'faction', 'incarcerate']);
const CREW_DM = new Set(['score', 'claim', 'faction', 'incarcerate']);

/** Runs a crew command. `say` logs a line. */
export function crewCommand(state, ctx, cmd, by, say) {
  if (CREW_DM.has(cmd.op) && by !== DM) fail('dm', 'Only the Dungeon Master can do that');
  switch (cmd.op) {
    case 'score': return score(state, ctx, cmd, say);
    case 'downtime': return activity(state, ctx, cmd, by, say);
    case 'improve': return improve(state, ctx, cmd, by, say);
    case 'resolve': return resolve(state, ctx, cmd, by, say);
    case 'develop': {
      const d = developCost(state, ctx);
      if (!d.ok) fail(d.why, d.why === 'rep' ? `The rep track is not full (${S(state, R.rep)} of ${d.need})` : d.why === 'weak' ? 'A weak hold firms up first' : 'The crew is at its highest Tier');
      if (ctx.toggles.costs !== false) {
        if (S(state, 'Coin') < d.coin) fail('cost', `Not enough coin: ${d.coin} needed, ${S(state, 'Coin')} in the vault`, { res: 'Coin', need: d.coin, have: S(state, 'Coin') });
        addStore(state, 'Coin', -d.coin, 'crew:develop');
      }
      addStore(state, R.tier, 1, 'crew:develop');
      state.stores[R.rep] = 0;
      state.stores[R.hold] = 0;
      say({ t: 'crewTier', tier: S(state, R.tier), coin: d.coin, by });
      return;
    }
    case 'upgrade': {
      const u = ctx.crew.upgrades.find((x) => x.id === cmd.id) || fail('upgrade', 'No such upgrade');
      if (state.crew.upgrades[u.id]) fail('have', 'The crew has it already');
      payBoxes(state, ctx, u.boxes, 'crew:upgrade');
      state.crew.upgrades[u.id] = true;
      say({ t: 'crewUpgrade', id: u.id, name: lineName(u), boxes: u.boxes, by });
      return;
    }
    case 'cohort': return cohortCommand(state, ctx, cmd, by, say);
    case 'pc': return pcCommand(state, ctx, cmd, by, say);
    case 'claim': {
      const c = claimDef(ctx, cmd.id) || fail('claim', 'No such claim');
      const held = state.crew.claims.includes(c.id);
      if (cmd.lose) {
        if (!held) fail('claim', 'The crew does not hold it');
        state.crew.claims = state.crew.claims.filter((x) => x !== c.id);
        say({ t: 'crewClaim', id: c.id, name: lineName(c), held: false });
      } else {
        if (held) fail('claim', 'The crew holds it already');
        state.crew.claims.push(c.id);
        say({ t: 'crewClaim', id: c.id, name: lineName(c), held: true, off: !claimOpen(state, ctx, c.id) });
      }
      return;
    }
    case 'faction': return factionCommand(state, ctx, cmd, say);
    case 'incarcerate': return incarcerate(state, ctx, cmd, say);
  }
  fail('op', `Unknown command ${cmd.op}`);
}

function payBoxes(state, ctx, n, key) {
  if (ctx.toggles.costs === false || !n) return;
  if (S(state, R.boxes) < n) fail('cost', `Not enough upgrade boxes: ${n} needed, ${S(state, R.boxes)} unspent`, { res: R.boxes, need: n, have: S(state, R.boxes) });
  addStore(state, R.boxes, -n, key);
}

/** Pays `n` coin for a scoundrel: from their own purse if they can, else from the crew's. */
function payCoin(state, ctx, pcId, n, key) {
  if (!n || ctx.toggles.costs === false) return 'free';
  const pc = pcId ? pcOf(state, pcId) : null;
  if (pc && pc.coin >= n) { pc.coin -= n; return 'own'; }
  if (S(state, 'Coin') < n) fail('cost', `Not enough coin: ${n} needed`, { res: 'Coin', need: n, have: S(state, 'Coin') + (pc?.coin || 0) });
  addStore(state, 'Coin', -n, key);
  return 'crew';
}

/** Is a claim on the map's paths: next to the lair or to a claim held? */
export function claimOpen(state, ctx, id) {
  const c = claimDef(ctx, id);
  if (!c) return false;
  const held = new Set(state.crew.claims);
  if (c.links) return c.links.some((l) => l === 'lair' || held.has(l));
  if (!c.at) return true;
  const lair = ctx.crew.lair_at;
  const near = (a, b) => Math.abs(a[0] - b[0]) + Math.abs(a[1] - b[1]) === 1;
  if (near(c.at, lair)) return true;
  return ctx.crew.claims.some((o) => held.has(o.id) && o.at && near(o.at, c.at));
}

// ---- A score, and the downtime it opens

function score(state, ctx, cmd, say) {
  const C = ctx.crew;
  const crew = state.crew;
  const outcome = ['success', 'failure', 'none'].includes(cmd.outcome) ? cmd.outcome : 'success';
  // A downtime still open ends first (its turn closes).
  if (crew.phase === 'downtime') {
    const td = turnDays(state, ctx);
    advance(state, ctx, td - (state.day % td));
  }
  const p = scorePreview(state, ctx, { ...cmd, outcome });
  if (outcome !== 'none') crew.score += 1;
  crew.phase = 'downtime';
  crew.done = [];
  crew.assets = crew.assets.filter((a) => a.standby);
  for (const c of state.characters) { const pc = pcOf(state, c.id); pc.used = 0; pc.trained = []; pc.indulged = false; }
  const before = { rep: S(state, R.rep), coin: S(state, 'Coin') };
  const need = repNeeded(state, ctx);
  const repFull = S(state, R.rep) >= need;
  if (p.rep && !repFull) addStore(state, R.rep, Math.min(p.rep, need - S(state, R.rep)), 'crew:payoff');
  if (p.coin) addStore(state, 'Coin', p.coin, 'crew:payoff');
  say({ t: 'crewScore', n: crew.score, outcome, rep: S(state, R.rep) - before.rep, coin: S(state, 'Coin') - before.coin, repFull: repFull && p.rep > 0, parts: p.parts, tags: cmd.tags || [] });
  if (outcome !== 'none') {
    addStore(state, R.heat, p.heat, 'crew:heat');
    say({ t: 'crewHeat', n: p.heat, heat: S(state, R.heat), parts: p.parts.heat });
  }
  // A claim seized on this score.
  if (outcome === 'success' && cmd.claim) {
    const c = claimDef(ctx, cmd.claim) || fail('claim', 'No such claim');
    if (!crew.claims.includes(c.id)) {
      const off = !claimOpen(state, ctx, c.id);
      crew.claims.push(c.id);
      say({ t: 'crewClaim', id: c.id, name: lineName(c), held: true, off });
    }
  }
  if (cmd.crew_xp) { addStore(state, R.xp, Math.max(0, Math.round(Number(cmd.crew_xp))), 'crew:xp'); say({ t: 'crewXp', n: Math.round(Number(cmd.crew_xp)), xp: S(state, R.xp) }); }
  settle(state, ctx, say);
  // Downtime: the entanglement, then the claims and cohorts, then the factions.
  say({ t: 'crewPhase', phase: 'downtime', n: crew.score });
  if (outcome !== 'none' && cmd.entangle !== false && ctx.toggles.entanglements !== false && C.entanglements.length) entangle(state, ctx, say);
  downtimeStarts(state, ctx, say);
}

/** Rolls an entanglement: dice for the wanted level, the column for the heat. */
function entangle(state, ctx, say, why = 'score') {
  const C = ctx.crew;
  const roll = fitdRoll(state, S(state, R.wanted));
  const heat = S(state, R.heat);
  const row = C.entanglements.find((e) => heat >= e.heat[0] && heat <= e.heat[1] && roll.result >= e.roll[0] && roll.result <= e.roll[1]);
  say({ t: 'crewEntangle', faces: roll.faces, dice: roll.dice, result: roll.result, heat, options: row ? row.options.map((o) => ({ id: o, name: lineName(C.troubles[o]) })) : [], why });
  if (!row) return;
  if (row.options.length === 1) { openTrouble(state, ctx, row.options[0], say); return; }
  const id = `e${state.crew.next++}`;
  state.crew.pending.push({ id, kind: 'pick', options: row.options.slice(), roll: roll.result, heat });
}

/** A trouble comes: its faction is picked (or it is avoided), and its choices wait for an answer. */
function openTrouble(state, ctx, tid, say) {
  const T = ctx.crew.troubles[tid];
  let faction = null;
  if (T.faction !== 'none') {
    const fs = state.crew.factions.slice().sort(bySort).filter((f) => ({ any: true, neutral: f.status === 0, enemy: f.status <= -1, negative: f.status < 0, ally: f.status >= 3 })[T.faction]);
    if (!fs.length) {
      if (T.none === 'avoid') { say({ t: 'crewAvoid', trouble: tid, name: lineName(T) }); return; }
    } else faction = fs[Math.floor(rand(state) * fs.length)].id;
  }
  const id = `e${state.crew.next++}`;
  state.crew.pending.push({ id, kind: 'trouble', trouble: tid, faction, options: T.choices.map((c) => c.id) });
  say({ t: 'crewTrouble', trouble: tid, name: lineName(T), faction, factionName: faction ? lineName(factionOf(state, ctx, faction)) : null });
}

/** What comes with every downtime: the claims' income, cohorts heal, the factions' clocks tick. */
function downtimeStarts(state, ctx, say) {
  const crew = state.crew;
  const eff = effective(state, ctx);
  for (const c of claimsHeld(state, ctx)) {
    if (!c.def.income || !c.works) continue;
    const roll = fitdRoll(state, eff.tier);
    const coin = Math.max(0, roll.result - S(state, R.heat));
    if (coin) addStore(state, 'Coin', coin, `crew:claim:${c.id}`);
    say({ t: 'crewIncome', id: c.id, name: lineName(c.def), faces: roll.faces, dice: roll.dice, result: roll.result, heat: S(state, R.heat), coin });
  }
  for (const k of crew.cohorts) {
    if (k.harm > 0 && k.harm < 4) { k.harm -= 1; say({ t: 'crewCohortHeal', id: k.id, name: k.name || '', harm: k.harm }); }
  }
  for (const f of crew.factions.slice().sort(bySort)) {
    if (!f.watch || !f.clock || !(f.clock.size > 0)) continue;
    const roll = fitdRoll(state, f.tier);
    const ticks = [1, 2, 3, 5][LEVELS.indexOf(roll.level)];
    f.clock.ticks = Math.min(f.clock.size, f.clock.ticks + ticks);
    const full = f.clock.ticks >= f.clock.size;
    say({ t: 'crewClock', id: f.id, name: lineName(factionOf(state, ctx, f.id)), faces: roll.faces, ticks, of: f.clock.size, at: f.clock.ticks, full, kind: f.clock.kind, goal: f.clock.name || '' });
    if (full) { f.clock.ticks = 0; clockFires(state, ctx, f, say); }
  }
  settle(state, ctx, say);
}

function clockFires(state, ctx, f, say) {
  const kind = f.clock.kind;
  if (kind === 'raid' && f.status <= -2) { for (const l of crewAttack(state, ctx, f.id)) say(l); return; }
  if (kind === 'claim' && f.status < 0) { loseClaim(state, ctx, say, f.id); return; }
  if (kind === 'grow') { f.tier = Math.min(6, f.tier + 1); say({ t: 'crewFactionTier', id: f.id, name: lineName(factionOf(state, ctx, f.id)), tier: f.tier }); return; }
  say({ t: 'crewGoal', id: f.id, name: lineName(factionOf(state, ctx, f.id)), goal: f.clock.name || '' });
}

/** The crew loses a claim (not one housed in the lair, which it defends at home); with none, a hold. */
function loseClaim(state, ctx, say, by = null) {
  const can = claimsHeld(state, ctx).filter((c) => !c.room).map((c) => c.id);
  const id = can[can.length - 1];
  if (id) {
    state.crew.claims = state.crew.claims.filter((x) => x !== id);
    say({ t: 'crewClaim', id, name: lineName(claimDef(ctx, id)), held: false, by });
    return true;
  }
  loseHold(state, ctx, say);
  return false;
}
function loseHold(state, ctx, say) {
  if (S(state, R.hold) >= 1) { state.stores[R.hold] = 0; led(state, 'crew:hold', R.hold, -1); say({ t: 'crewHold', hold: 0, why: 'lost' }); return; }
  if (S(state, R.tier) > 0) { addStore(state, R.tier, -1, 'crew:hold'); say({ t: 'crewTierLost', tier: S(state, R.tier) }); return; }
  say({ t: 'crewLairThreat' });
}

/** The end of a downtime (the bastion's turn ends): vice's pull, choices left open, the lost come back. */
export function endDowntime(state, ctx, say) {
  const crew = state.crew;
  // Questions left open take their default.
  for (const p of crew.pending.slice()) {
    if (p.kind === 'pick') { crew.pending = crew.pending.filter((x) => x !== p); openTrouble(state, ctx, p.options[0], say); }
  }
  for (const p of crew.pending.slice()) {
    if (p.kind === 'trouble') {
      const T = ctx.crew.troubles[p.trouble];
      const c = T.choices.find((x) => x.default) || T.choices[0];
      runChoice(state, ctx, p, c, { auto: true }, say);
    } else if (p.kind === 'overindulge') {
      runOverindulge(state, ctx, p, 'tapped', { auto: true }, say);
    }
  }
  if (crew.phase === 'downtime') {
    for (const c of state.characters) {
      const pc = pcOf(state, c.id);
      // Not indulging pulls at a scoundrel with trauma.
      if (ctx.toggles.vice !== false && !pc.indulged && !pc.satisfied && pc.trauma > 0 && !pc.retired && !pc.lost) {
        pc.stress += pc.trauma;
        say({ t: 'crewWithdrawal', pc: c.id, n: pc.trauma });
      }
      pc.satisfied = false;
      if (pc.lost && crew.score >= pc.lost) { pc.lost = 0; pc.harm = []; pc.healing = 0; say({ t: 'crewBack', pc: c.id }); }
    }
    crew.phase = 'free';
    say({ t: 'crewPhase', phase: 'free', n: crew.score });
  }
  settle(state, ctx, say);
}

// ---- Downtime activities

function activity(state, ctx, cmd, by, say) {
  const crew = state.crew;
  if (crew.phase !== 'downtime') fail('phase', 'Downtime activities come after a score');
  const pcId = cmd.pc || (by === DM ? null : by);
  if (!pcId || !state.characters.some((c) => c.id === pcId)) fail('who', 'Which scoundrel?');
  if (by !== DM && by !== pcId) fail('owner', 'Players choose their own scoundrel’s activities');
  const pc = pcOf(state, pcId);
  if (pc.retired) fail('retired', 'That scoundrel has retired');
  if (pc.lost) fail('lost', 'That scoundrel is lost in their vice');
  const act = ctx.crew.activities.find((a) => a.id === cmd.act) || fail('act', 'No such activity');
  // Two activities, then each more costs a coin or a rep.
  let paid = null;
  if (activitiesLeft(state, ctx, pcId) <= 0) {
    const n = ctx.crew.n.extra_activity;
    if (cmd.pay === 'rep') {
      if (ctx.toggles.costs !== false) { if (S(state, R.rep) < n) fail('cost', `Not enough rep: ${n} needed`, { res: R.rep, need: n, have: S(state, R.rep) }); addStore(state, R.rep, -n, 'crew:extra'); }
      paid = 'rep';
    } else if (cmd.pay === 'coin') { payCoin(state, ctx, pcId, n, 'crew:extra'); paid = 'coin'; } else fail('more', 'Two activities are done: another costs 1 coin or 1 rep');
  }
  const line = { t: 'crewActivity', id: `a${crew.next++}`, pc: pcId, act: act.id, kind: act.kind, name: lineName(act), paid, by };
  let dice = 0;
  const parts = [];
  if (act.kind === 'recover' && cmd.healer === 'tough') {
    // Toughing it out: a stress, and no dice.
    pc.stress += 1;
    parts.push({ why: 'tough', n: 0 });
  } else if (act.dice !== 'none') {
    if (act.dice === 'tier') { dice = effective(state, ctx).tier; parts.push({ why: 'tier', n: dice }); }
    else { dice = clamp(Math.round(Number(cmd.dice ?? 1)), 0, 6); parts.push({ why: act.dice, n: dice }); }
    if (cmd.help) { dice += 1; parts.push({ why: 'help', n: 1 }); }
    if (cmd.push) { dice += 1; parts.push({ why: 'push', n: 1 }); pc.stress += 2; line.pushed = true; }
    for (const b of bonusDice(state, ctx, act)) { dice += b.n; parts.push({ why: b.from, id: b.id, n: b.n }); }
    if (act.kind === 'asset' && cmd.again) { dice += 1; parts.push({ why: 'again', n: 1 }); }
    // Healing yourself (with the know-how): two stress.
    if (act.kind === 'recover' && cmd.healer === 'self') pc.stress += 2;
  }
  line.parts = parts;
  if (act.dice !== 'none') Object.assign(line, fitdRoll(state, dice));
  line.healer = act.kind === 'recover' ? cmd.healer || 'npc' : undefined;
  const lv = line.level ? LEVELS.indexOf(line.level) : 0;
  switch (act.kind) {
    case 'asset': {
      const base = effective(state, ctx).tier;
      line.asset = String(cmd.asset || '').slice(0, 60) || null;
      line.quality = Math.max(0, base + act.ladder[lv]);
      line.min = cmd.min !== undefined && cmd.min !== null && cmd.min !== '' ? Math.round(Number(cmd.min)) : null;
      line.got = line.min === null || line.quality >= line.min;
      if (cmd.restricted) { addStore(state, R.heat, ctx.crew.n.restricted_heat, 'crew:restricted'); line.restricted = ctx.crew.n.restricted_heat; }
      if (line.got) crew.assets.push({ id: line.id, name: line.asset || '', quality: line.quality, pc: pcId, score: crew.score, standby: !!cmd.standby });
      break;
    }
    case 'project': {
      let clock = cmd.project && crew.clocks[cmd.project];
      if (!clock) {
        const id = `k${crew.next++}`;
        clock = crew.clocks[id] = { id, name: String(cmd.name || cmd.project || 'A project').slice(0, 60), size: clamp(Math.round(Number(cmd.size) || ctx.crew.n.project_size), 1, 64), ticks: 0, owner: pcId };
      }
      if (clock.ticks >= clock.size) fail('done', 'That project is finished');
      line.project = clock.id;
      line.projectName = clock.name;
      line.amount = act.ladder[lv];
      clock.ticks = Math.min(clock.size, clock.ticks + line.amount);
      line.at = clock.ticks;
      line.of = clock.size;
      line.done = clock.ticks >= clock.size;
      break;
    }
    case 'recover': {
      line.amount = act.ladder[lv];
      line.healed = heal(state, ctx, pc, line.amount);
      line.healing = pc.healing;
      break;
    }
    case 'heat': {
      line.amount = act.ladder[lv];
      line.cleared = -addStore(state, R.heat, -line.amount, 'crew:reduce');
      break;
    }
    case 'train': {
      const track = XP_TRACKS.includes(cmd.track) ? cmd.track : fail('track', 'Insight, prowess, resolve or playbook?');
      if (pc.trained.includes(track)) fail('trained', 'That xp track was trained already this downtime');
      const room = workingRooms(state, ctx).find((f) => facDef(ctx, f).crew.train === track);
      line.track = track;
      line.amount = 1 + (room ? 1 : 0);
      line.room = room ? room.type : null;
      pc.xp[track] += line.amount;
      pc.trained.push(track);
      break;
    }
    case 'vice': {
      const clear = line.result;
      line.had = pc.stress;
      pc.stress = Math.max(0, pc.stress - clear);
      line.amount = Math.min(clear, line.had);
      pc.indulged = true;
      if (clear > line.had) {
        line.over = true;
        const id = `e${crew.next++}`;
        crew.pending.push({ id, kind: 'overindulge', pc: pcId, options: OVERINDULGE.slice() });
      }
      break;
    }
    case 'cohort': {
      const k = crew.cohorts.find((x) => x.id === cmd.cohort) || fail('cohort', 'Which cohort?');
      if (!(k.harm > 0 && k.harm < 4)) fail('cohort', 'That cohort is not hurt (or cannot recover)');
      k.harm -= 1;
      line.cohort = k.id;
      line.cohortName = k.name || '';
      line.harm = k.harm;
      break;
    }
  }
  pc.used += 1;
  crew.done.push({ id: line.id, pc: pcId, act: act.id, kind: act.kind, level: line.level || null, base: lv, amount: line.amount ?? null, quality: line.quality ?? null, project: line.project || null, bumps: 0 });
  say(line);
}

/** Fills the healing clock; a full clock eases each harm one level (the rest rolls over). */
function heal(state, ctx, pc, ticks) {
  const size = ctx.crew.n.healing_clock;
  pc.healing += ticks;
  let n = 0;
  while (pc.healing >= size && size > 0) {
    pc.healing -= size;
    pc.harm = pc.harm.map((h) => ({ ...h, level: h.level - 1 })).filter((h) => h.level > 0);
    n++;
  }
  return n;
}

/** Spends coin after a roll: the result one level better (an asset beyond critical: 2 coin a Tier). */
function improve(state, ctx, cmd, by, say) {
  const crew = state.crew;
  if (crew.phase !== 'downtime') fail('phase', 'Only during the downtime of the roll');
  const d = crew.done.find((x) => x.id === cmd.id) || fail('noroll', 'No such roll in this downtime');
  if (by !== DM && by !== d.pc) fail('owner', 'Only for your own scoundrel');
  const act = ctx.crew.activities.find((a) => a.id === d.act);
  if (!['asset', 'project', 'recover', 'heat'].includes(act.kind)) fail('kind', 'Coin does not change that roll');
  const lv = d.base + d.bumps;
  const beyond = lv >= 3;
  if (beyond && act.kind !== 'asset') fail('max', 'It is a critical already');
  const coin = beyond ? ctx.crew.n.asset_coin : 1;
  payCoin(state, ctx, d.pc, coin, 'crew:improve');
  d.bumps += 1;
  const pc = pcOf(state, d.pc);
  const line = { t: 'crewImprove', pc: d.pc, act: act.id, kind: act.kind, name: lineName(act), coin, level: LEVELS[Math.min(3, lv + 1)], by };
  if (act.kind === 'asset') {
    const a = crew.assets.find((x) => x.id === d.id);
    d.quality += beyond ? 1 : act.ladder[lv + 1] - act.ladder[lv];
    line.quality = d.quality;
    if (a) a.quality = d.quality;
    else crew.assets.push({ id: d.id, name: '', quality: d.quality, pc: d.pc, score: crew.score });
  } else {
    const more = act.ladder[Math.min(3, lv + 1)] - act.ladder[lv];
    line.amount = more;
    if (act.kind === 'project') { const k = crew.clocks[d.project]; if (k) { k.ticks = Math.min(k.size, k.ticks + more); line.at = k.ticks; line.of = k.size; line.projectName = k.name; } }
    if (act.kind === 'recover') { line.healed = heal(state, ctx, pc, more); line.healing = pc.healing; }
    if (act.kind === 'heat') line.cleared = -addStore(state, R.heat, -more, 'crew:reduce');
  }
  say(line);
}

// ---- Answering the crew's questions (an entanglement, an overindulgence)

function resolve(state, ctx, cmd, by, say) {
  const p = state.crew.pending.find((x) => x.id === cmd.id) || fail('nopending', 'That has been settled');
  if (p.kind === 'pick') {
    if (!p.options.includes(cmd.choice)) fail('choice', 'Not one of the two');
    state.crew.pending = state.crew.pending.filter((x) => x !== p);
    say({ t: 'crewPicked', trouble: cmd.choice, name: lineName(ctx.crew.troubles[cmd.choice]), by });
    openTrouble(state, ctx, cmd.choice, say);
    return;
  }
  if (p.kind === 'overindulge') {
    if (by !== DM && by !== p.pc) fail('owner', 'Only for your own scoundrel');
    if (!OVERINDULGE.includes(cmd.choice)) fail('choice', 'Attract trouble, brag, lost or tapped?');
    runOverindulge(state, ctx, p, cmd.choice, { by }, say);
    return;
  }
  const T = ctx.crew.troubles[p.trouble];
  const c = T.choices.find((x) => x.id === cmd.choice) || fail('choice', 'Not one of the choices');
  if (cmd.faction !== undefined && cmd.faction !== null) {
    if (!state.crew.factions.some((f) => f.id === cmd.faction)) fail('faction', 'No such faction');
    p.faction = cmd.faction;
  }
  if (cmd.pc && !state.characters.some((x) => x.id === cmd.pc)) fail('who', 'No such scoundrel');
  runChoice(state, ctx, p, c, { by, pc: cmd.pc || null }, say);
}

function runOverindulge(state, ctx, p, choice, { by = null, auto = false }, say) {
  state.crew.pending = state.crew.pending.filter((x) => x !== p);
  const pc = pcOf(state, p.pc);
  say({ t: 'crewOverindulge', pc: p.pc, choice, auto, by });
  if (choice === 'brag') addStore(state, R.heat, 2, 'crew:brag');
  if (choice === 'lost') pc.lost = state.crew.score + 1;
  if (choice === 'trouble' && ctx.crew.entanglements.length) entangle(state, ctx, say, 'vice');
  settle(state, ctx, say);
}

/** Does a choice (and, for a fortune roll, its band). */
function runChoice(state, ctx, p, c, { by = null, pc = null, auto = false }, say) {
  state.crew.pending = state.crew.pending.filter((x) => x !== p);
  const f = p.faction ? factionOf(state, ctx, p.faction) : null;
  const vars = { tier: f?.tier ?? 0, crew_tier: S(state, R.tier), wanted: S(state, R.wanted), heat: S(state, R.heat) };
  const line = { t: 'crewChoice', trouble: p.trouble, name: lineName(ctx.crew.troubles[p.trouble]), choice: c.id, label: words({ name: c.label, name_it: c.label_it }), faction: p.faction, auto, by };
  let effects = c.effects;
  if (c.fortune !== undefined) {
    const roll = fitdRoll(state, c.fortune);
    Object.assign(line, { faces: roll.faces, dice: roll.dice, level: roll.level });
    effects = { ...effects, ...(c[roll.level] || {}) };
  }
  say(line);
  applyEffects(state, ctx, effects, { faction: p.faction, pc, vars, key: `crew:trouble:${p.trouble}` }, say);
  settle(state, ctx, say);
}

function applyEffects(state, ctx, fx, { faction, pc, vars, key }, say) {
  const v = (k) => Math.round(evalExpr(fx[k], vars));
  const done = {};
  for (const [k, res] of [['coin', 'Coin'], ['rep', R.rep], ['heat', R.heat], ['wanted', R.wanted]]) if (fx[k]) { const d = addStore(state, res, v(k), key); if (d) done[k] = d; }
  if (fx.clear_heat) { const d = addStore(state, R.heat, -S(state, R.heat), key); if (d) done.heat = d; }
  if (fx.hold) { const d = v('hold'); if (d < 0) for (let i = 0; i < -d; i++) loseHold(state, ctx, say); else if (d > 0) state.stores[R.hold] = 1; }
  if (fx.claim && v('claim') < 0) loseClaim(state, ctx, say, faction);
  const f = faction ? state.crew.factions.find((x) => x.id === faction) : null;
  if (f && fx.status) { f.status = clamp(f.status + v('status'), -3, 3); done.status = v('status'); done.faction = f.id; }
  if (f && fx.war) { f.status = -3; done.war = f.id; }
  // Harm and stress fall on the scoundrel the answer names, else on one picked by the dice.
  if (fx.stress || fx.harm) {
    const who = pc || pickPc(state);
    if (who) {
      const rec = pcOf(state, who);
      if (fx.stress) { rec.stress += v('stress'); done.stress = v('stress'); }
      if (fx.harm) { rec.harm.push({ level: clamp(v('harm'), 1, 4), text: '' }); rec.healing = 0; done.harm = v('harm'); }
      done.pc = who;
    }
  }
  if (fx.cohort) {
    const k = state.crew.cohorts.filter((x) => x.harm < 4).sort(bySort)[0];
    if (k) { k.harm = clamp(k.harm + v('cohort'), 0, 4); done.cohort = k.id; }
  }
  if (Object.keys(done).length) say({ t: 'crewEffects', ...done });
  if (fx.note) say({ t: 'note', text: { en: fx.note, ...(fx.note_it ? { it: fx.note_it } : {}) } });
  if (fx.entangle && ctx.crew.entanglements.length) entangle(state, ctx, say, 'again');
}
const pickPc = (state) => {
  const who = state.characters.filter((c) => { const p = state.crew.pcs[c.id]; return !p || (!p.retired && !p.lost); }).map((c) => c.id);
  return who.length ? who[Math.floor(rand(state) * who.length)] : null;
};

// ---- Cohorts, scoundrels, factions, prison

function cohortCommand(state, ctx, cmd, by, say) {
  const crew = state.crew;
  const n = ctx.crew.n;
  if (cmd.add) {
    const kind = cmd.add.kind === 'expert' ? 'expert' : 'gang';
    if (kind === 'gang' && ctx.crew.cohortTypes.length && !ctx.crew.cohortTypes.some((x) => x.id === cmd.add.type)) fail('type', 'No such gang type');
    payBoxes(state, ctx, n.cohort_boxes, 'crew:cohort');
    const id = `h${crew.next++}`;
    crew.cohorts.push({ id, kind, type: String(cmd.add.type || '').slice(0, 40), name: String(cmd.add.name || '').slice(0, 40), harm: 0, edges: (cmd.add.edges || []).slice(0, 2), flaws: (cmd.add.flaws || []).slice(0, 2) });
    say({ t: 'crewCohort', op: 'add', id, kind, type: cmd.add.type || '', name: cmd.add.name || '', by });
    return;
  }
  const k = crew.cohorts.find((x) => x.id === cmd.id) || fail('cohort', 'No such cohort');
  if (cmd.replace) {
    if (k.harm < 4) fail('alive', 'Only a cohort that was destroyed is replaced');
    const coin = S(state, R.tier) + n.cohort_replace;
    payCoin(state, ctx, null, coin, 'crew:cohort');
    k.harm = 0;
    say({ t: 'crewCohort', op: 'replace', id: k.id, name: k.name, coin, by });
    return;
  }
  if (cmd.harm !== undefined) {
    if (by !== DM) fail('dm', 'Only the Dungeon Master can do that');
    k.harm = clamp(Math.round(Number(cmd.harm)), 0, 4);
    say({ t: 'crewCohort', op: 'harm', id: k.id, name: k.name, harm: k.harm, by });
    return;
  }
  if (cmd.remove) {
    crew.cohorts = crew.cohorts.filter((x) => x !== k);
    say({ t: 'crewCohort', op: 'remove', id: k.id, name: k.name, by });
    return;
  }
  fail('args', 'Add, replace, harm or remove?');
}

function pcCommand(state, ctx, cmd, by, say) {
  const id = cmd.pc;
  if (!state.characters.some((c) => c.id === id)) fail('who', 'No such scoundrel');
  if (by !== DM && by !== id) fail('owner', 'Only your own scoundrel');
  const pc = pcOf(state, id);
  const line = { t: 'crewPc', pc: id, by };
  if (cmd.stress) { pc.stress = Math.max(0, pc.stress + Math.round(Number(cmd.stress))); line.stress = Math.round(Number(cmd.stress)); }
  if (cmd.harm) { pc.harm.push({ level: clamp(Math.round(Number(cmd.harm.level)), 1, 4), text: String(cmd.harm.text || '').slice(0, 60) }); pc.healing = 0; line.harm = cmd.harm.level; }
  if (cmd.heal !== undefined) { pc.harm.splice(Number(cmd.heal), 1); line.healed = true; }
  if (cmd.condition) {
    if (!ctx.crew.traumas.includes(cmd.condition)) fail('condition', 'No such trauma condition');
    if (pc.conditions.length >= pc.trauma) fail('condition', 'One condition for each trauma');
    pc.conditions.push(cmd.condition);
    line.condition = cmd.condition;
  }
  if (cmd.stash) {
    // Coin into the stash (or out of it: two stash for one coin).
    const n = Math.round(Number(cmd.stash));
    if (n > 0) { if (pc.coin < n) fail('cost', 'Not that much coin'); pc.coin -= n; pc.stash += n; }
    else { const take = -n; if (pc.stash < take * 2) fail('cost', 'Not enough in the stash'); pc.stash -= take * 2; pc.coin += take; }
    line.stash = n;
  }
  if (cmd.give) {
    // Coin from the scoundrel to the crew's vault.
    const n = Math.round(Number(cmd.give));
    if (!(n > 0) || pc.coin < n) fail('cost', 'Not that much coin');
    pc.coin -= n;
    addStore(state, 'Coin', n, 'crew:give');
    line.give = n;
  }
  if (cmd.vice !== undefined) pc.vice = String(cmd.vice).slice(0, 60);
  if (by === DM && cmd.xp) for (const [k, v] of Object.entries(cmd.xp)) if (XP_TRACKS.includes(k)) pc.xp[k] = Math.max(0, pc.xp[k] + Math.round(Number(v)));
  if (Object.keys(line).length > 3) say(line);
}

function factionCommand(state, ctx, cmd, say) {
  const crew = state.crew;
  if (cmd.add) {
    const id = `x${crew.next++}`;
    crew.factions.push({ id, name: String(cmd.add.name || 'A faction').slice(0, 40), tier: clamp(Math.round(Number(cmd.add.tier) || 0), 0, 6), hold: cmd.add.hold === 0 ? 0 : 1, status: clamp(Math.round(Number(cmd.add.status) || 0), -3, 3), watch: false, clock: null });
    say({ t: 'crewFaction', id, name: { en: cmd.add.name || 'A faction' }, op: 'add' });
    return;
  }
  const f = crew.factions.find((x) => x.id === cmd.id) || fail('faction', 'No such faction');
  const name = lineName(factionOf(state, ctx, f.id));
  if (cmd.remove) { crew.factions = crew.factions.filter((x) => x !== f); say({ t: 'crewFaction', id: f.id, name, op: 'remove' }); return; }
  const was = f.status;
  if (cmd.status !== undefined) f.status = clamp(Math.round(Number(cmd.status)), -3, 3);
  if (cmd.tier !== undefined) f.tier = clamp(Math.round(Number(cmd.tier)), 0, 6);
  if (cmd.hold !== undefined) f.hold = cmd.hold ? 1 : 0;
  if (cmd.watch !== undefined) f.watch = !!cmd.watch;
  if (cmd.clock !== undefined) f.clock = cmd.clock ? { name: String(cmd.clock.name || '').slice(0, 60), size: clamp(Math.round(Number(cmd.clock.size) || 8), 1, 64), ticks: clamp(Math.round(Number(cmd.clock.ticks) || 0), 0, 64), kind: ['raid', 'claim', 'grow', 'other'].includes(cmd.clock.kind) ? cmd.clock.kind : 'other' } : null;
  if (cmd.name) f.name = String(cmd.name).slice(0, 40);
  say({ t: 'crewFaction', id: f.id, name, op: 'set', status: f.status, was, tier: f.tier, war: f.status <= -3 });
}

function incarcerate(state, ctx, cmd, say) {
  // Someone goes to prison for the crew: the wanted level drops by one and heat clears; the crew's
  // Tier says how the time inside goes.
  const who = cmd.pc && state.characters.some((c) => c.id === cmd.pc) ? cmd.pc : null;
  const roll = fitdRoll(state, effective(state, ctx).tier);
  const line = { t: 'crewPrison', pc: who, who: who ? null : String(cmd.who || '').slice(0, 40), faces: roll.faces, dice: roll.dice, level: roll.level, wanted: S(state, R.wanted) };
  addStore(state, R.wanted, -1, 'crew:prison');
  addStore(state, R.heat, -S(state, R.heat), 'crew:prison');
  if (roll.level === 'critical') { addStore(state, R.rep, 3, 'crew:prison'); state.crew.prison += 1; }
  if (roll.level === 'full') state.crew.prison += 1;
  if (roll.level === 'poor' && who) { pcOf(state, who).trauma += 1; line.trauma = true; }
  say(line);
  settle(state, ctx, say);
}

// ---------------------------------------------------------------------------------------------
// A rival's attack on the lair

/**
 * A faction attacks the lair. Each side makes a fortune roll, the Forged in the Dark way when two
 * parties are directly opposed, and their results are compared. The raiders roll their Tier, and a
 * die more if their gang outscales the crew's; the crew rolls its Tier (its quality), and a die for
 * each level of a secure lair, for quarters (the crew sleeps at home), for a gang cohort fit to
 * fight; hidden lairs take a die from the raiders; a weak hold costs the crew a die. Every part is
 * in the log line. Returns log lines.
 */
export function crewAttack(state, ctx, factionId = null) {
  const lines = [];
  const say = (...ls) => lines.push(...ls);
  const A = ctx.crew.attack;
  const crew = state.crew;
  let f = factionId ? crew.factions.find((x) => x.id === factionId) : null;
  if (!f) f = crew.factions.slice().sort((a, b) => a.status - b.status || bySort(a, b))[0] || { id: null, tier: S(state, R.tier), hold: 1, status: -2 };
  const fname = f.id ? lineName(factionOf(state, ctx, f.id)) : { en: 'Raiders', it: 'Predoni' };
  if (!ctx.toggles.attacks) return [{ t: 'attacksOff', id: 'crew', label: fname }];
  const eff = effective(state, ctx);
  const gangs = crew.cohorts.filter((k) => k.kind === 'gang' && k.harm < 3);
  const scaleBonus = claimsHeld(state, ctx).filter((c) => c.works).reduce((a, c) => a + Object.values(c.def.scale || {}).reduce((x, y) => x + Number(y), 0), 0);
  const crewScale = gangs.length ? eff.tier + scaleBonus : 0;
  const att = [{ why: 'tier', n: f.tier * A.tier }];
  const def = [{ why: 'tier', n: eff.tier * A.tier }];
  if (f.tier > crewScale && A.scale) att.push({ why: 'scale', n: A.scale });
  if (crewScale > f.tier && A.scale) def.push({ why: 'scale', n: A.scale });
  if (gangs.length && A.gang) def.push({ why: 'gang', n: A.gang });
  for (const r of workingRooms(state, ctx)) {
    const c = facDef(ctx, r).crew;
    if (c.secure) def.push({ why: 'secure', id: r.type, n: bySize(c.secure, sizeIndex(ctx, r)) * A.secure });
    if (c.quarters) def.push({ why: 'quarters', id: r.type, n: Number(c.quarters) * A.quarters });
    if (c.hidden) att.push({ why: 'hidden', id: r.type, n: -Number(c.hidden) * A.hidden });
  }
  if (!eff.hold && A.weak) def.push({ why: 'weak', n: -A.weak });
  const sum = (l) => Math.max(0, l.reduce((a, x) => a + x.n, 0));
  const ra = fitdRoll(state, sum(att));
  const rd = fitdRoll(state, sum(def));
  const diff = LEVELS.indexOf(rd.level) - LEVELS.indexOf(ra.level);
  const outcome = diff >= 1 ? 'routed' : diff === 0 ? 'held' : diff === -1 ? 'breached' : 'sacked';
  const line = { t: 'crewAttack', faction: f.id, name: fname, tier: f.tier, att, def, ra: { faces: ra.faces, dice: ra.dice, level: ra.level }, rd: { faces: rd.faces, dice: rd.dice, level: rd.level }, outcome, losses: {} };
  say(line);
  const hurt = (n) => { const k = gangs.sort(bySort)[0] || crew.cohorts.filter((x) => x.harm < 4).sort(bySort)[0]; if (k) { k.harm = clamp(k.harm + n, 0, 4); line.losses.cohort = k.id; line.losses.cohortHarm = k.harm; } return !!k; };
  const damage = (n) => {
    const pool = Object.values(state.facilities).filter((x) => isReady(x) && !facDef(ctx, x).start).sort(bySort);
    const out = [];
    for (let i = 0; i < n && pool.length; i++) { const x = pool.splice(Math.floor(rand(state) * pool.length), 1)[0]; x.status = 'damaged'; out.push(x.type); }
    if (out.length) line.losses.damaged = out;
  };
  const plunder = (k) => {
    const vault = Object.values(state.facilities).some((x) => isReady(x) && facDef(ctx, x)?.crew?.vault);
    let n = k * Math.max(1, f.tier);
    if (vault) n = Math.floor(n / 2);
    const d = -addStore(state, 'Coin', -n, 'crew:raid');
    if (d) line.losses.coin = d;
    line.losses.vault = vault;
  };
  if (outcome === 'held') { if (!hurt(1)) damage(1); }
  if (outcome === 'breached') { damage(1); hurt(1); plunder(1); }
  if (outcome === 'sacked') { damage(2); hurt(2); plunder(2); loseClaim(state, ctx, say, f.id); }
  state.flags.lastAttack = { turn: state.turn, id: 'crew', outcome };
  settle(state, ctx, say);
  return lines;
}

// ---------------------------------------------------------------------------------------------
// The lair's rooms

/** May a lair room be built (a room that houses a claim needs the claim)? null, or { ok: false, why }. */
export function crewBuildCheck(state, ctx, def) {
  const c = def.crew;
  if (!c?.claim) return null;
  if (!state.crew.claims.includes(c.claim)) return { ok: false, why: 'claim', claim: c.claim };
  if (Object.values(state.facilities).some((f) => facDef(ctx, f)?.crew?.claim === c.claim)) return { ok: false, why: 'unique' };
  return null;
}

// ---------------------------------------------------------------------------------------------
// Reports for a Tabula table (integrations/openbastion.md in openfantasymap/table-protocol)

/** The crew's table tracks as the `blades` model names them: heat, wanted, rep, tier, hold. */
export function tableTracks(state) {
  return { heat: S(state, R.heat), wanted: S(state, R.wanted), rep: S(state, R.rep), tier: S(state, R.tier), hold: S(state, R.hold) >= 1 ? 1 : 0 };
}

/** Each scoundrel's canonical values (the `blades` model's tracks, coin, stash, conditions, xp). */
export function characterValues(state) {
  const out = {};
  const harmId = ['', 'harm-lesser', 'harm-moderate', 'harm-severe', 'harm-fatal'];
  for (const c of state.characters) {
    const p = pcRead(state, c.id);
    out[c.id] = {
      tracks: { stress: p.stress, trauma: p.trauma, healing: p.healing },
      currencies: { coin: p.coin },
      stash: { coin: p.stash },
      conditions: [...p.harm.map((h) => ({ id: harmId[h.level], label: h.text || '' })), ...p.conditions.map((x) => ({ id: `trauma-${x}` }))],
      experience: { tracks: { insight: p.xp.insight, prowess: p.xp.prowess, resolve: p.xp.resolve }, playbook: p.xp.playbook },
    };
  }
  return out;
}
