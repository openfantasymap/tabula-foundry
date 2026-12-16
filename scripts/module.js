// Tabula for Foundry VTT: a Foundry world as a client of Tabula, the shared table protocol,
// on a Lilienstern server. See the README and Tabula's integrations/foundry.md.
//
// Every client shows the Table tab; one GM's client is the writer (election.js), which talks
// to the table for the whole world. Players' clients reach it through Foundry itself: their
// rolls and changes are chat messages and document updates the writer sees, and the module's
// socket channel carries who among the GMs is signed in.
import { registerSettings, MODULE, CHANNEL, get, set, on, SWITCHES } from './settings.js';
import { electWriter } from './core/election.js';
import { Writer } from './writer.js';
import { ActorWatch } from './actors.js';
import { registerTab, rerender, retryIn } from './sidebar.js';
import { describeToken } from './auth.js';
import { describeEntry } from './core/describe.js';
import { bookFor } from './core/sheets.js';
import * as cards from './cards.js';
import * as handouts from './handouts.js';
import * as dialogs from './dialogs.js';
import { L } from './i18n.js';

class Tabula {
  constructor() {
    this.writer = null;
    this.signedIn = {};
    this.watch = new ActorWatch(this);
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
    const handoutsHere = game.journal.filter((j) => j.getFlag(MODULE, 'entry') && j.testUserPermission(game.user, 'OBSERVER')).slice(-12).reverse()
      .map((j) => ({ id: j.id, name: j.name, sealed: !!j.getFlag(MODULE, 'sealed') }));
    const gm = w && isGM ? w.gmView() : null;
    const book = bookFor(game.system.id);
    const names = w?.names();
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
      rolls: myRolls,
      handouts: handoutsHere,
      proposals: gm?.proposals || [],
      requests,
      pendingCount: (gm?.proposals?.length || 0) + requests.length + myRolls.length,
      history: gm?.history?.length ? gm.history : view.history || [],
      outbox: view.outbox || 0,
      noSystem: !book,
      system: game.system.title || game.system.id,
      switches,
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
          case 'settings': return game.settings.sheet?.render(true) ?? new SettingsConfig().render(true);
          default: return undefined;
        }
      } catch (e) {
        console.error('tabula', e);
        ui.notifications.error(L('Notify.Failed', { why: e.body?.why || e.message }));
      }
      return undefined;
    };
    el.querySelectorAll('[data-tabula]').forEach((b) => b.addEventListener('click', (ev) => { ev.preventDefault(); act(b.dataset.tabula, b.dataset); }));
  }
}

const app = new Tabula();

Hooks.once('init', () => {
  registerSettings((key) => {
    if (key === 'links') { app.watch.snapshot(); app.writer?.process(); }
    if (key === 'token') app.announce();
    rerender();
  });
  registerTab(app);
  const load = foundry.applications?.handlebars?.loadTemplates ?? globalThis.loadTemplates;
  load([`modules/${MODULE}/templates/table.hbs`]);
});

Hooks.once('ready', () => {
  game.socket.on(CHANNEL, (m) => app.onSocket(m));
  app.announce();
  game.socket.emit(CHANNEL, { t: 'who' });
  app.elect();
  app.watch.install();
  handouts.install(app);
  Hooks.on('userConnected', () => setTimeout(() => app.elect(), 200));
  Hooks.on('createChatMessage', (m) => { if (app.isWriter() && app.writer?.pid) cards.onMessage(app.writer, m).catch((e) => console.warn('tabula: a chat message', e)); });
  const decorate = (m, html) => cards.decorate(m, html);
  if (Number(game.release?.generation ?? 12) >= 13) Hooks.on('renderChatMessageHTML', decorate);
  else Hooks.on('renderChatMessage', decorate);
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
});
