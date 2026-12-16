// Foundry actors as Tabula sheets: reading the named values of a sheet (the slot table of its
// system, SPEC §13.3), turning a change made in Foundry into canonical effects, and the table's
// effects into the updates Foundry makes to an actor. Pure logic: no Foundry globals here, so the
// tests run it in Node.
//
// A Foundry actor's raw sheet is its source data, `actor.toObject()` (what an export holds, and
// what the slot tables' `foundry` paths name). Effects are lowered on it by the vendored
// reference library (SPEC §12.4, the model or the slot table's writes), and the new sheet is
// compared with the old one to give the update: source fields only (Foundry derives the rest).
import { SlotBook } from '../../vendor/aotm/slots.js';
import { TABLES, SYSTEMS } from '../../vendor/slots/index.js';
import { MODELS } from '../../vendor/models/index.js';
import { groupOf, slugify } from '../../vendor/tabula/index.js';

const books = new Map();

/** The ruleset (AOTM's slug) whose slot table names a Foundry system, or null. */
export const rulesetOf = (systemId) => SYSTEMS[systemId] || null;

/** The slot book (slot table + the model it plays with) of a Foundry system, or null. */
export function bookFor(systemId) {
  const ruleset = rulesetOf(systemId);
  if (!ruleset) return null;
  if (!books.has(ruleset)) {
    const table = TABLES[ruleset];
    const base = table.tabula?.model ? MODELS[table.tabula.model] || null : null;
    books.set(ruleset, new SlotBook(table, base));
  }
  return books.get(ruleset);
}

/** The Tabula model id a party of this system plays with: the model's, or the derived `slots.<ruleset>`. */
export function modelIdOf(book) { return book.model.id; }

const keyOf = (id) => String(id).split('.')[1] || '';
const asNumber = (v) => { const n = typeof v === 'object' && v !== null ? Number(v.value) : Number(v); return Number.isFinite(n) ? n : 0; };

/** Whether a slot's conditions are Foundry status effects (`adapter.conditions === 'statuses'`). */
const statusSlot = (adapter, slot) => adapter?.conditions === 'statuses' && groupOf(slot.id) === 'conditions';

/** The status ids an actor's source effects carry (enabled ones). */
export function statusesOf(sheet) {
  const out = new Set();
  for (const e of sheet?.effects || []) if (!e.disabled) for (const s of e.statuses || []) out.add(s);
  return out;
}

/** The slots that change hands: everything but the rollables. */
export const valueSlots = (book) => book.slots.filter((s) => s.kind !== 'rollable');

/** Who decides a slot: the master (a player's change is a request) or the player. */
export const controlOf = (slot) => (slot?.control === 'player' ? 'player' : 'master');

/**
 * The named values of a sheet: slot id → a number (counters, tracks, numeric values), text,
 * a boolean (flags), or { name: qty } (the inventory).
 */
export function readSlots(book, sheet, adapter = null) {
  const out = {};
  const statuses = adapter?.conditions === 'statuses' ? statusesOf(sheet) : null;
  for (const slot of valueSlots(book)) {
    if (slot.kind === 'list') {
      if (slot.id !== 'inventory') continue;
      const list = book.read(sheet, slot);
      if (!Array.isArray(list)) continue;
      const m = {};
      for (const it of list) if (it?.name) m[it.name] = (m[it.name] || 0) + (Number.isFinite(Number(it.qty)) ? Number(it.qty) : 1);
      out[slot.id] = m;
    } else if (slot.kind === 'flag') {
      out[slot.id] = statusSlot(adapter, slot) ? statuses.has(keyOf(slot.id)) : !!book.read(sheet, slot);
    } else if (slot.kind === 'value' && slot.type === 'text') {
      out[slot.id] = book.read(sheet, slot) ?? '';
    } else {
      const v = book.read(sheet, slot);
      if (v === undefined) continue;
      out[slot.id] = asNumber(v);
    }
  }
  return out;
}

/** Whether a slot is a track that overflows into another (Blades' stress into trauma). */
function overflows(book, slot) {
  if (slot.overflow) return true;
  const t = (book.model.canonical?.tracks || []).find((x) => `tracks.${x.id}` === slot.id);
  return !!t?.overflow;
}

/**
 * The canonical effects that take a sheet from `before` to `after` (two readSlots), on
 * character `cid`. Numbers are adjusted by their difference, except tracks that overflow and
 * plain values, which are set (so the other side shows the same number); flags are conditions;
 * the inventory gives and takes items by name.
 */
export function diffSlots(book, before, after, cid) {
  const target = { character: cid };
  const fx = [];
  for (const slot of valueSlots(book)) {
    const a = before[slot.id];
    const b = after[slot.id];
    if (slot.kind === 'list') {
      if (!a || !b) continue;
      for (const name of [...new Set([...Object.keys(a), ...Object.keys(b)])].sort()) {
        const d = (b[name] || 0) - (a[name] || 0);
        if (!d) continue;
        const item = { kind: 'item', id: slugify(name), name, qty: Math.abs(d) };
        fx.push({ op: d > 0 ? 'item.add' : 'item.remove', target, item });
      }
    } else if (slot.kind === 'flag') {
      if (a === undefined || b === undefined || !!a === !!b) continue;
      fx.push({ op: b ? 'condition.add' : 'condition.remove', target, condition: keyOf(slot.id), ...(slot.label ? { label: slot.label } : {}) });
    } else if (slot.kind === 'value' && slot.type === 'text') {
      if (a === undefined || b === undefined || a === b) continue;
      fx.push({ op: 'set', target, field: slot.id, value: b });
    } else {
      if (a === undefined || b === undefined || a === b) continue;
      if (slot.kind === 'value' || overflows(book, slot)) fx.push({ op: 'set', target, field: slot.id, value: b });
      else fx.push({ op: 'adjust', target, field: slot.id, delta: b - a });
    }
  }
  return fx;
}

/** The slot an effect touches (for its control and its label). */
export function slotOfEffect(book, e) {
  if (e.field) return book.slot(e.field);
  if (e.condition) return book.slot(`conditions.${e.condition}`);
  if (/^item\./.test(e.op || '')) return book.slot('inventory');
  return undefined;
}

/**
 * Pairs what one character lost and another gained in the same moment into transfers
 * (SPEC §6 resource.transfer): an item taken from one and given to another (same name and
 * quantity), money paid by one to another (same currency and amount). `changes`:
 * [{ cid, effects }]. Returns { transfers: [{ from, to, items }], rest: [{ cid, effects }] }.
 */
export function pairTransfers(changes) {
  const pool = changes.map((c) => ({ cid: c.cid, effects: c.effects.slice() }));
  const transfers = [];
  const take = (x, i) => x.effects.splice(i, 1)[0];
  for (const giver of pool) {
    for (let i = 0; i < giver.effects.length; i++) {
      const e = giver.effects[i];
      let q = null;
      let match = null;
      if (e.op === 'item.remove') {
        q = { kind: 'item', id: e.item.id, name: e.item.name, qty: e.item.qty };
        match = (x) => x.op === 'item.add' && x.item.name === e.item.name && x.item.qty === e.item.qty;
      } else if (e.op === 'adjust' && groupOf(e.field) === 'currencies' && e.delta < 0) {
        q = { kind: 'currency', id: keyOf(e.field), qty: -e.delta };
        match = (x) => x.op === 'adjust' && x.field === e.field && x.delta === -e.delta;
      } else continue;
      for (const taker of pool) {
        if (taker === giver) continue;
        const j = taker.effects.findIndex(match);
        if (j < 0) continue;
        take(taker, j);
        take(giver, i);
        i -= 1;
        const t = transfers.find((x) => x.from === giver.cid && x.to === taker.cid);
        if (t) t.items.push(q); else transfers.push({ from: giver.cid, to: taker.cid, items: [q] });
        break;
      }
    }
  }
  return { transfers, rest: pool.filter((c) => c.effects.length) };
}

// ------------------------------------------------------------------------------- writing

const isObj = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

/** The leaves of `b` that differ from `a`, as Foundry's dotted update keys under `prefix`. */
export function flatChanges(a, b, prefix = '') {
  const out = {};
  if (same(a, b)) return out;
  if (!isObj(a) || !isObj(b)) { out[prefix] = b; return out; }
  for (const k of Object.keys(b)) {
    const p = prefix ? `${prefix}.${k}` : k;
    if (!(k in a)) out[p] = b[k];
    else Object.assign(out, flatChanges(a[k], b[k], p));
  }
  for (const k of Object.keys(a)) if (!(k in b)) out[`${prefix ? `${prefix}.` : ''}-=${k}`] = null;
  return out;
}

/**
 * What Foundry does to an actor to make canonical `effects` true: { update (dotted keys of the
 * actor's source), create (items), updateItems ([{_id, ...}]), deleteItems (ids), statuses
 * ([{id, active}]) }. Throws when the sheet cannot take them (not enough coin, a slot the format
 * cannot write): nothing is then done. `seed` makes new items' ids the same everywhere (the
 * causing entry's id).
 */
export function planFor(book, adapter, sheet, effects, seed = '') {
  const statuses = [];
  const rest = [];
  for (const e of effects) {
    const slot = e.condition ? book.slot(`conditions.${e.condition}`) : null;
    if ((e.op === 'condition.add' || e.op === 'condition.remove') && slot && statusSlot(adapter, slot)) statuses.push({ id: e.condition, active: e.op === 'condition.add' });
    else rest.push(e);
  }
  const plan = { update: {}, create: [], updateItems: [], deleteItems: [], statuses };
  if (!rest.length) return plan;
  const { sheet: next } = book.apply(sheet, rest, seed);
  plan.update = flatChanges(sheet.system || {}, next.system || {}, 'system');
  if (next.name !== sheet.name) plan.update.name = next.name;
  const before = new Map((sheet.items || []).map((i) => [i._id, i]));
  const after = new Map((next.items || []).map((i) => [i._id, i]));
  for (const [id, it] of after) {
    const old = before.get(id);
    if (!old) plan.create.push(it);
    else if (!same(old, it)) plan.updateItems.push({ _id: id, ...flatChanges(old, it) });
  }
  for (const id of before.keys()) if (!after.has(id)) plan.deleteItems.push(id);
  return plan;
}

/** Whether a plan changes nothing. */
export const emptyPlan = (p) => !Object.keys(p.update).length && !p.create.length && !p.updateItems.length && !p.deleteItems.length && !p.statuses.length;
