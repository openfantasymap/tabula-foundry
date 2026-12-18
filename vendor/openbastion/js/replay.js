// A bastion as the replay of a Tabula party log (openfantasymap/table-protocol, SPEC §14 and
// integrations/openbastion.md): the pure part of a table client, shared by every reader.
// OpenBastion's TabulaBastion (js/tabula.js) folds the log with it and then acts (reports,
// decisions, sheets); a reader that only shows the bastion (Tabula for Foundry VTT vendors this
// file with the engine) folds the same entries in the same order and gets the same bastion, whose
// fingerprint it checks against the master's reports.
//
//   holding.attach (engine openbastion/1)  the bastion is created: createBastion(init)
//   holding.order (committed, or accepted)  an OpenBastion command; a player's is by their seat's
//                                           character
//   time.advance                            the days that pass (a week is seven) run as
//                                           {op: 'advance', days}; a crew's lair at a Forged in
//                                           the Dark table runs one turn per `downtime` phase
//   resource.transfer from or to it         `take` (items) or Coin out; `deposit` in
//   holding.report                          the master's report: its fingerprint is checked
//
// After every advance the replay keeps what the master's report of it says (holdingReport,
// js/crewreport.js): the tick (a crew's lair ticks by turn), the fingerprint, the stores, their
// change and the turns' lines; for a crew also the table tracks that moved (trackRaise).
import { apply, createBastion, fingerprint, CommandError, DM, rulesRecord, turnDays } from './engine.js';
import { holdingReport, reportMark, trackRaise } from './crewreport.js';

export const ENGINE = 'openbastion/1';

/** The days a time.advance passes, by the model's calendar (a week is 7 days; a score, none). */
export function daysOf(model, body) {
  const units = model?.calendar?.units || [];
  const days = (unit, depth = 0) => {
    if (unit === 'day') return 1;
    const u = units.find((x) => x.id === unit);
    return u?.base && depth < 8 ? u.base.n * days(u.base.unit, depth + 1) : 0;
  };
  return (body.by || []).reduce((a, b) => a + (Number(b.n) || 0) * days(b.unit), 0);
}

/** The downtime phases a time.advance passes (Forged in the Dark tables: blades, scum-and-villainy). */
export const downtimesOf = (body) => (body.by || []).filter((b) => b.unit === 'downtime').reduce((a, b) => a + Math.max(0, Math.trunc(Number(b.n) || 0)), 0);

/** OpenBastion's item ids (`srd.potion-of-healing`) and Tabula's (`srd:potion-of-healing`). */
export const toTabula = (id) => id.replace(/^srd\./, 'srd:');
export const fromTabula = (id) => String(id).replace(/^srd:/, 'srd.');

export class BastionReplay {
  /**
   * `model`: the table's system model; `ctxFor(state, rules)`: compiled rules for a bastion (and
   * the rules record its attach names); `seats()`: the table's seats; `holding`: the id of the
   * holding to follow (else the first openbastion/1 holding attached); `onState(state)`: the
   * bastion was built; `onChange({cmd, lines})`: a command ran; `onNotice(n)`: something to tell.
   */
  constructor({ model, ctxFor, seats = () => [], holding = null, onState = () => {}, onChange = () => {}, onNotice = () => {} }) {
    Object.assign(this, { model, ctxFor, seats, onState, onChange, onNotice });
    this.want = holding;
    this.state = null;
    this.holding = null;
    this.attachEntry = null;
    this.rules = null;
    this.pending = new Map(); // open proposals this bastion cares about: id -> entry
    this.fps = new Map(); // advance id -> what its report says (holdingReport, and `tracks`)
    this.advances = []; // advance ids, in order
    this.reported = new Set();
    this.reports = []; // the master's reports, in order
    this.patched = new Set(); // entries a character.patch follows from
    this.raised = new Set(); // advances whose table tracks were raised (event.raise causes)
    this.transfers = []; // transfers from the bastion to characters
    this.orders = []; // committed and accepted orders: { id, by, order, ok, why? }
    this.lastStores = null;
    this.mark = null;
  }

  /** The compiled rules of the bastion (null before the attach). */
  ctx() { return this.state ? this.ctxFor(this.state, this.rules) : null; }

  characterOfSeat(seat) { return this.seats().find((s) => s.seat === seat)?.character?.id || null; }

  /** The last report of this bastion and whether this replay agrees with it. */
  lastReport() {
    const e = this.reports.at(-1);
    if (!e) return null;
    const mine = this.fps.get(e.body.through);
    return { entry: e, ...e.body, matches: mine ? mine.fingerprint === e.body.fingerprint : null };
  }

  /** Folds one entry of the log (in order). */
  fold(e) {
    const ours = (h) => !!this.holding && h === this.holding;
    if (e.mode === 'propose') {
      if ((e.type === 'holding.order' && ours(e.body.holding)) || e.type === 'character.patch' || e.type === 'time.advance') this.pending.set(e.id, e);
      return;
    }
    switch (e.type) {
      case 'accept': {
        const p = this.pending.get(e.body.ref);
        this.pending.delete(e.body.ref);
        if (p) this.effect(p, e);
        break;
      }
      case 'reject':
        this.pending.delete(e.body.ref);
        break;
      case 'holding.report':
        if (ours(e.body.holding)) {
          this.reported.add(e.body.through);
          this.reports.push(e);
          const mine = this.fps.get(e.body.through);
          if (mine) this.onNotice({ t: 'report', ok: mine.fingerprint === e.body.fingerprint, fingerprint: e.body.fingerprint, mine: mine.fingerprint });
          this.lastStores = e.body.stores || this.lastStores;
        }
        break;
      case 'event.raise':
        for (const c of e.causes || []) if (this.fps.has(c)) this.raised.add(c);
        break;
      default:
        this.effect(e, null);
    }
  }

  /** A committed entry, or an accepted proposal (`acc`: its accept). */
  effect(e, acc) {
    for (const c of e.causes || []) if (e.type === 'character.patch') this.patched.add(c);
    const b = e.body;
    switch (e.type) {
      case 'holding.attach':
        if (!this.holding && b.holding.engine === ENGINE && (!this.want || b.holding.id === this.want)) this.build(e);
        break;
      case 'holding.order':
        if (this.holding && b.holding === this.holding) {
          const by = this.byOf(e);
          const lines = this.run(b.order, by);
          this.orders.push({ id: e.id, by, order: b.order, ok: !!lines, at: acc?.id || null });
        }
        break;
      case 'time.advance': {
        if (!this.state) break;
        const days = daysOf(this.model, b);
        const downs = this.state.crew ? downtimesOf(b) : 0;
        if (days <= 0 && downs <= 0) break;
        for (let left = days; left > 0; left -= 3650) this.run({ op: 'advance', days: Math.min(left, 3650) }, DM);
        // A downtime phase is a turn of the lair: the days to the end of the turn it is in.
        for (let i = 0; i < downs; i++) {
          const td = turnDays(this.state, this.ctx());
          this.run({ op: 'advance', days: td - (this.state.day % td) }, DM);
        }
        // What the report of this advance says: the bastion right after it.
        const ctx = this.ctx();
        const r = holdingReport(this.state, ctx, { holding: this.holding, through: e.id, since: this.mark });
        const tracks = this.state.crew ? trackRaise(this.state, this.mark) : null;
        this.mark = reportMark(this.state);
        this.fps.set(e.id, { ...r, tracks });
        this.advances.push(e.id);
        break;
      }
      case 'resource.transfer': {
        if (!this.state) break;
        if (b.from.holding === this.holding) {
          for (const q of b.items) {
            if (q.kind === 'currency' && q.id === 'gp') this.run({ op: 'adjust', res: 'Coin', delta: -q.qty, note: 'transfer' }, DM);
            else if (q.kind === 'item') this.run({ op: 'take', item: fromTabula(q.id), qty: q.qty, to: b.to.character || b.to.seat || 'party' }, DM);
          }
          if (b.to.character) this.transfers.push(e);
        }
        if (b.to.holding === this.holding) {
          for (const q of b.items) if (q.kind === 'currency' && q.id === 'gp') this.run({ op: 'deposit', amount: q.qty }, DM);
        }
        break;
      }
      default:
    }
  }

  /** Who an order is by: the master's says (or the Dungeon Master); a player's, their seat's character. */
  byOf(e) {
    if ((e.auth?.role || e.from.role) === 'master') return e.body.order.by || DM;
    return this.characterOfSeat(e.from.seat) || '?';
  }

  build(e) {
    const h = e.body.holding;
    const p = h.init.params || {};
    try {
      this.rules = p.rules || null;
      const ctx = this.ctxFor({ settings: { preset: p.preset || 'keep', toggles: p.toggles || {}, params: p.params || {} }, rules: this.rules }, this.rules);
      const st = createBastion(ctx, {
        id: p.id, seed: h.init.seed, name: h.name, preset: p.preset || 'keep', toggles: p.toggles || {}, params: p.params || {},
        turnDays: p.turnDays || null, characters: p.characters || [], location: p.location || h.location || {}, site: p.site, style: p.style,
      });
      this.holding = h.id;
      this.attachEntry = e;
      this.state = st;
      this.mark = reportMark(st);
      const theirs = p.rules?.hash;
      if (theirs && theirs !== rulesRecord(ctx).hash) this.onNotice({ t: 'rules', theirs, ours: rulesRecord(ctx).hash });
      this.onState(st);
    } catch (err) {
      this.onNotice({ t: 'error', message: `the bastion could not be built: ${err.message}` });
    }
  }

  run(cmd, by) {
    if (!this.state) return null;
    try {
      const { lines } = apply(this.state, this.ctx(), { ...cmd, by });
      this.onChange({ cmd: { ...cmd, by }, lines });
      return lines;
    } catch (err) {
      if (!(err instanceof CommandError)) throw err;
      this.onNotice({ t: 'refused', cmd, why: err.message });
      return null;
    }
  }

  /** Would this command run on the bastion as it is now? (A trial on a copy.) */
  trial(cmd, by) {
    if (!this.state) return { ok: false, why: 'No bastion at this table yet' };
    try {
      apply(JSON.parse(JSON.stringify(this.state)), this.ctx(), { ...cmd, by });
      return { ok: true };
    } catch (err) {
      if (!(err instanceof CommandError)) throw err;
      return { ok: false, why: err.message, code: err.code };
    }
  }

  /** The fingerprint of the bastion now. */
  fingerprint() { return this.state ? fingerprint(this.state) : null; }
}
