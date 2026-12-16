// Foundry → table: what happens to linked actors in Foundry becomes entries. Every client sees
// the hooks; only the writer acts. A change is read as the difference of the actor's named
// values (its slot table) before and after, a moment after the last hook (an edit is often
// several updates), so the module's own updates, and any echo of them, change nothing.
//
//   the GM's change                    → event.raise (commit), or resource.transfer when one
//                                        linked character lost what another gained
//   a player's change, on a value      → event.raise (commit, by the GM's client)
//     the player decides
//   a player's change, on a value the  → Foundry sheet holder: as above; AOTM holder (the actor
//     GM decides                         mirrors): the change is undone and held for the GM's
//                                        Accept or Refuse in the Table tab
import { bookFor, readSlots, diffSlots, pairTransfers, slotOfEffect, controlOf, planFor } from './core/sheets.js';
import { adapterFor } from './systems/index.js';
import { MODULE, get, set, on } from './settings.js';
import { newEntryId } from './writer.js';
import { L } from './i18n.js';

const WAIT = 500;

export class ActorWatch {
  constructor(app) {
    this.app = app;
    this.known = new Map();
    this.dirty = new Map(); // actor id → the last user who changed it
    this.timer = null;
  }

  get writer() { return this.app.writer; }
  book() { return bookFor(game.system.id); }

  linkOf(actor) { return actor ? (get('links') || {})[actor.id] || null : null; }

  /** Reads every linked actor now: the starting point of the next differences. */
  snapshot(actor = null) {
    const book = this.book();
    if (!book) return;
    const adapter = adapterFor(game.system.id);
    const list = actor ? [actor] : Object.keys(get('links') || {}).map((id) => game.actors.get(id)).filter(Boolean);
    for (const a of list) this.known.set(a.id, readSlots(book, a.toObject(), adapter));
  }

  install() {
    const touch = (actor, userId, options) => {
      if (!actor || options?.tabula || !this.linkOf(actor)) return;
      if (!this.app.isWriter()) return;
      this.dirty.set(actor.id, userId);
      clearTimeout(this.timer);
      this.timer = setTimeout(() => this.flush().catch((e) => console.error('tabula: sending a change', e)), WAIT);
    };
    Hooks.on('updateActor', (a, ch, o, u) => touch(a, u, o));
    for (const t of ['createItem', 'updateItem', 'deleteItem', 'createActiveEffect', 'updateActiveEffect', 'deleteActiveEffect']) {
      Hooks.on(t, (doc, ...rest) => {
        const [o, u] = rest.length === 3 ? [rest[1], rest[2]] : [rest[0], rest[1]];
        const actor = doc.parent instanceof Actor ? doc.parent : null;
        touch(actor, u, o);
      });
    }
    Hooks.on('tabula.applied', (actor) => { this.snapshot(actor); });
  }

  /** Turns the changes of the last moment into entries. */
  async flush() {
    const book = this.book();
    const w = this.writer;
    if (!book || !on('actorsOut') || !w) { this.dirty.clear(); return; }
    const adapter = adapterFor(game.system.id);
    const changes = [];
    for (const [id, userId] of this.dirty) {
      if (w.applying.has(id)) { this.timer = setTimeout(() => this.flush(), WAIT); return; }
      const actor = game.actors.get(id);
      const link = this.linkOf(actor);
      if (!actor || !link) continue;
      const now = readSlots(book, actor.toObject(), adapter);
      const before = this.known.get(id);
      this.known.set(id, now);
      if (!before) continue;
      const effects = diffSlots(book, before, now, link.character);
      if (effects.length) changes.push({ actor, link, userId, cid: link.character, effects, before, now });
    }
    this.dirty.clear();
    if (!changes.length) return;
    // A player's changes to what the GM decides, on a sheet AOTM holds: undone and held.
    const out = [];
    for (const c of changes) {
      const user = game.users.get(c.userId);
      if (user && !user.isGM && c.link.holder === 'aotm') {
        const mine = c.effects.filter((e) => controlOf(slotOfEffect(book, e)) === 'player');
        const held = c.effects.filter((e) => controlOf(slotOfEffect(book, e)) !== 'player');
        if (held.length) await this.hold(c, held, user);
        c.effects = mine;
      }
      if (c.effects.length) out.push(c);
    }
    const byGM = out.filter((c) => game.users.get(c.userId)?.isGM !== false);
    const { transfers, rest } = pairTransfers(byGM.map((c) => ({ cid: c.cid, effects: c.effects })));
    for (const t of transfers) {
      await w.send('resource.transfer', { from: { character: t.from }, to: { character: t.to }, items: t.items, reason: L('Entry.MovedInFoundry') }, { to: ['table'], kind: 's', id: newEntryId('s') });
    }
    for (const r of rest) {
      const c = byGM.find((x) => x.cid === r.cid);
      await w.send('event.raise', { event: 'slot', target: { character: r.cid }, effects: r.effects, text: L('Entry.ChangedInFoundry') }, { to: ['master', `seat:${c.link.seat}`], id: newEntryId('s') });
    }
    for (const c of out.filter((x) => !byGM.includes(x))) {
      const user = game.users.get(c.userId);
      await w.send('event.raise', { event: 'slot', target: { character: c.cid }, effects: c.effects, text: L('Entry.ChangedByPlayer', { user: user?.name || '' }) }, { to: ['master', `seat:${c.link.seat}`], id: newEntryId('s') });
    }
  }

  /** Undoes a player's change and keeps it as a request for the GM (Table tab: Accept, Refuse). */
  async hold(c, effects, user) {
    const book = this.book();
    const adapter = adapterFor(game.system.id);
    // Back to the values before the change, for the slots held.
    const ids = new Set(effects.map((e) => slotOfEffect(book, e)?.id).filter(Boolean));
    const pick = (m) => Object.fromEntries(Object.entries(m).filter(([k]) => ids.has(k)));
    const undo = diffSlots(book, pick(c.now), pick(c.before), c.cid);
    try {
      const plan = planFor(book, adapter, c.actor.toObject(), undo, `undo-${Date.now()}`);
      await this.writer.applyPlan(c.actor, plan);
      this.known.set(c.actor.id, { ...c.now, ...pick(c.before) });
    } catch (e) { console.warn('tabula: undoing a held change', e); }
    const requests = get('requests') || [];
    requests.push({ id: newEntryId('x'), actorId: c.actor.id, cid: c.cid, seat: c.link.seat, user: user.id, userName: user.name, effects, at: new Date().toISOString() });
    await set('requests', requests.slice(-50));
    ChatMessage.create({ content: `<div class="tabula-card"><p>${L('Notify.HeldForGM')}</p></div>`, whisper: [user.id], speaker: { alias: 'Tabula' }, flags: { [MODULE]: { notice: true } } });
  }

  /** (The GM) accepts a held request: it is sent as the GM's change, and the table applies it. */
  async decide(id, accept) {
    const requests = get('requests') || [];
    const r = requests.find((x) => x.id === id);
    await set('requests', requests.filter((x) => x.id !== id));
    if (!r || !accept) return;
    await this.writer.send('event.raise', { event: 'slot', target: { character: r.cid }, effects: r.effects, text: L('Entry.AcceptedFromPlayer', { user: r.userName }) }, { to: ['master', `seat:${r.seat}`], id: r.id });
  }
}
