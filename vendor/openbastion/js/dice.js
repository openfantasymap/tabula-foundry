// Dice in bastion scripts: `2d6`, `1d4+1`, `-2d6*5`, `1d2-1`, or a plain number. Rolled with the
// bastion's own seeded generator (js/glassbox/rng.js), so every roll is the same on every client
// and in every replay.
import { rand } from './glassbox/rng.js';

const DICE = /^([+-])?(\d+)d(\d+)([+-]\d+)?(?:\*(\d+(?:\.\d+)?))?$/;
const NUM = /^[+-]?(\d+\.?\d*|\.\d+)$/;

/** Parses an amount; returns { n, d, k, mul, sign } for dice, { value } for a number, or null. */
export function parseAmount(text) {
  const t = String(text).trim();
  if (NUM.test(t)) return { value: Number(t) };
  const m = DICE.exec(t);
  if (!m) return null;
  const n = Number(m[2]);
  const d = Number(m[3]);
  if (n < 1 || n > 100 || d < 1 || d > 1000) return null;
  return { sign: m[1] === '-' ? -1 : 1, n, d, k: m[4] ? Number(m[4]) : 0, mul: m[5] ? Number(m[5]) : 1, text: t };
}

/** Rolls a parsed amount with the state's generator (`st.rng`). Never below 0 before the sign. */
export function roll(st, a) {
  if (!a) return 0;
  if ('value' in a) return a.value;
  let s = 0;
  for (let i = 0; i < a.n; i++) s += 1 + Math.floor(rand(st) * a.d);
  return a.sign * Math.max(0, s + a.k) * a.mul;
}

/** The average of an amount, for previews and for the balance bot. */
export function average(a) {
  if (!a) return 0;
  if ('value' in a) return a.value;
  return a.sign * Math.max(0, (a.n * (a.d + 1)) / 2 + a.k) * a.mul;
}

/** One die, 1..d. */
export const die = (st, d) => 1 + Math.floor(rand(st) * d);
