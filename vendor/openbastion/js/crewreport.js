// (Was js/tabula.js on the blades-ruleset branch; renamed when merged with the Tabula client.)
// Reports for a Tabula table (openfantasymap/table-protocol, integrations/openbastion.md): what a
// bastion, or a crew's lair, tells the table after time passes. Pure functions of the state; the
// page (or a bridge) appends them to the party's log as `holding.report` (and, for a crew, an
// `event.raise` for the table tracks of the `blades` model, and the scoundrels' canonical values
// for their sheets).
import { fingerprint } from './engine.js';
import { lineText } from './text.js';
import { tableTracks, characterValues } from './crew.js';
import { getLang, setLang } from './i18n.js';

const clean = (stores) => Object.fromEntries(Object.entries(stores).filter(([k, v]) => !k.includes('.Switch.') && Number.isFinite(v)).map(([k, v]) => [k, Math.round(v * 1e6) / 1e6]));

/**
 * The body of a `holding.report`: { holding, through, tick, fingerprint, stores, delta, notes }.
 * `since`: the previous report's mark (reportMark: its stores and how many turn entries there were),
 * or nothing (the first report: every store is its change). A crew's lair ticks by downtime
 * (its turns), a bastion by day. Notes are the turns' lines in English words, at most 32.
 */
export function holdingReport(state, ctx, { holding, through, since = null } = {}) {
  const stores = clean(state.stores);
  const before = since?.stores || {};
  const delta = {};
  for (const k of new Set([...Object.keys(stores), ...Object.keys(before)])) {
    const d = Math.round(((stores[k] || 0) - (before[k] || 0)) * 1e6) / 1e6;
    if (d) delta[k] = d;
  }
  const lang = getLang();
  setLang('en');
  const entries = state.log.slice(since?.log ?? 0);
  const notes = entries.flatMap((e) => [...(e.actions || []), ...e.lines]).map((l) => lineText(l, state, ctx)).filter((x) => x && !/^[a-z]+[A-Z]/.test(x)).map((x) => x.slice(0, 500));
  setLang(lang);
  return {
    holding, through, tick: ctx.crew ? state.turn : state.day, fingerprint: fingerprint(state), stores, delta,
    ...(notes.length ? { notes: notes.slice(-32) } : {}),
  };
}

/** What the next report needs to know of this one. */
export const reportMark = (state) => ({ stores: clean(state.stores), log: state.log.length, tracks: state.crew ? tableTracks(state) : null });

/**
 * For a crew: the `event.raise` body that moves the table's tracks (heat, wanted, rep, tier, hold)
 * by what changed since `mark`, or null if nothing did.
 */
export function trackRaise(state, mark) {
  if (!state.crew) return null;
  const now = tableTracks(state);
  const tracks = {};
  for (const [k, v] of Object.entries(now)) { const d = v - (mark?.tracks?.[k] ?? 0); if (d) tracks[k] = d; }
  if (!Object.keys(tracks).length) return null;
  return { event: 'heat', target: { party: true }, tracks, text: Object.entries(tracks).map(([k, d]) => `${k} ${d > 0 ? '+' : ''}${d}`).join(', ') };
}

/** For a crew: each scoundrel's canonical values (the `blades` model's), for their sheets. */
export const scoundrels = (state) => (state.crew ? characterValues(state) : {});
