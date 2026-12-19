// Tabula for Foundry VTT: a Foundry world as a client of Tabula, the shared table protocol,
// on a Lilienstern server. See the README and Tabula's integrations/foundry.md.
//
// Every client shows the Table tab; one GM's client is the writer (election.js), which talks
// to the table for the whole world. Players' clients reach it through Foundry itself: their
// rolls and changes are chat messages and document updates the writer sees, and the module's
// socket channel carries who among the GMs is signed in.
import { registerSettings, MODULE, CHANNEL, get, set, on, SWITCHES, clientId } from './settings.js';
import { electWriter } from './core/election.js';
import { Writer } from './writer.js';
import { ActorWatch } from './actors.js';
import { registerTab, rerender, retryIn } from './sidebar.js';
import { describeToken, timeLeft, currentToken, WARN_AHEAD } from './auth.js';
import { openBastion, BASTION_TEMPLATE } from './window.js';
import { floorPlans } from './bastion.js';
import { usersOfSeat } from './cards.js';
import { describeEntry } from './core/describe.js';
import { bookFor } from './core/sheets.js';
import * as cards from './cards.js';
import * as handouts from './handouts.js';
import * as dialogs from './dialogs.js';
import { L } from './i18n.js';
import { Scribe } from './scribe.js';

class Tabula {
  constructor() {
    this.writer = null;
    this.signedIn = {};
    this.watch = new ActorWatch(this);
    this.scribe = new Scribe(this);
  }

  /** Whether this client is the writer. */
  isWriter() {
    const w = electWriter(game.users.contents ?? [...game.users], this.signedIn);
    return !!w && w.id === game.user.id;
  }

  writerUser() { return electWriter(game.users.contents ?? [...game.users], this.signedIn); }

  /** Becomes the writer, or stops being it, as the election says. */
  elect() {
    if (this.isWriter()) {
      if (!this.writer) {
        this.writer = new Writer();
        this.writer.onChange(() => rerender());
        this.writer.start().catch((e) => console.error('tabula', e));
        this.watch.snapshot();
      }
    } else if (this.writer) {
      this.writer.stop();
      this.writer = null;
    }
    rerender();
  }

  /** (A GM) tells the others whether this GM holds a sign-in, so the election prefers them. */
  announce() {
    if (!game.user.isGM) return;
    const signedIn = !!describeToken(get('token'));
    this.signedIn[game.user.id] = signedIn;
    game.socket.emit(CHANNEL, { t: 'gm', user: game.user.id, signedIn });
  }

  signedInChanged() { this.announce(); this.elect(); this.restart(); }

  restart() {
    if (this.writer) this.writer.start().catch((e) => console.error('tabula', e));
    else this.elect();
    rerender();
  }

  onSocket(m) {
    if (!m || typeof m !== 'object') return;
    if (m.t === 'gm') { this.signedIn[m.user] = !!m.signedIn; this.elect(); }
    if (m.t === 'who') this.announce();
    if (m.t === 'bastion-order' && this.isWriter()) this.holdOrder(m).catch((e) => console.warn('tabula: a player\'s order', e));
  }

  // ------------------------------------------------------------------ bastions

  /** The seat a Foundry user plays (through a linked actor they own), with its character. */
  seatOfUser(userId) {
    const view = get('view') || {};
    return (view.seats || []).find((s) => s.character && usersOfSeat(s.seat).some((u) => u.id === userId)) || null;
  }

  /** (A player) an order for a facility of their character: to the writer, which holds it for the GM. */
  proposeOrder(holding, order) {
    game.socket.emit(CHANNEL, { t: 'bastion-order', user: game.user.id, holding, order });
  }

  /**
   * (The writer) a player's order: kept for the GM's Accept or Refuse when the facility is their
   * character's and the order would run; else the player is told why.
   */
  async holdOrder({ user, holding, order }) {
    const u = game.users.get(user);
    const seat = this.seatOfUser(user);
    const b = this.writer?.bastions.get(holding);
    const f = b?.state?.facilities[order?.fid];
    const tell = (why) => ChatMessage.create({ content: `<div class="tabula-card"><header class="tabula-card-head"><i class="fa-solid fa-chess-rook"></i> ${L('Bastion.Title')}</header><p>${why}</p></div>`, whisper: [user], speaker: { alias: 'Tabula' }, flags: { [MODULE]: { notice: true } } });
    if (!u || u.isGM || !seat || !f || order.op !== 'order') return;
    if (f.owner !== seat.character) { await tell(L('Bastion.NotYours')); return; }
    const t = this.writer.bastions.trial(holding, order, seat.character);
    if (!t.ok) { await tell(L('Bastion.WouldNotRun', { why: t.why })); return; }
    const list = (get('orders') || []).filter((x) => !(x.user === user && x.holding === holding && x.order.fid === order.fid));
    list.push({ id: `o${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`, user, userName: u.name, seat: seat.seat, by: seat.character, holding, order, at: new Date().toISOString() });
    await set('orders', list.slice(-50));
    ui.notifications.info(L('Bastion.OrderHeld', { who: u.name }));
  }

  /** (The GM) accepts or refuses a player's held order. */
  async decideOrder(id, yes) {
    const list = get('orders') || [];
    const o = list.find((x) => x.id === id);
    if (!o) return;
    if (yes) await this.writer.orderBastion(o.holding, o.order, o.by);
    else await ChatMessage.create({ content: `<div class="tabula-card"><header class="tabula-card-head"><i class="fa-solid fa-chess-rook"></i> ${L('Bastion.Title')}</header><p>${L('Bastion.OrderRefused')}</p></div>`, whisper: [o.user], speaker: { alias: 'Tabula' }, flags: { [MODULE]: { notice: true } } });
    await set('orders', list.filter((x) => x.id !== id));
  }

  /** What the Bastion window shows for holding `id` (else the first bastion), on this client. */
  bastionContext(id) {
    const view = get('view') || {};
    const all = view.bastions || [];
    const b = all.find((x) => x.id === id) || all[0] || null;
    const isGM = game.user.isGM;
    const can = isGM && !!this.writer && this.writer.status.code === 'online';
    const mySeat = isGM ? null : this.seatOfUser(game.user.id);
    const held = (get('orders') || []).filter((o) => b && o.holding === b.id && (isGM || o.user === game.user.id));
    const words = this.writer?.bastions;
    return {
      isGM, can, none: !b, picks: all.length > 1 ? all.map((x) => ({ id: x.id, name: x.name, on: x.id === b?.id })) : [],
      b: b && {
        ...b,
        typeLabel: L(b.type === 'lair' ? 'Bastion.Lair' : 'Bastion.Bastion'),
        siteLabel: L(b.site === 'building' ? 'Bastion.OneBuilding' : 'Bastion.Countryside'),
        facilities: b.facilities.map((f) => ({ ...f, mine: !!mySeat && f.owner === mySeat.character, canOrder: f.orders.length > 0 && f.status !== 'building' })),
        plans: floorPlans(b, game.i18n.lang === 'it' ? 'it' : 'en'),
      },
      held: held.map((o) => ({ ...o, text: words?.orderText(o.holding, o.order) || o.order.order || o.order.op })),
    };
  }

  /** Warns the GM before the sign-in ends (and refreshes it first, when a refresh token is kept). */
  async watchToken() {
    if (!game.user.isGM) return;
    const t = get('token');
    const left = timeLeft(t);
    if (left === null || left === Infinity) return;
    if (get('refresh') && left < WARN_AHEAD) {
      const before = t;
      await currentToken({ issuer: get('issuer'), clientId: clientId() });
      if (get('token') !== before) { this.warned = null; return; }
    }
    const mins = Math.max(0, Math.round(left / 60_000));
    if (left <= 0) {
      if (this.warned !== 'ended') { this.warned = 'ended'; ui.notifications.warn(L('SignIn.Ended'), { permanent: true }); rerender(); }
    } else if (left < WARN_AHEAD && this.warned !== t) {
      this.warned = t;
      ui.notifications.warn(L('SignIn.EndsSoon', { n: mins }));
      rerender();
    }
  }

  // ------------------------------------------------------------------ the tab

  context() {
    const view = get('view') || {};
    const isGM = game.user.isGM;
    const w = this.writer;
    const gmOnline = game.users.some((u) => u.active && u.isGM);
    let status = w ? w.status : view.status || { code: 'off' };
    if (!gmOnline) status = { code: 'no-gm' };
    else if (!w && isGM) status = { code: 'other-gm', detail: this.writerUser()?.name || '' };
    else if (!w && !view.party?.id) status = { code: 'unlinked' };
    const secs = retryIn(status);
    const linkedTo = (id) => game.actors.get(id);
    const party = w ? { ...view.party, ...w.party } : view.party || {};
    const seats = (view.seats || []).map((s) => {
      const a = s.actorId ? linkedTo(s.actorId) : null;
      return { ...s, actorName: a?.name || '', img: a?.img || '', mine: !!a && !isGM && a.isOwner, holderLabel: s.holder ? L(s.holder === 'aotm' ? 'Tab.HeldByAotm' : 'Tab.HeldByFoundry') : '' };
    });
    const myRolls = (view.rolls || []).filter((r) => r.seats.some((s) => !r.answered.includes(s)));
    const handoutsHere = handouts.listFor(game.user);
    const gm = w && isGM ? w.gmView() : null;
    const book = bookFor(game.system.id);
    const names = w?.names();
    const left = isGM ? timeLeft(get('token')) : null;
    const orders = isGM ? (get('orders') || []).map((o) => ({ ...o, text: this.writer?.bastions.orderText(o.holding, o.order) || o.order.order || o.order.op })) : [];
    const bastions = (view.bastions || []).map((b) => ({ ...b, typeLabel: L(b.type === 'lair' ? 'Bastion.Lair' : 'Bastion.Bastion'), siteLabel: L(b.site === 'building' ? 'Bastion.OneBuilding' : 'Bastion.Countryside'), canScore: isGM && !!w && status.code === 'online' && !!b.crew }));
    const requests = isGM ? (get('requests') || []).map((r) => ({ ...r, text: r.effects.map((x) => (names ? describeEntry({ type: 'event.raise', mode: 'propose', body: { effects: [x] }, from: {} }, names, (k, d) => L(k, d))?.text : '')).join(', ') })) : [];
    const online = status.code === 'online';
    const switches = SWITCHES.map((k) => ({ key: k, on: on(k), label: L(`Settings.${k}.Name`) }));
    return {
      v12: Number(game.release?.generation ?? 12) < 13,
      isGM,
      online,
      status: { ...status, label: L(`Status.${status.code}`), hint: L(`Status.${status.code}Hint`).startsWith('TABULA.') ? '' : L(`Status.${status.code}Hint`, { name: status.detail || '', s: secs ?? '' }), detail: status.detail || '', retry: secs },
      signedInAs: isGM ? describeToken(get('token'))?.user || '' : '',
      party,
      linked: !!party?.id,
      seats,
      calendar: view.calendar || null,
      tracks: view.tracks || [],
      clocks: view.clocks || [],
      holdings: view.holdings || [],
      bastions,
      orders,
      tokenEnds: left !== null && left !== Infinity && left < WARN_AHEAD ? (left > 0 ? L('SignIn.EndsIn', { n: Math.max(1, Math.round(left / 60_000)) }) : L('SignIn.Ended')) : '',
      rolls: myRolls,
      handouts: handoutsHere,
      proposals: gm?.proposals || [],
      requests,
      pendingCount: (gm?.proposals?.length || 0) + requests.length + orders.length + myRolls.length,
      history: gm?.history?.length ? gm.history : view.history || [],
      outbox: view.outbox || 0,
      noSystem: !book,
      system: game.system.title || game.system.id,
      switches,
      scribe: isGM && party?.id ? this.scribe.context(online) : null,
      steps: isGM && (!describeToken(get('token'))?.valid || !party?.id) ? {
        signIn: !describeToken(get('token'))?.valid,
        link: !party?.id,
      } : null,
    };
  }

  bind(root) {
    const el = root instanceof HTMLElement ? root : root?.[0];
    if (!el) return;
    const act = async (name, data) => {
      try {
        switch (name) {
          case 'sign-in': return dialogs.signIn(this);
          case 'link-party': return dialogs.linkParty(this);
          case 'link-actors': return dialogs.linkActors(this);
          case 'ask-roll': return dialogs.askRoll(this);
          case 'advance-time': return dialogs.advanceTime(this);
          case 'send-handout': return dialogs.sendHandout(this);
          case 'retry': return this.restart();
          case 'accept': return this.writer?.accept(data.id);
          case 'refuse': return this.writer?.refuse(data.id);
          case 'accept-request': return this.watch.decide(data.id, true);
          case 'refuse-request': return this.watch.decide(data.id, false);
          case 'open-handout': return game.journal.get(data.id)?.sheet.render(true);
          case 'open-actor': return game.actors.get(data.id)?.sheet.render(true);
          case 'bastion': return openBastion(this, data.id || null);
          case 'bastion-order': return dialogs.orderBastion(this, data.holding, data.fid);
          case 'bastion-score': return dialogs.scoreHappened(this, data.holding);
          case 'accept-order': return this.decideOrder(data.id, true);
          case 'refuse-order': return this.decideOrder(data.id, false);
          case 'settings': return openSettings();
          case 'scribe-start': return this.scribe.start();
          case 'scribe-stop': return this.scribe.stop();
          case 'scribe-fix': return this.scribe.fix(data.id);
          case 'scribe-copy': return this.scribe.copy(data.text);
          case 'scribe-dismiss': this.scribe.error = null; this.scribe.notice = ''; return rerender();
          default: return undefined;
        }
      } catch (e) {
        console.error('tabula', e);
        ui.notifications.error(L('Notify.Failed', { why: e.body?.why || e.message }));
      }
      return undefined;
    };
    el.querySelectorAll('[data-tabula]').forEach((b) => b.addEventListener('click', (ev) => { ev.preventDefault(); act(b.dataset.tabula, b.dataset); }));
    if (game.user.isGM) this.scribe.bind(el);
    // The tab is drawn again on every change (a transcript line, a receipt): keep where it was scrolled.
    const box = el.querySelector('.tabula-tab');
    if (box) {
      if (this.scrollTop) box.scrollTop = this.scrollTop;
      box.addEventListener('scroll', () => { this.scrollTop = box.scrollTop; });
    }
  }
}

/** Foundry's settings window (v13: foundry.applications.settings.SettingsConfig; v12: the global). */
function openSettings() {
  const sheet = game.settings.sheet;
  if (sheet) return sheet.render(true);
  const C = foundry.applications?.settings?.SettingsConfig ?? globalThis.SettingsConfig;
  return C ? new C().render(true) : undefined;
}

const app = new Tabula();
export { Tabula };

Hooks.once('init', () => {
  registerSettings((key) => {
    if (key === 'links') { app.watch.snapshot(); app.writer?.process(); }
    if (key === 'token') app.announce();
    rerender();
  });
  registerTab(app);
  // Roll buttons on request cards: from init, so the cards Foundry draws while loading (before
  // ready: a player who joins after the request) get theirs too.
  const decorate = (m, html) => { try { cards.decorate(m, html); } catch (e) { console.warn('tabula: a card', e); } };
  if (Number(game.release?.generation ?? 12) >= 13) Hooks.on('renderChatMessageHTML', decorate);
  else Hooks.on('renderChatMessage', decorate);
  const load = foundry.applications?.handlebars?.loadTemplates ?? globalThis.loadTemplates;
  load([`modules/${MODULE}/templates/table.hbs`, BASTION_TEMPLATE]);
});

Hooks.once('ready', () => {
  game.socket.on(CHANNEL, (m) => app.onSocket(m));
  app.announce();
  game.socket.emit(CHANNEL, { t: 'who' });
  app.elect();
  app.watch.install();
  handouts.install(app);
  app.scribe.resume().catch((e) => console.warn('tabula: the scribe', e));
  Hooks.on('userConnected', () => setTimeout(() => app.elect(), 200));
  Hooks.on('createChatMessage', (m) => { if (app.isWriter() && app.writer?.pid) cards.onMessage(app.writer, m).catch((e) => console.warn('tabula: a chat message', e)); });
  Hooks.on('updateJournalEntry', () => rerender());
  Hooks.on('createJournalEntry', () => rerender());
  // /tabula ask | time | link | actors | sign-in: the GM's dialogs from the chat box.
  Hooks.on('chatMessage', (log, text) => {
    const m = /^\/tabula(?:\s+(\S+))?/i.exec(String(text || '').trim());
    if (!m) return true;
    if (!game.user.isGM) { ui.notifications.warn(L('Notify.GMOnly')); return false; }
    const cmd = (m[1] || '').toLowerCase();
    const run = { ask: dialogs.askRoll, roll: dialogs.askRoll, time: dialogs.advanceTime, link: dialogs.linkParty, actors: dialogs.linkActors, 'sign-in': dialogs.signIn, signin: dialogs.signIn }[cmd];
    if (run) run(app); else ui.tabula?.activate?.();
    return false;
  });
  game.modules.get(MODULE).api = { app, get writer() { return app.writer; }, dialogs };
  setInterval(() => { if (app.writer?.status.code === 'offline') rerender(); }, 1000);
  setInterval(() => app.watchToken().catch(() => {}), 60_000);
  app.watchToken().catch(() => {});
});
