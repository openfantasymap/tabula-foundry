// The writer: the one Foundry client that talks to the table (the elected GM's, election.js).
// It keeps the party's log folded (the vendored reference client, over a Lilienstern server),
// applies the table's changes to linked actors, turns entries into chat cards and journal
// entries, answers with receipts, sends what happens in Foundry, and publishes the view every
// client's Table tab shows. While the server cannot be reached it retries, keeping what it has
// to send (in this browser) for when it is back.
import { LiliensternTable, partyOf, createParty, makeDeviceKeys, deviceFromJwk, sealHandout, describe as describeTime } from '../vendor/tabula/index.js';
import { MODELS } from '../vendor/models/index.js';
import { effectsOn } from '../vendor/aotm/holder.js';
import { bookFor, planFor, emptyPlan } from './core/sheets.js';
import { describeEntry } from './core/describe.js';
import { adapterFor } from './systems/index.js';
import { MODULE, get, set, on, clientId } from './settings.js';
import { currentToken, describeToken } from './auth.js';
import { L } from './i18n.js';
import * as cards from './cards.js';
import * as handouts from './handouts.js';
import { Bastions, loadRules, useLanguage, DM } from './bastion.js';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// OpenBastion's rules, read once from the module's vendor/openbastion (a few hundred KB).
let rulesLoad = null;
export function bastionRules(read = null) {
  rulesLoad ||= (async () => {
    const base = `modules/${MODULE}/vendor/openbastion/`;
    const url = (p) => (globalThis.foundry?.utils?.getRoute ? foundry.utils.getRoute(base + p) : base + p);
    useLanguage(game.i18n?.lang);
    return loadRules(read || (async (p) => { const r = await fetch(url(p)); if (!r.ok) throw new Error(`${p}: ${r.status}`); return r.text(); }));
  })().catch((e) => { console.warn('tabula: OpenBastion\'s rules could not be loaded: no Bastion view', e); return null; });
  return rulesLoad;
}
const HISTORY = 40;

/** A short tag for this world, in entry ids (so a change made in this world is known as such). */
export const worldTag = () => String(game.world.id).replace(/[^A-Za-z0-9]/g, '').slice(0, 10) || 'world';
const rand = (n = 10) => Array.from(globalThis.crypto.getRandomValues(new Uint8Array(n)), (b) => (b % 36).toString(36)).join('');

/**
 * Entry ids this module makes: `fvtt-<world>-<kind>-<random>`. Kind `s`: a change made on a
 * Foundry sheet of this world (Foundry has it already: never applied again from the log);
 * `x`: anything else.
 */
export const newEntryId = (kind = 'x') => `fvtt-${worldTag()}-${kind}-${Date.now().toString(36)}${rand(6)}`;
export const fromThisWorld = (e) => typeof e?.id === 'string' && e.id.startsWith(`fvtt-${worldTag()}-`);
export const fromThisSheet = (e) => typeof e?.id === 'string' && e.id.startsWith(`fvtt-${worldTag()}-s-`);

/**
 * Who a handout sealed for `seats` is wrapped for: the master's published devices and every
 * published device of each seat's player (AOTM's apps, OpenBastion, other Foundry worlds). A
 * seat whose player published none is left out of the wraps (but not out of `to`).
 */
export function sealRecipients(st, seats) {
  const keysOf = (user) => st.keys?.[user] || [];
  return [{ to: 'master', keys: keysOf(st.master.user) }, ...seats.map((s) => ({ to: `seat:${s}`, keys: keysOf(st.seats.find((x) => x.seat === s)?.user) }))].filter((r) => r.keys.length);
}

/** For the GM: which of `seats` get a sealed copy on their devices, and which have no keys. */
export function sealPlan(st, seats) {
  const sealed = [];
  const keyless = [];
  for (const s of seats) ((st.keys?.[st.seats.find((x) => x.seat === s)?.user] || []).length ? sealed : keyless).push(s);
  return { sealed, keyless };
}

/** The model a party plays with: one of Tabula's, else the slot table's derived one, else a minimal one. */
export function modelFor(party) {
  if (MODELS[party?.model]) return MODELS[party.model];
  const book = bookFor(game.system.id);
  if (book) return book.model;
  return { id: party?.model || 'generic', version: '0.0.0', rulesets: [party?.ruleset || game.system.id], canonical: {}, formats: [], calendar: { units: [{ id: 'day', label: 'day' }], phases: [{ id: 'adventure', label: 'adventure' }, { id: 'downtime', label: 'downtime' }], start: { t: { day: 0 }, phase: 'adventure' } }, tableTracks: [], activities: [], holdings: [], masterSends: [], byob: [] };
}

export class Writer {
  constructor() {
    this.status = { code: 'off' };
    this.table = null;
    this.entries = [];
    this.byId = new Map();
    this.receipts = new Map();
    this.attempt = 0;
    this.timer = null;
    this.chain = Promise.resolve();
    this.applying = new Set();
    this.listeners = new Set();
    this.handoutsSent = new Map();
    this.bastions = new Bastions({ model: () => this.model, seats: () => this.st?.seats || [], ctxFor: null });
  }

  get party() { return get('party') || {}; }
  get pid() { return this.party.id || null; }
  get online() { return this.status.code === 'online'; }
  get st() { return this.table?.client?.st || null; }
  get model() { return this.table?.o.model || modelFor(this.party); }
  get user() { return this.table?.client?.user || describeToken(get('token'))?.user || ''; }
  auth() { return { issuer: get('issuer'), clientId: clientId() }; }
  token() { return currentToken(this.auth()); }

  onChange(fn) { this.listeners.add(fn); return () => this.listeners.delete(fn); }
  changed() { for (const f of this.listeners) { try { f(); } catch (e) { console.error('tabula', e); } } this.publishView(); }

  setStatus(code, detail = '', extra = {}) {
    this.status = { code, detail: String(detail || ''), at: Date.now(), ...extra };
    this.changed();
  }

  // ------------------------------------------------------------------ connecting

  async start() {
    this.stopped = false;
    clearTimeout(this.timer);
    if (!this.pid) return this.setStatus('unlinked');
    const token = await this.token();
    if (!token) return this.setStatus('signed-out');
    return this.connect();
  }

  stop() {
    this.stopped = true;
    clearTimeout(this.timer);
    this.close();
    this.setStatus('off');
  }

  close() {
    const t = this.table;
    this.table = null;
    try { t?.close(); } catch { /* gone */ }
  }

  retry(why) {
    this.close();
    if (this.stopped) return;
    const ms = Math.min(30_000, 2000 * 2 ** Math.min(this.attempt, 4));
    this.attempt += 1;
    this.setStatus('offline', why, { retryAt: Date.now() + ms });
    clearTimeout(this.timer);
    this.timer = setTimeout(() => this.start().catch((e) => console.error('tabula', e)), ms);
  }

  async keys() {
    if (!globalThis.crypto?.subtle) return null; // not a secure context: no sealed handouts here
    const kept = get('keys');
    try {
      if (kept?.jwk) return await deviceFromJwk(kept.jwk);
    } catch (e) { console.warn('tabula: the kept device keys do not load; making new ones', e); }
    const k = await makeDeviceKeys(`fvtt-${worldTag()}-${rand(4)}`, `Foundry VTT (${game.world.title || game.world.id})`.slice(0, 60));
    await set('keys', { jwk: k.jwk });
    return k;
  }

  async connect() {
    const url = get('server').replace(/\/+$/, '');
    const pid = this.pid;
    this.setStatus('connecting');
    this.close();
    let party;
    try {
      party = await partyOf({ url, token: await this.token(), pid });
    } catch (e) { return this.failed(e); }
    if (party.you?.role !== 'master') {
      return this.setStatus('not-master', L('Status.NotMasterDetail', { user: party.you?.user || this.user, party: party.name || pid }));
    }
    const keys = await this.keys().catch(() => null);
    this.bastions = new Bastions({ model: () => this.model, seats: () => this.st?.seats || [], ctxFor: await bastionRules() });
    this.entries = [];
    this.byId = new Map();
    this.receipts = new Map();
    const table = new LiliensternTable({
      url, pid, token: () => this.token(), model: modelFor(party), packages: {}, keys,
      name: `${game.user.name} (Foundry)`.slice(0, 24),
      idgen: () => newEntryId('x'),
    });
    table.onEntry((e) => this.take(e));
    this.table = table;
    try {
      await table.connect();
    } catch (e) {
      return this.failed(e);
    }
    if (this.table !== table) return undefined;
    this.attempt = 0;
    table.rt?.on('lost', () => { if (this.table === table) this.retry(L('Status.LostRoom')); });
    table.rt?.on('ended', () => { if (this.table === table) this.retry(L('Status.LostRoom')); });
    // The party's name and model as the log states them.
    await set('party', { ...this.party, id: pid, name: party.name || this.party.name || pid, model: party.model, ruleset: party.ruleset });
    this.remember(url, pid, party.name);
    this.setStatus('online');
    try {
      if (keys && !(table.client.st.keys[table.client.user] || []).some((k) => k.kid === keys.kid)) await this.send('key.publish', { keys: [keys.public] }, { to: ['*'] });
      await this.flush();
    } catch (e) { console.warn('tabula: catching up', e); }
    return this.process();
  }

  failed(e) {
    const status = e?.status;
    if (status === 401) { this.close(); return this.setStatus('signed-out', L('Status.TokenRefused')); }
    if (status === 403 || status === 404) { this.close(); return this.setStatus('refused', e.body?.why || e.message); }
    return this.retry(e?.message || String(e));
  }

  /** Parties this browser has linked (the party picker offers them again). */
  remember(server, id, name) {
    const known = (get('known') || []).filter((p) => !(p.id === id && p.server === server));
    known.unshift({ server, id, name: name || id, at: new Date().toISOString() });
    set('known', known.slice(0, 20));
  }

  /** (The GM) a new party on the server, this GM its master; returns it. */
  async createParty({ name, model, ruleset, world }) {
    const url = get('server').replace(/\/+$/, '');
    return createParty({ url, token: await this.token(), name, model, ruleset, ...(world ? { world } : {}) });
  }

  // ------------------------------------------------------------------ the log

  take(e) {
    if (this.byId.has(e.id)) return;
    this.entries.push(e);
    this.byId.set(e.id, e);
    try { this.bastions.take(e); } catch (x) { console.warn(`tabula: a bastion could not take ${e.id}`, x); }
    if (e.type === 'receipt') {
      const by = e.from?.seat ? `seat:${e.from.seat}` : e.from?.role;
      for (const ref of e.body.refs || []) {
        const m = this.receipts.get(ref) || new Map();
        const key = e.from?.role === 'master' && e.body.character ? `master:${e.body.character}` : by;
        if (m.get(key) !== 'disputed') m.set(key, e.body.state);
        this.receipts.set(ref, m);
      }
    }
    if (this.online) this.schedule();
  }

  schedule() {
    clearTimeout(this.soon);
    this.soon = setTimeout(() => this.process().catch((e) => console.error('tabula: processing', e)), 150);
  }

  /**
   * Sends an entry (commit unless `opts.mode`), or keeps it for later when the server cannot be
   * reached. `opts.id` makes it idempotent (the same entry is sent again, never twice logged).
   */
  async send(type, body, opts = {}) {
    const draft = this.draftOf(type, body, opts);
    if (!this.online) { this.keep(draft); return null; }
    try {
      return await this.post(draft);
    } catch (e) {
      if (e.code === 'net') { this.keep(draft); this.retry(e.message); return null; }
      throw e;
    }
  }

  draftOf(type, body, opts) {
    if (this.table) return this.table.client.draft(type, body, { ...opts, id: opts.id || newEntryId(opts.kind || 'x') });
    return { pending: true, type, body, opts: { ...opts, id: opts.id || newEntryId(opts.kind || 'x') } };
  }

  async post(draft) {
    const c = this.table.client;
    const entry = draft.pending ? c.draft(draft.type, draft.body, draft.opts) : draft;
    const r = await c.call('POST', `/parties/${this.pid}/log`, { entry });
    await c.refresh();
    return r.entry;
  }

  keep(draft) {
    const box = get('outbox') || [];
    if (!box.some((x) => (x.id || x.opts?.id) === (draft.id || draft.opts?.id))) box.push(draft);
    set('outbox', box.slice(-500));
    this.changed();
  }

  /** Sends what was kept while the server could not be reached, in order. */
  async flush() {
    let box = get('outbox') || [];
    while (box.length && this.online) {
      const d = box[0];
      try {
        await this.post(d);
      } catch (e) {
        if (e.code === 'net') return;
        console.warn('tabula: a kept entry was refused', e.body || e);
        ui.notifications?.warn(L('Notify.KeptRefused', { why: e.body?.why || e.message }));
      }
      box = box.slice(1);
      await set('outbox', box);
    }
  }

  // ------------------------------------------------------------------ the table's changes

  /** Runs one processing pass at a time. */
  process() {
    const run = this.chain.then(() => this.pass());
    this.chain = run.catch((e) => console.error('tabula', e));
    return run;
  }

  async pass() {
    if (!this.online || !this.st) return;
    if (on('actorsIn')) await this.applyToActors();
    await this.announce();
    this.changed();
  }

  /** The linked actors and what they hold: [{ actor, link }]. */
  linked() {
    const links = get('links') || {};
    return Object.entries(links).map(([id, link]) => ({ actor: game.actors.get(id), link })).filter((x) => x.actor && x.link?.character);
  }

  /** Applies the table's committed changes to linked actors, each after its stamp (SPEC §12.6). */
  async applyToActors() {
    const book = bookFor(game.system.id);
    if (!book) return;
    const adapter = adapterFor(game.system.id);
    const pid = this.pid;
    const rev = this.st.rev;
    for (const { actor, link } of this.linked()) {
      const stamp = actor.getFlag(MODULE, 'stamp')?.[pid];
      const from = typeof stamp === 'number' ? stamp : rev; // linked before this world knew a stamp: from now
      const applied = [];
      const refused = [];
      for (const e of this.entries) {
        if (e.seq <= from) continue;
        if (fromThisSheet(e)) continue; // made on a sheet here: Foundry has it
        const fx = effectsOn(e, link.character, this.byId);
        if (!fx.length) continue;
        const ids = e.type === 'accept' ? [e.id, e.body.ref] : [e.id];
        try {
          const plan = planFor(book, adapter, actor.toObject(), fx, e.id);
          await this.applyPlan(actor, plan);
          applied.push(...ids);
        } catch (x) {
          refused.push(...ids.map((id) => ({ id, why: String(x?.message || x).slice(0, 300) })));
          console.warn(`tabula: ${actor.name} cannot take ${e.id}`, x);
        }
      }
      if (stamp !== rev) await actor.setFlag(MODULE, 'stamp', { ...(actor.getFlag(MODULE, 'stamp') || {}), [pid]: rev });
      if (link.holder !== 'aotm') await this.answer(link, applied, refused);
      else if (refused.length) ui.notifications?.warn(L('Notify.MirrorRefused', { name: actor.name }));
    }
  }

  /** Makes a plan true on an actor; the outbound watcher ignores the actor meanwhile. */
  async applyPlan(actor, plan) {
    if (emptyPlan(plan)) return;
    this.applying.add(actor.id);
    try {
      const opts = { tabula: true, diff: true };
      if (Object.keys(plan.update).length) await actor.update(plan.update, opts);
      if (plan.deleteItems.length) await actor.deleteEmbeddedDocuments('Item', plan.deleteItems, opts);
      if (plan.updateItems.length) await actor.updateEmbeddedDocuments('Item', plan.updateItems, opts);
      if (plan.create.length) await actor.createEmbeddedDocuments('Item', plan.create, { ...opts, keepId: true });
      for (const s of plan.statuses) await actor.toggleStatusEffect(s.id, { active: s.active });
    } finally {
      // Hooks of the updates above run before the watcher's delay ends; it then reads the actor anew.
      setTimeout(() => { this.applying.delete(actor.id); Hooks.callAll('tabula.applied', actor); }, 600);
    }
  }

  /**
   * Receipts for a sheet Foundry holds (SPEC §6 receipt, §12.6), as AOTM's sheet app sends them:
   * applied and refused changes, and seen for what was addressed to the seat. They come from the
   * master (the GM's client holds the sheet) and name the character.
   */
  async answer(link, applied, refused) {
    const key = `master:${link.character}`;
    const has = (id) => !!this.receipts.get(id)?.get(key);
    const to = ['master', `seat:${link.seat}`];
    const base = { character: link.character };
    const app = [...new Set(applied)].filter((id) => !has(id));
    const ref = refused.filter((x) => !has(x.id));
    const seen = this.entries.filter((e) => !has(e.id) && !fromThisWorld(e) && (e.to || []).includes(`seat:${link.seat}`) && ['roll.request', 'handout.send', 'chat.message', 'accept', 'reject'].includes(e.type)).map((e) => e.id);
    if (app.length) await this.send('receipt', { refs: app.slice(0, 64), state: 'applied', ...base, sheet: { seq: this.st.rev } }, { to });
    for (const x of ref.slice(0, 16)) await this.send('receipt', { refs: [x.id], state: 'refused', ...base, why: x.why }, { to });
    if (seen.length) await this.send('receipt', { refs: seen.slice(-64), state: 'seen', ...base }, { to });
  }

  /** Chat cards, journal entries and notices for entries this world has not shown yet. */
  async announce() {
    const pid = this.pid;
    const done = get('processed') || {};
    const after = done.party === pid ? done.seq : this.st.rev; // a newly linked party: from now on
    const fresh = this.entries.filter((e) => e.seq > after);
    for (const e of fresh) {
      try {
        await this.announceOne(e);
      } catch (x) { console.warn(`tabula: showing ${e.id}`, x); }
    }
    if (done.party !== pid || done.seq !== this.st.rev) await set('processed', { party: pid, seq: this.st.rev });
  }

  async announceOne(e) {
    const local = fromThisWorld(e);
    switch (e.type) {
      case 'roll.request':
        if (on('rolls')) await cards.rollRequest(this, e);
        break;
      case 'roll.result':
        if (on('rolls') && !local) await cards.rollResult(this, e);
        if (e.body.request) await cards.refreshRequest(this, e.body.request);
        break;
      case 'handout.send':
        // This world's own too: its Foundry recipients get the journal entry, the GM's list shows it.
        if (on('handouts')) await handouts.receive(this, e);
        break;
      case 'chat.message':
        if (on('chat') && !local) await cards.chat(this, e);
        break;
      case 'time.advance':
        await cards.notice(this, e);
        break;
      case 'holding.report':
        await cards.notice(this, e);
        break;
      default:
        if (e.mode === 'propose' && e.from?.role === 'player') ui.notifications?.info(L('Notify.Proposal', { who: this.names().seat(e.from.seat) }));
    }
  }

  // ------------------------------------------------------------------ the GM's actions

  accept(ref) { return this.send('accept', { ref }, { to: ['table'], causes: [ref] }); }
  refuse(ref, why = '') { return this.send('reject', { ref, code: 'denied', ...(why ? { why } : {}) }, { to: ['table'], causes: [ref] }); }

  advanceTime(by, phase, reason) {
    return this.send('time.advance', { by, ...(phase ? { phase } : {}), ...(reason ? { reason } : {}) }, { to: ['*'] });
  }

  askRoll({ slot, label, seats, dc, text }) {
    return this.send('roll.request', { check: { slot, ...(label ? { label } : {}) }, ...(seats?.length ? { seats } : {}), ...(Number.isInteger(dc) ? { dc } : {}), ...(text ? { text } : {}) }, { to: ['table'] });
  }

  /**
   * A handout: public to the table, or sealed for seats (and the master's devices). It comes back
   * from the log, and announce() makes its journal entry for the Foundry players it is for.
   */
  async sendHandout({ title, text, html, seats = null, id = null }) {
    const eid = id || newEntryId('x');
    if (!seats) return this.send('handout.send', { title, public: { text: text.slice(0, 20000) } }, { to: ['table'], id: eid });
    const st = this.st;
    if (!st || !this.table.client.keys) throw new Error(L('Notify.CannotSeal'));
    const recipients = sealRecipients(st, seats);
    const draft = this.table.client.draft('handout.send', {}, { to: ['master', ...seats.map((s) => `seat:${s}`)], id: eid });
    const content = { title, text: text.slice(0, 20000), ...(html ? { html: html.slice(0, 60000) } : {}) };
    const { sealed } = await sealHandout(this.table.client.keys, draft.id, content, recipients);
    draft.body = { title, sealed };
    // What it says, for this world's journal entry: the master's keys may not open it (none
    // published yet). After a reload the entry is either made already or opened with the keys.
    this.handoutsSent.set(draft.id, { content });
    // Seats whose players have no device keys (Foundry-only players) are in `to` but get no wrap:
    // they read it in Foundry, through the journal entry's permissions. Tell the GM who is who.
    const plan = sealPlan(st, seats);
    if (plan.keyless.length) ui.notifications?.info(L('Handout.KeylessSeats', { names: plan.keyless.map((x) => this.names().seat(x)).join(', ') }));
    if (!this.online) { this.keep(draft); return null; }
    return this.post(draft);
  }

  // ------------------------------------------------------------------ bastions (OpenBastion holdings)

  /** OpenBastion's page for this table (its `?party=` link): the holding is the table's bastion. */
  openUrl() {
    const base = String(get('openbastion') || 'https://www.fantasymaps.org/openbastion/');
    try {
      const u = new URL(base);
      u.searchParams.set('tabula', get('server').replace(/\/+$/, ''));
      u.searchParams.set('party', this.pid);
      return u.toString();
    } catch { return ''; }
  }

  /**
   * (The GM) an order to a bastion, as the holding's command language says it (`{op: 'order', fid,
   * order, option?}`, a crew's `{op: 'score', …}`), committed after a trial on a copy. `by`: the
   * character it is given for (a player's accepted request), else the Dungeon Master.
   */
  async orderBastion(holding, order, by = DM) {
    const t = this.bastions.trial(holding, order, by);
    if (!t.ok) throw new Error(t.why);
    return this.send('holding.order', { holding, order: { ...order, by } }, { to: ['table'] });
  }

  /** (The GM) a crew's score: the order, then (if `advance` and the model counts scores) the table's time. */
  async scoreHappened(holding, cmd, { advance = true } = {}) {
    const sent = await this.orderBastion(holding, { op: 'score', ...cmd });
    if (advance && (this.model.calendar?.units || []).some((u) => u.id === 'score')) await this.advanceTime([{ unit: 'score', n: 1 }], '', 'A score');
    return sent;
  }

  /** A sealed handout this writer sent in this session, as open() gives it (else undefined). */
  sentHandout(id) { return this.handoutsSent.get(id); }

  /** Opens a sealed handout with this browser's device keys (null when it is not sealed for them). */
  async open(e) {
    try { return await this.table?.open(e); } catch { return null; }
  }

  // ------------------------------------------------------------------ names and the view

  /** Seats, characters, slots and the master, in words. */
  names() {
    const st = this.st;
    const book = bookFor(game.system.id);
    const seats = st?.seats || this.view()?.seats || [];
    const links = get('links') || {};
    const actorOf = (seat) => Object.entries(links).find(([, l]) => l.seat === seat)?.[0];
    return {
      master: L('Msg.TheGM'),
      seat: (s) => {
        const x = seats.find((y) => y.seat === s);
        const a = game.actors.get(actorOf(s));
        return x ? `${a?.name || x.character?.name || x.name || s}` : s;
      },
      character: (cid) => seats.find((y) => y.character?.id === cid)?.character?.name || cid,
      slot: (id) => book?.slot(id)?.label || String(id || '').split('.').pop(),
      holding: (id) => this.bastions?.get(id)?.state?.name || this.st?.holdings?.[id]?.name || id,
      order: (b) => this.bastions?.orderText(b.holding, b.order) || b.order?.op || '',
    };
  }

  view() { return get('view') || {}; }

  /** The view every client's Table tab shows (a world setting: nothing secret in it). */
  buildView() {
    const st = this.st;
    const party = this.party;
    const v = { party: { id: party.id || null, name: party.name || '', model: party.model || '' }, status: this.status, updated: new Date().toISOString(), writer: game.user.id };
    if (!st) return { ...this.view(), ...v };
    const names = this.names();
    const t = (k, d) => L(k, d);
    const links = get('links') || {};
    const model = this.model;
    v.master = st.master.user;
    v.seats = st.seats.map((s) => {
      const actorId = Object.entries(links).find(([, l]) => l.seat === s.seat)?.[0] || null;
      return { seat: s.seat, user: s.user, character: s.character?.id || null, name: s.character?.name || '', actorId, holder: actorId ? links[actorId].holder || 'foundry' : null };
    });
    let calendar = '';
    try { calendar = describeTime(model, st.calendar.now); } catch { calendar = JSON.stringify(st.calendar.now?.t || {}); }
    v.calendar = { text: calendar, phase: st.calendar.now?.phase || '', units: (model.calendar?.units || []).map((u) => ({ id: u.id, label: u.label })), phases: (model.calendar?.phases || []).map((p) => ({ id: p.id, label: p.label })) };
    v.bastions = this.bastions.view({ names, openUrl: (hid) => this.openUrl(hid) });
    const shown = new Set(v.bastions.map((b) => b.id));
    v.holdings = Object.values(st.holdings || {}).filter((h) => !shown.has(h.id)).map((h) => ({ id: h.id, name: h.name, type: h.type, tick: h.report?.tick ?? null, stores: Object.entries(h.report?.stores || {}).map(([k, n]) => ({ k, n })) }));
    v.tracks = Object.entries(st.tracks?.party || {}).map(([k, n]) => ({ k, n }));
    v.clocks = Object.entries(st.clocks || {}).map(([k, c]) => ({ k, label: c.label, ticks: c.ticks, size: c.size }));
    v.rolls = Object.values(st.rolls || {}).slice(-10).reverse().map((r) => ({ id: r.id, label: r.check?.label || names.slot(r.check?.slot), dc: r.dc ?? null, seats: r.seats || st.seats.map((s) => s.seat), answered: Object.keys(r.results || {}) }));
    v.history = this.entries.filter((e) => (e.to || []).some((x) => x === '*' || x === 'table')).slice(-HISTORY).reverse()
      .map((e) => ({ seq: e.seq, at: e.auth?.at || e.at?.real || '', ...describeEntry(e, names, t, this.byId) })).filter((l) => l.text);
    v.outbox = (get('outbox') || []).length;
    return v;
  }

  publishView() {
    if (!game.user.isGM) return;
    clearTimeout(this.viewTimer);
    this.viewTimer = setTimeout(() => {
      const v = this.buildView();
      const old = this.view();
      const { updated: a, ...x } = v;
      const { updated: b, ...y } = old;
      if (JSON.stringify(x) !== JSON.stringify(y)) set('view', v).catch((e) => console.warn('tabula: view', e));
    }, 400);
  }

  /** What only the GM's tab shows: open proposals, held requests, every entry with its states. */
  gmView() {
    const st = this.st;
    const names = this.names();
    const t = (k, d) => L(k, d);
    if (!st) return { proposals: [], history: [] };
    const proposals = Object.values(st.proposals || {}).map((p) => ({ id: p.id, who: names.seat(p.entry.from?.seat) || p.entry.from?.user, ...describeEntry(p.entry, names, t, this.byId) }));
    const stateOf = (e) => {
      const m = this.receipts.get(e.id);
      if (!m) return '';
      return [...m.entries()].map(([k, s]) => `${k.startsWith('seat:') ? names.seat(k.slice(5)) : k.startsWith('master:') ? names.character(k.slice(7)) : k}: ${L(`State.${s}`)}`).join(' · ');
    };
    const history = this.entries.slice(-HISTORY).reverse().map((e) => {
      const l = describeEntry(e, names, t, this.byId);
      return l && { seq: e.seq, at: e.auth?.at || '', ...l, state: stateOf(e), to: e.type === 'chat.message' ? (e.to || []).filter((x) => x.startsWith('seat:')).map((x) => names.seat(x.slice(5))).join(', ') : '' };
    }).filter(Boolean);
    return { proposals, history };
  }

  async waitIdle(ms = 5000) { const end = Date.now() + ms; while (Date.now() < end && this.applying.size) await sleep(50); await this.chain; }
}
