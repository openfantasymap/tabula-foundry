// Rolls between Foundry and the table: the Foundry formula for a slot's dice, a Foundry roll as
// a roll.result body (SPEC §6), and which slot a system's own chat roll was. Pure logic.
import { rollSlot } from '../../vendor/aotm/slots.js';

const DICE = /^[0-9]{1,2}d[0-9]{1,3}([+-][0-9]{1,3})?$/;
const clamp = (n, a, b) => Math.max(a, Math.min(b, n));

/** The Foundry formula for rolling a slot with this number (its rating, bonus or target). */
export function formulaFor(dice, number) {
  const d = dice || '1d20+';
  let m;
  // Foundry keeps the highest (or, with no dice, the lowest of two), so its card shows the value.
  if ((m = /^pool:d(\d+)$/.exec(d))) return number > 0 ? `${Math.min(number, 12)}d${m[1]}kh` : `2d${m[1]}kl`;
  if ((m = /^(\d+)d(\d+)\+$/.exec(d))) return number ? `${m[1]}d${m[2]} ${number >= 0 ? '+' : '-'} ${Math.abs(number)}` : `${m[1]}d${m[2]}`;
  if ((m = /^(\d+)d(\d+)<=$/.exec(d))) return `${m[1]}d${m[2]}`;
  if (/^\d{1,2}d\d{1,3}$/.test(d)) return d;
  return '1d20';
}

/**
 * The dice results of a Foundry roll, in order: the active ones, or with `all` every die rolled
 * (a pool keeps one, but the table's reading needs them all).
 */
export function resultsOf(roll, { all = false } = {}) {
  const out = [];
  for (const term of roll?.dice || []) for (const r of term.results || []) if ((all || r.active !== false) && !r.rerolled && Number.isInteger(r.result)) out.push(r.result);
  return out;
}

/**
 * Judges a slot roll whose dice Foundry rolled (`results`, in the order the slot's dice take
 * them), with AOTM's rules for the table (rollSlot: pools, d20 against a DC with PF2e's
 * degrees, roll-under with levels, 2d20 successes). Returns rollSlot's outcome.
 */
export function judge(dice, number, dc, results, opts = {}) {
  const queue = results.slice();
  return rollSlot(number, dice, dc ?? undefined, (n) => (queue.length ? queue.shift() : n), opts);
}

/** The table's `roll` of an outcome: { mode: 'declared', dice, results, value, read, ... } (schema-safe). */
export function rollOf(o, fallbackDice = '1d20') {
  const dice = DICE.test(o.dice) ? o.dice : (DICE.test(fallbackDice) ? fallbackDice : '1d20');
  return {
    mode: 'declared', dice, results: o.results.slice(0, 99).map((x) => clamp(Math.trunc(x), 0, 100000)),
    value: Math.trunc(o.value), read: o.read,
    ...(o.target !== undefined ? { target: Math.trunc(o.target) } : {}),
    ...(o.critical !== undefined ? { critical: !!o.critical } : {}),
  };
}

/**
 * A Foundry roll that the module did not make (a system's own roll from a sheet) as a `roll`:
 * the first dice term's count and faces, the rest of the total as the modifier.
 */
export function freeRoll(roll) {
  const results = resultsOf(roll);
  const first = (roll?.dice || [])[0];
  const total = Math.round(Number(roll?.total) || 0);
  const sum = results.reduce((a, b) => a + b, 0);
  const mod = clamp(total - sum, -999, 999);
  const dice = first ? `${clamp(first.number || 1, 1, 99)}d${clamp(first.faces || 20, 1, 999)}${mod ? (mod > 0 ? `+${mod}` : `${mod}`) : ''}` : '1d20';
  return { roll: { mode: 'declared', dice: DICE.test(dice) ? dice : '1d20', results: results.slice(0, 99), value: total, read: 'sum' }, total };
}

/** Outcome of a free roll against a DC, or a pool's (Forged in the Dark) reading. */
export function freeOutcome(slotDice, results, total, dc) {
  if (/^pool:/.test(slotDice || '') && results.length) {
    const top = Math.max(...results);
    const sixes = results.filter((x) => x === 6).length;
    return sixes >= 2 ? 'critical' : top === 6 ? 'success' : top >= 4 ? 'partial' : 'failure';
  }
  if (dc === undefined || dc === null) return undefined;
  return total >= dc ? 'success' : 'failure';
}

/** The rollable whose label a chat roll's words name ("Hunt", "Wisdom save"): the longest match. */
export function slotByLabel(book, text) {
  if (!book || !text) return null;
  const hay = ` ${String(text).toLowerCase().replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ')} `;
  let best = null;
  for (const s of book.rollables) {
    const l = String(s.label || '').toLowerCase();
    if (!l) continue;
    const re = new RegExp(`[^a-z]${l.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}[^a-z]`);
    if (re.test(hay) && (!best || l.length > best.label.length)) best = s;
  }
  return best;
}

/** The rollable a slot path names (`system.skills.acr.total`). */
export const slotByPath = (book, path) => book?.rollables.find((s) => s.at?.foundry === path) || null;
