// The party's bastions (OpenBastion holdings, engine `openbastion/1`) as the writer sees them: each
// is the replay of the party log with OpenBastion's own engine and rules, vendored from
// openfantasymap/openbastion (vendor/openbastion, tools/vendor.mjs): the same fold
// (js/replay.js) OpenBastion runs, so the bastion here is the master's, and the fingerprint of
// every report is checked. The writer publishes what the Bastion view shows (no secrets: holding
// entries are the table's) in the world's view; every client draws the floor plans of a
// one-building bastion from it with OpenBastion's own storey renderer (js/storeyplan.js).
//
// What the GM and the players do here becomes entries the holding processes:
//   the GM's "Give an order"   → holding.order {op: 'order', fid, order, option?} (commit)
//   the GM's "A score happened" (a crew's lair) → holding.order {op: 'score', …} (commit), and
//                                the table's time.advance of one score, if the model counts them
//   a Foundry player's order   → held for the GM (Pending), then committed by the GM's client as
//                                the player's character (`order.by`)
import { BastionReplay, ENGINE } from '../vendor/openbastion/js/replay.js';
import { readShipped, readAlternatives, loadPackages, compileRules, packageId } from '../vendor/openbastion/js/package.js';
import { storeyPlan, storeysOf, planBounds, storeyName } from '../vendor/openbastion/js/storeyplan.js';
import { lineText, resName } from '../vendor/openbastion/js/text.js';
import { facDef, staffAt, staffRoom, turnDays, seasonOf, DM } from '../vendor/openbastion/js/engine.js';
import { R, repNeeded, vaultCap, effective, scorePreview, NUMBERS } from '../vendor/openbastion/js/crew.js';
import { setLang, t as obT, tr, num } from '../vendor/openbastion/js/i18n.js';

export { ENGINE, DM };
const S = (state, id) => state.stores[id] || 0;
const TIERS = ['0', 'I', 'II', 'III', 'IV', 'V', 'VI'];

/** OpenBastion's words in the world's language (it has English and Italian). */
export function useLanguage(lang) { setLang(lang === 'it' ? 'it' : 'en'); }

/**
 * OpenBastion's rules, read with `read(path)` (paths under vendor/openbastion): its own packages
 * and the shipped alternatives (Crew and Lair). Returns `ctxFor(state, rules)` for BastionReplay.
 */
export async function loadRules(read) {
  const schema = JSON.parse(await read('rules/schema/package.schema.json'));
  const shipped = await readShipped(read, 'rules');
  const alts = await readAlternatives(read, 'rules');
  const sets = new Map();
  const setFor = (rules) => {
    const named = alts.filter((a) => (rules?.packages || []).some((p) => p.origin === 'shipped' && p.id === packageId(a)));
    const k = named.map(packageId).join(',');
    if (!sets.has(k)) sets.set(k, loadPackages([...shipped, ...named], schema));
    return sets.get(k);
  };
  const ctxs = new Map();
  return (state, rules = null) => {
    const set = setFor(rules || state.rules);
    const k = JSON.stringify([set.hash, state.settings.preset, state.settings.toggles, state.settings.params]);
    if (!ctxs.has(k)) ctxs.set(k, compileRules(set, state.settings));
    return ctxs.get(k);
  };
}

/** Every openbastion/1 holding of the party, each its own replay, folded entry by entry. */
export class Bastions {
  /** `model()`: the table's model; `seats()`: its seats; `ctxFor`: from loadRules (null: off). */
  constructor({ model, seats, ctxFor }) {
    Object.assign(this, { model, seats, ctxFor });
    this.replays = new Map();
    this.entries = [];
    this.notices = [];
  }

  reset() { this.replays = new Map(); this.entries = []; }

  /** One entry of the log, in order. */
  take(e) {
    this.entries.push(e);
    if (!this.ctxFor) return;
    for (const r of this.replays.values()) r.fold(e);
    const h = e.body?.holding;
    if (e.type === 'holding.attach' && e.mode !== 'propose' && h?.engine === ENGINE && !this.replays.has(h.id)) {
      const r = new BastionReplay({ model: this.model(), ctxFor: this.ctxFor, seats: () => this.seats(), holding: h.id, onNotice: (n) => this.notices.push({ holding: h.id, ...n }) });
      for (const x of this.entries) r.fold(x);
      this.replays.set(h.id, r);
    }
  }

  get(id) { return this.replays.get(id) || null; }
  list() { return [...this.replays.values()].filter((r) => r.state); }

  /** Would `order` (an OpenBastion command) run on holding `id`, by `by`? */
  trial(id, order, by = DM) {
    const r = this.get(id);
    return r ? r.trial(order, by) : { ok: false, why: 'no such bastion' };
  }

  /** A facility's name and an order's, in words (for the Pending list and the history). */
  orderText(id, order) {
    const r = this.get(id);
    const ctx = r?.ctx();
    if (!r || !ctx || !order) return order?.op || '';
    if (order.op === 'order') {
      const f = r.state.facilities[order.fid];
      const def = f && facDef(ctx, f);
      return `${def ? tr(def) : order.fid} → ${order.order ? tr(def?.orders?.[order.order]) || order.order : '—'}`;
    }
    if (order.op === 'score') return `score: ${order.outcome || 'success'}`;
    return [order.op, order.type || order.order || order.act || ''].filter(Boolean).join(' ');
  }

  /** What every client's Bastion view shows: one summary per bastion (published in the view). */
  view({ names = {}, openUrl = () => '' } = {}) {
    return this.list().map((r) => summary(r, { names, openUrl }));
  }
}

const statusText = (f) => (f.status === 'building' || f.status === 'repairing' ? obT(`status_${f.status}`, { n: f.left }) : obT(`status_${f.status}`));

/** One bastion, for the view: plain data (it goes into a world setting). */
export function summary(r, { names = {}, openUrl = () => '' } = {}) {
  const st = r.state;
  const ctx = r.ctx();
  const crew = !!st.crew;
  const charName = (id) => (id === DM ? '' : names.character?.(id) || st.characters.find((c) => c.id === id)?.name || id || '');
  const facilities = Object.values(st.facilities).sort((a, b) => Number(a.id.slice(1)) - Number(b.id.slice(1))).map((f) => {
    const def = facDef(ctx, f) || {};
    const room = staffRoom(st, ctx, f);
    const at = staffAt(st, f.id);
    const hirelings = ['skilled', 'untrained'].filter((k) => room[k]).map((k) => `${at.filter((s) => s.role === k).length}/${room[k]} ${obT(k)}`).join(', ');
    const orders = Object.entries(def.orders || {}).map(([id, o]) => ({ id, name: tr(o) || id, options: (o.outcomes || []).map((x) => ({ id: x.id, name: tr(x) || x.id })) }));
    const where = f.at?.[0]?.startsWith('r:') ? st.plan?.rooms?.[Number(f.at[0].slice(2))] : null;
    return {
      id: f.id, type: f.type, name: tr(def) || f.type, owner: f.owner || null, ownerName: charName(f.owner),
      status: f.status, statusText: statusText(f), ready: f.status === 'ready',
      order: f.order || null, orderText: f.order ? tr(def.orders?.[f.order]) || f.order : '', left: f.task?.left ?? null,
      hirelings, staff: at.length, orders,
      where: where ? `${where.name ? `${where.name}, ` : ''}${storeyName(where.s, obLang())}` : '',
    };
  });
  const stores = Object.values(ctx.cat.resources)
    .filter((x) => x.scope === 'global' && !x.id.includes('Switch') && !x.id.startsWith('Labour') && !x.id.startsWith('Crew.') && !(crew && x.id === 'Coin') && ((st.stores[x.id] || 0) >= 0.05 || x.id === 'Coin'))
    .map((x) => ({ id: x.id, name: resName(ctx, x.id), n: num(st.stores[x.id] || 0) }));
  const rep = r.lastReport();
  const out = {
    id: r.holding, name: st.name, type: crew ? 'lair' : 'bastion', engine: ENGINE,
    rules: ctx.packages.map((p) => tr(p) || p.id).join(', '),
    site: st.site === 'building' ? 'building' : 'countryside', style: st.plan?.style || '',
    day: st.day, turn: st.turn,
    // As OpenBastion's own header says it (the turn under way, counted from one).
    when: crew ? crewWhen(st) : `${obT('day', { n: st.day })} · ${obT('turn', { n: st.turn + 1 })} · ${obT(`season_${seasonOf(st, ctx)}`)} · ${obT('nextTurn', { n: (Math.floor(st.day / turnDays(st, ctx)) + 1) * turnDays(st, ctx) })}`,
    facilities,
    stores,
    characters: st.characters.map((c) => ({ id: c.id, name: c.name })),
    report: rep ? { tick: rep.tick, matches: rep.matches, notes: (rep.notes || []).slice(-12), at: rep.entry.auth?.at || '' } : null,
    fingerprint: r.fingerprint(),
    lines: st.log.slice(-6).reverse().flatMap((x) => x.lines.map((l) => lineText(l, st, ctx))).filter((x) => x && !/^[a-z]+[A-Z]/.test(x)).slice(0, 12),
    url: openUrl(r.holding),
  };
  if (crew) {
    const n = ctx.crew.n;
    const eff = effective(st, ctx);
    out.crew = {
      tier: TIERS[eff.tier] || String(eff.tier), hold: eff.hold ? 'strong' : 'weak', strong: !!eff.hold, war: !!eff.war,
      rep: S(st, R.rep), repNeed: repNeeded(st, ctx), heat: S(st, R.heat), heatTrack: n.heat_track,
      wanted: S(st, R.wanted), wantedMax: n.wanted_max, coin: Math.floor(S(st, 'Coin')), vault: vaultCap(st, ctx),
      score: st.crew.score, phase: st.crew.phase, xp: S(st, R.xp), xpTrack: n.crew_xp_track,
    };
  }
  if (st.site === 'building' && st.plan) {
    // What the floor plans need: the blueprint, and each room's facility with its name.
    out.plan = { plan: st.plan, facilities: Object.fromEntries(facilities.map((f) => [f.id, { id: f.id, type: f.type, status: f.status, at: st.facilities[f.id].at, name: f.name }])) };
  }
  return out;
}

const obLang = () => (obT('day', { n: 1 }).startsWith('Giorno') ? 'it' : 'en');

function crewWhen(st) {
  const c = st.crew;
  const it = obLang() === 'it';
  if (c.phase === 'downtime') return it ? `Pausa dopo il colpo ${c.score}` : `Downtime after score ${c.score}`;
  if (c.score) return it ? `Gioco libero · ${c.score} colpi finora` : `Free play · ${c.score} score${c.score === 1 ? '' : 's'} so far`;
  return it ? 'Gioco libero · prima del primo colpo' : 'Free play · before the first score';
}

/**
 * The floor plans of a one-building bastion from its published summary: one SVG (as a data URL,
 * to show as an image) per storey, all at one scale, rooms named by their facilities.
 */
export function floorPlans(b, lang = 'en') {
  if (!b?.plan?.plan) return [];
  const { plan, facilities } = b.plan;
  const state = { plan, facilities };
  const bounds = planBounds(plan);
  const nameOf = (room, f) => (f ? f.name : room.name || '');
  return storeysOf(plan).map((s) => {
    const svg = storeyPlan(state, null, s, { bounds, nameOf, width: 480, height: 320 });
    return { storey: s, label: storeyName(s, lang), src: `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}` };
  });
}

/** The score dialog's preview: what a score will bring the crew (rep, coin, heat). */
export function scoreText(r, cmd) {
  const p = scorePreview(r.state, r.ctx(), cmd);
  if (cmd.outcome === 'none') return 'No payoff, no heat: just downtime.';
  return `${cmd.outcome === 'failure' ? 'No payoff. ' : `Rep +${p.rep}, coin +${p.coin}. `}Heat +${p.heat}.`;
}

/** The numbers a crew uses (for the score dialog's choices). */
export const CREW_NUMBERS = NUMBERS;
