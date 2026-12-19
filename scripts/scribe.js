// The Scribe section of the Table tab (the GM's): start or stop the scribe for the linked party,
// the QR code for TTT (the phone in the middle of the table), each seat's listen link with its
// device's state, the live transcript with corrections, and the transcript in Foundry: a journal
// page per session, or chat cards (the setting `scribeOut`). Tabula's integrations/ttt.md.
//
// The writer's GM client runs it: it holds the sign-in that makes the scribe's app token, and the
// table where `session.start` is announced. The session (its control token) is kept in that
// browser only (a client setting), so a reload picks it up again.
import { MODULE, get, set } from './settings.js';
import { L, esc } from './i18n.js';
import { usersOfSeat } from './cards.js';
import { rerender } from './sidebar.js';
import {
  startScribe, stopScribe, scribeStatus, deviceStates, sessionNumber, langChoice, LANGS, TranscriptState,
  correctMessage, colourOf, qrSvg, transcriptHtml, ScribeError,
} from './core/scribe.js';

const D = () => foundry.applications.api.DialogV2;
const SHOWN = 40;

export class Scribe {
  constructor(app) {
    this.app = app;
    this.session = null;
    this.transcript = new TranscriptState();
    this.devices = {};
    this.stats = null;
    this.error = null;
    this.notice = '';
    this.busy = '';
    this.ws = null;
    this.wsRetry = 1000;
    this.posted = new Map(); // segment id → chat message id
    this.journalTimer = null;
    this.qr = '';
  }

  get url() { return String(get('scribe') || '').trim().replace(/\/+$/, ''); }
  get prefs() { return { langs: ['it', 'en'], log: true, ...(get('scribePrefs') || {}) }; }
  get writer() { return this.app.writer; }

  /** (On ready) a session this browser started before a reload, if the scribe still has it. */
  async resume() {
    const saved = get('scribeSession');
    if (!game.user.isGM || !saved?.session || this.session) return;
    try {
      const st = await scribeStatus(saved);
      this.session = saved;
      this.take(st);
      this.qr = this.qrOf(saved);
      this.connect();
      this.poll();
    } catch (e) {
      if (e instanceof ScribeError && e.code === 'ended') { await set('scribeSession', {}); this.notice = L('Scribe.EndedWhileAway'); }
      else { this.session = saved; this.qr = this.qrOf(saved); this.error = { code: 'down', detail: '' }; this.poll(); }
    }
    rerender();
  }

  qrOf(s) {
    try { return qrSvg(s.qrText, { label: L('Scribe.QrAlt') }); } catch (e) { console.warn('tabula: the QR code', e); return ''; }
  }

  async start() {
    const w = this.writer;
    if (this.busy || this.session) return;
    if (!w || !w.online) { this.error = { code: 'notWriter', detail: '' }; rerender(); return; }
    if (!this.url) { this.error = { code: 'down', detail: '' }; rerender(); return; }
    this.busy = L('Scribe.Starting');
    this.error = null;
    this.notice = '';
    rerender();
    const p = this.prefs;
    try {
      const s = await startScribe({
        scribe: this.url, sequencer: get('server'), pid: w.pid, token: () => w.token(),
        lang: langChoice(p.langs), log: p.log !== false, number: sessionNumber(w.st), masterLabel: L('Scribe.GM'),
      });
      this.session = s;
      this.transcript = new TranscriptState();
      this.posted.clear();
      this.qr = this.qrOf(s);
      await set('scribeSession', s);
      this.connect();
      this.poll();
      try {
        await w.send('session.start', { number: s.number, transcript: { whip: s.whip, listen: s.listen } }, { to: ['table'] });
      } catch (e) {
        this.notice = L('Scribe.NotAnnounced', { why: e.body?.why || e.message || '' });
      }
    } catch (e) {
      this.error = e instanceof ScribeError ? { code: e.code, detail: e.detail } : { code: 'refused', detail: String(e?.message || e) };
    } finally {
      this.busy = '';
      rerender();
    }
  }

  async stop() {
    const s = this.session;
    if (!s || this.busy) return;
    this.busy = L('Scribe.Stopping');
    this.error = null;
    rerender();
    try {
      const w = this.writer;
      const r = await stopScribe(s, () => (w ? w.token() : ''));
      this.flushJournal();
      this.notice = s.log ? L('Scribe.StoppedLogged', { n: r.segments ?? this.transcript.lines.length }) : L('Scribe.Stopped');
      await this.end();
    } catch (e) {
      this.error = e instanceof ScribeError ? { code: e.code, detail: e.detail } : { code: 'down', detail: '' };
    } finally {
      this.busy = '';
      rerender();
    }
  }

  async end() {
    this.closeWs();
    clearInterval(this.pollTimer);
    this.session = null;
    this.devices = {};
    this.stats = null;
    this.qr = '';
    await set('scribeSession', {});
  }

  // ------------------------------------------------------------------ status

  poll() {
    clearInterval(this.pollTimer);
    this.pollTimer = setInterval(() => this.refresh(), 4000);
  }

  async refresh() {
    const s = this.session;
    if (!s) return;
    try {
      this.take(await scribeStatus(s));
      if (this.error?.code === 'down') this.error = null;
      if (!this.ws) this.connect();
    } catch (e) {
      if (e instanceof ScribeError && e.code === 'ended') {
        this.flushJournal();
        await this.end();
        this.notice = L('Scribe.EndedByScribe');
      } else this.error = { code: 'down', detail: '' };
    }
    rerender();
  }

  take(st) {
    this.devices = deviceStates(st);
    this.stats = {
      segments: st.segments ?? 0, logErrors: st.logErrors ?? 0,
      central: (st.sources || []).some((x) => x.kind === 'central' || x.kind === 'discord-room'),
    };
  }

  // ------------------------------------------------------------------ the live transcript

  connect() {
    const s = this.session;
    if (!s) return;
    this.closeWs();
    let ws;
    try { ws = new WebSocket(s.events); } catch { this.retryWs(); return; }
    this.ws = ws;
    ws.onopen = () => ws.send(JSON.stringify({ t: 'hello', token: s.control }));
    ws.onmessage = (ev) => {
      let m;
      try { m = JSON.parse(String(ev.data)); } catch { return; }
      if (m.t === 'welcome') this.wsRetry = 1000;
      if (m.t === 'error') { this.error = { code: 'ended', detail: m.why || '' }; rerender(); return; }
      const r = this.transcript.apply(m);
      if (!r) return;
      if (this.transcript.ended) {
        this.flushJournal();
        this.end().then(() => { this.notice = L('Scribe.EndedByScribe'); rerender(); });
        return;
      }
      if (m.t !== 'welcome' && typeof r === 'object') this.output(r).catch((e) => console.warn('tabula: the transcript in Foundry', e));
      if (m.t === 'welcome') for (const l of this.transcript.lines) this.posted.set(l.id, this.posted.get(l.id) || null);
      rerender();
    };
    ws.onclose = (ev) => {
      if (this.ws !== ws) return;
      this.ws = null;
      if (!this.session || ev.code === 4401) return;
      this.retryWs();
    };
    ws.onerror = () => {};
  }

  retryWs() {
    clearTimeout(this.wsTimer);
    this.wsTimer = setTimeout(() => this.connect(), this.wsRetry);
    this.wsRetry = Math.min(30000, this.wsRetry * 2);
  }

  closeWs() {
    clearTimeout(this.wsTimer);
    const ws = this.ws;
    this.ws = null;
    try { ws?.close(); } catch { /* gone */ }
  }

  /** (The GM) who really spoke: a dialog with the table's seats; the scribe relabels the line. */
  async fix(id) {
    const line = this.transcript.byId.get(id);
    if (!line) return;
    const seats = this.transcript.seats;
    const buttons = [...seats.map((s) => ({ action: s.key, label: s.label, icon: 'fa-solid fa-user', default: s.key === line.key })), { action: 'cancel', label: L('Dialog.Cancel'), icon: 'fa-solid fa-xmark' }];
    const choice = await D().wait({
      window: { title: L('Scribe.WhoWas'), icon: 'fa-solid fa-microphone-lines' },
      // Room for every seat's button and Cancel on one line (Foundry's buttons do not shrink),
      // as the module's other dialogs do; a big table wraps (styles: .tabula-scribe-who-dialog).
      position: { width: Math.min(Math.max(420, 150 * buttons.length + 50), 900) },
      classes: ['tabula-scribe-who-dialog'],
      content: `<div class="tabula-dialog"><p class="tabula-scribe-quote">“${esc(line.text)}”</p><p class="tabula-hint">${esc(L('Scribe.NowSaid', { name: line.label }))}</p></div>`,
      buttons,
      rejectClose: false,
    });
    if (!choice || choice === 'cancel' || choice === line.key) return;
    if (!this.ws || this.ws.readyState !== 1) { ui.notifications.warn(L('Scribe.Err.down')); return; }
    this.ws.send(JSON.stringify(correctMessage(id, choice)));
    this.transcript.pending(id, choice);
    rerender();
  }

  // ------------------------------------------------------------------ the transcript in Foundry

  async output(line) {
    const out = get('scribeOut');
    if (out === 'chat') return this.chatCard(line);
    if (out === 'journal') this.journalSoon();
    return undefined;
  }

  card(line) {
    return `<div class="tabula-card tabula-scribe-card"><header class="tabula-card-head"><i class="fa-solid fa-microphone-lines"></i> ${esc(line.label)}${line.unsure ? ' (?)' : ''}</header><p>${esc(line.text)}</p></div>`;
  }

  /** A chat card per line, for the GMs and the speaker's players; a correction updates it. */
  async chatCard(line) {
    const known = this.posted.get(line.id) || game.messages.find((m) => m.getFlag(MODULE, 'scribe') === line.id)?.id;
    const msg = known ? game.messages.get(known) : null;
    if (msg) { await msg.update({ content: this.card(line), speaker: { alias: line.label } }); return; }
    if (this.posted.has(line.id)) return; // a line from before this client joined (the welcome)
    this.posted.set(line.id, null);
    const whisper = [...game.users.filter((u) => u.isGM).map((u) => u.id), ...(line.seat ? usersOfSeat(line.seat).map((u) => u.id) : [])];
    const m = await ChatMessage.create({ content: this.card(line), speaker: { alias: line.label }, whisper, flags: { [MODULE]: { scribe: line.id, notice: true } } });
    this.posted.set(line.id, m?.id || null);
  }

  journalSoon() {
    clearTimeout(this.journalTimer);
    this.journalTimer = setTimeout(() => this.writeJournal().catch((e) => console.warn('tabula: the transcript journal', e)), 2500);
  }

  flushJournal() {
    if (!this.journalTimer) return;
    clearTimeout(this.journalTimer);
    this.journalTimer = null;
    this.writeJournal().catch((e) => console.warn('tabula: the transcript journal', e));
  }

  /** One journal entry per scribe session (GMs only), its text page the whole transcript so far. */
  async writeJournal() {
    this.journalTimer = null;
    const s = this.session || get('scribeSession');
    if (!s?.session || get('scribeOut') !== 'journal') return;
    const content = transcriptHtml(this.transcript.lines, { esc });
    let j = game.journal.find((x) => x.getFlag(MODULE, 'scribe') === s.session);
    if (!j) {
      const folder = await transcriptFolder();
      j = await JournalEntry.create({
        name: L('Scribe.JournalName', { n: s.number, date: new Date().toLocaleDateString(game.i18n.lang) }),
        folder: folder?.id, flags: { [MODULE]: { scribe: s.session } },
        pages: [{ name: L('Scribe.PageName'), type: 'text', text: { content, format: 1 } }],
      });
      return;
    }
    const page = j.pages.contents?.[0] ?? [...j.pages][0];
    if (page) await page.update({ 'text.content': content });
  }

  // ------------------------------------------------------------------ the tab

  context(online) {
    const p = this.prefs;
    const s = this.session;
    const isWriter = !!this.writer;
    const lines = this.transcript.lines.slice(-SHOWN).map((l) => ({
      ...l, colour: colourOf(l.index), label: l.pending ? (this.transcript.seats.find((x) => x.key === l.pending)?.label || l.label) : l.label,
    }));
    return {
      enabled: !!this.url || !!s,
      canStart: online && isWriter && !this.busy,
      notWriter: !isWriter,
      running: !!s,
      busy: this.busy,
      error: this.error ? { text: L(`Scribe.Err.${this.error.code}`), detail: this.error.detail } : null,
      notice: this.notice,
      langs: LANGS.map((id) => ({ id, label: L(`Scribe.Lang.${id}`), on: (p.langs || []).includes(id) })),
      log: p.log !== false,
      out: ['off', 'chat', 'journal'].map((id) => ({ id, label: L(`Scribe.Out.${id}`), on: (get('scribeOut') || 'journal') === id })),
      qr: this.qr,
      deepLink: s?.deepLink || '',
      number: s?.number,
      langText: s ? (s.lang || []).join(', ') : '',
      links: (s?.links || []).map((l) => {
        const state = this.devices[l.seat] || 'off';
        return { seat: l.seat, label: l.label, url: l.url, state, stateLabel: L(`Scribe.Device.${state}`) };
      }),
      micOn: !!this.stats?.central,
      count: this.stats?.segments ?? this.transcript.lines.length,
      logErrors: this.stats?.logErrors || 0,
      lines,
      more: Math.max(0, this.transcript.lines.length - SHOWN),
    };
  }

  /** The section's own inputs (the tab's buttons go through Tabula#bind). */
  bind(el) {
    el.querySelectorAll('[data-scribe-lang]').forEach((b) => b.addEventListener('change', () => {
      const langs = [...el.querySelectorAll('[data-scribe-lang]')].filter((x) => x.checked).map((x) => x.dataset.scribeLang);
      set('scribePrefs', { ...this.prefs, langs });
    }));
    el.querySelector('[data-scribe-log]')?.addEventListener('change', (ev) => set('scribePrefs', { ...this.prefs, log: !!ev.target.checked }));
    el.querySelector('[data-scribe-out]')?.addEventListener('change', (ev) => set('scribeOut', ev.target.value));
    const list = el.querySelector('.tabula-scribe-lines');
    if (list && this.stick !== false) list.scrollTop = list.scrollHeight;
    list?.addEventListener('scroll', () => { this.stick = list.scrollTop + list.clientHeight >= list.scrollHeight - 8; });
  }

  async copy(text) {
    try {
      if (game.clipboard?.copyPlainText) await game.clipboard.copyPlainText(text);
      else await navigator.clipboard.writeText(text);
      ui.notifications.info(L('Scribe.Copied'));
    } catch {
      ui.notifications.warn(L('Scribe.CopyFailed'));
    }
  }
}

/** The journal folder of the transcripts (with the table's handouts, in "Tabula"). */
async function transcriptFolder() {
  const f = game.folders.find((x) => x.type === 'JournalEntry' && x.getFlag(MODULE, 'handouts'));
  if (f) return f;
  return Folder.create({ name: 'Tabula', type: 'JournalEntry', flags: { [MODULE]: { handouts: true } } });
}
