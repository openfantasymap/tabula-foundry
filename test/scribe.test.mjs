// Tabula for Foundry 0.3: the Scribe section. The session (app token, session, session.start,
// stop and revoke), errors in words, the live transcript and its corrections, the QR code, and
// the transcript in Foundry (a journal entry per session, or chat cards).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { install } from './fake-foundry.mjs';

const GM = { id: 'gm1', name: 'GM', isGM: true, active: true };
install({ system: 'blades-in-the-dark', users: [GM] });
const S = await import('../scripts/settings.js');
S.registerSettings();
const core = await import('../scripts/core/scribe.js');
const { Scribe } = await import('../scripts/scribe.js');

const LISTEN = 'ws://scribe.test/s/Xq3/listen';
const CREATED = {
  session: 'Xq3', expires: 'E', lang: ['en'], log: true, number: 2, whip: 'http://scribe.test/s/Xq3/whip', token: 'c.x', control: 'm.x',
  listen: LISTEN, events: 'ws://scribe.test/s/Xq3/events', qr: {}, qrText: '{"v":"scribe/1","url":"http://scribe.test/s/Xq3/whip?t=c.x"}',
  deepLink: 'ttt://join?c=e30', links: [{ seat: 'master', label: 'GM', index: 0, ticket: 't', url: 'http://scribe.test/l/Xq3#t=t' }, { seat: 's1', label: 'Isra Kell', index: 1, ticket: 't1', url: 'http://scribe.test/l/Xq3#t=t1' }],
};

function fakeFetch(routes) {
  const calls = [];
  const f = async (url, init = {}) => {
    const method = init.method || 'GET';
    calls.push({ method, url, headers: init.headers || {}, body: init.body ? JSON.parse(init.body) : null });
    const r = routes.find(([m, re]) => m === method && re.test(url));
    if (!r) throw new TypeError('fetch failed');
    return { status: r[2], text: async () => (r[3] === undefined ? '' : JSON.stringify(r[3])) };
  };
  return { f, calls };
}

/** A WebSocket the test drives: what the page sends, and messages from the "scribe". */
class FakeWS {
  static last = null;
  constructor(url) { this.url = url; this.sent = []; this.readyState = 1; FakeWS.last = this; setTimeout(() => this.onopen?.(), 0); }
  send(s) { this.sent.push(JSON.parse(s)); }
  close() { this.readyState = 3; }
  emit(m) { this.onmessage?.({ data: JSON.stringify(m) }); }
}
globalThis.WebSocket = FakeWS;

const seg = (id, o = {}) => ({ id, text: `line ${id}`, speaker: 'Isra Kell', speakerIndex: 1, seat: 's1', role: 'player', speakerConfidence: 0.9, attribution: 'device', rev: 0, t0: `2026-12-19T10:00:0${id.slice(-1)}.000Z`, ...o });
const speakers = [{ index: 0, label: 'GM', role: 'master' }, { index: 1, label: 'Isra Kell', role: 'player', seat: 's1' }];
const tick = () => new Promise((r) => setTimeout(r, 5));

test('core: the session is an app token, then the session; the GM\'s token never reaches the scribe', async () => {
  const { f, calls } = fakeFetch([
    ['POST', /\/tabula\/parties\/p-1\/apps$/, 201, { id: 'a1', token: 'lilapp.p-1.a1.s' }],
    ['POST', /scribe\.test\/sessions$/, 201, CREATED],
  ]);
  const s = await core.startScribe({ scribe: 'http://scribe.test/', sequencer: 'http://lil.test', pid: 'p-1', token: () => 'GMTOKEN', lang: ['en'], log: true, number: 2, fetch: f });
  assert.equal(calls[0].headers.authorization, 'Bearer GMTOKEN');
  assert.deepEqual(calls[0].body.scope, ['transcript:write', 'context:read']);
  assert.equal(calls[1].headers.authorization, undefined);
  assert.deepEqual(calls[1].body.party, { sequencer: 'http://lil.test', id: 'p-1', token: 'lilapp.p-1.a1.s' });
  assert.equal(s.appId, 'a1');
  assert.ok(!JSON.stringify(s).includes('lilapp.'), 'the app token is not kept');
});

test('core: errors in words, and the app token revoked when the scribe says no', async () => {
  const { f, calls } = fakeFetch([['POST', /\/apps$/, 201, { id: 'a1', token: 'lilapp.x' }], ['POST', /\/sessions$/, 503, { detail: 'busy' }], ['DELETE', /\/apps\/a1$/, 200, {}]]);
  await assert.rejects(core.startScribe({ scribe: 'http://scribe.test', sequencer: 'http://lil.test', pid: 'p-1', token: () => 'T', lang: 'auto', log: true, number: 1, fetch: f }), (e) => e.code === 'busy');
  assert.equal(calls.at(-1).method, 'DELETE');
  const down = fakeFetch([['POST', /\/apps$/, 401, { why: 'expired' }]]);
  await assert.rejects(core.startScribe({ scribe: 'http://scribe.test', sequencer: 'http://lil.test', pid: 'p-1', token: () => 'T', lang: 'auto', log: true, number: 1, fetch: down.f }), (e) => e.code === 'expired');
  const none = fakeFetch([]);
  await assert.rejects(core.startScribe({ scribe: 'http://scribe.test', sequencer: 'http://lil.test', pid: 'p-1', token: () => 'T', lang: 'auto', log: true, number: 1, fetch: none.f }), (e) => e.code === 'lilDown');
  assert.equal(core.scribeError(undefined).code, 'down');
  assert.equal(core.scribeError(404).code, 'ended');
  assert.equal(core.lilError(404).code, 'noParty');
});

test('core: the live transcript takes updates by id, and knows unsure speakers and the seats', () => {
  const t = new core.TranscriptState();
  t.apply({ t: 'welcome', speakers, segments: [seg('a2'), seg('a1', { speaker: 'Voice 1', speakerIndex: 2, seat: null, role: 'other', attribution: 'diarization' })] });
  assert.deepEqual(t.lines.map((l) => l.id), ['a1', 'a2']);
  assert.equal(t.lines[0].unsure, true);
  assert.deepEqual(t.seats.map((s) => s.key), ['master', 's1']);
  const changed = t.apply({ ...seg('a1', { attribution: 'manual', speakerConfidence: 1, rev: 1 }), type: 'segment.update' });
  assert.equal(changed.label, 'Isra Kell');
  assert.equal(t.lines.length, 2);
  assert.equal(t.lines[0].unsure, false);
  assert.equal(t.apply(seg('a1', { rev: 0, speaker: 'Old' })), false, 'an older version arriving late is ignored');
  assert.deepEqual(core.correctMessage('a1', 's1'), { t: 'correct', segment: 'a1', seat: 's1' });
  assert.equal(core.sessionNumber({ session: { live: true, number: 3 } }), 3);
  assert.equal(core.sessionNumber({ session: { live: false, number: 3 } }), 4);
});

test('core: the QR code is an SVG of the payload, and the journal text is escaped', () => {
  const svg = core.qrSvg(CREATED.qrText, { label: 'QR "TTT"' });
  assert.match(svg, /^<svg [^>]*viewBox="0 0 (\d+) \1"/);
  assert.match(svg, /<path d="M\d/);
  assert.match(svg, /aria-label="QR &quot;TTT&quot;"/);
  const html = core.transcriptHtml([{ id: 'a', t0: '2026-12-19T10:00:01.000Z', label: 'Isra <b>', text: 'I <script>', unsure: true }]);
  assert.match(html, /10:00:01/);
  assert.ok(html.includes('Isra &lt;b&gt; (?)'));
  assert.ok(!html.includes('<script>'));
});

function fakeWriter() {
  const sent = [];
  return { sent, online: true, pid: 'p-1', st: { session: { live: false, number: 1 } }, token: () => 'GMTOKEN', send: async (type, body, opts) => { sent.push({ type, body, opts }); return { id: 'e1' }; } };
}

test('the GM starts the scribe: session.start without secrets, the session kept in this browser', async () => {
  await game.settings.set('tabula-foundry', 'scribe', 'http://scribe.test');
  await game.settings.set('tabula-foundry', 'server', 'http://lil.test');
  const w = fakeWriter();
  const sc = new Scribe({ writer: w });
  const { f } = fakeFetch([['POST', /\/apps$/, 201, { id: 'a1', token: 'lilapp.p-1.a1.s' }], ['POST', /\/sessions$/, 201, CREATED], ['GET', /\/sessions\/Xq3$/, 200, { devices: [{ seat: 's1', live: true }], sources: [{ kind: 'central' }], segments: 0 }]]);
  globalThis.fetch = f;
  await sc.start();
  clearInterval(sc.pollTimer);
  assert.equal(sc.error, null);
  assert.equal(w.sent[0].type, 'session.start');
  assert.deepEqual(w.sent[0].body, { number: 2, transcript: { whip: CREATED.whip, listen: LISTEN } });
  assert.deepEqual(w.sent[0].opts, { to: ['table'] });
  assert.ok(!JSON.stringify(w.sent).includes('m.x') && !JSON.stringify(w.sent).includes('c.x'), 'no tokens in the log');
  assert.equal(game.settings.get('tabula-foundry', 'scribeSession').control, 'm.x');
  const ctx = sc.context(true);
  assert.equal(ctx.running, true);
  assert.match(ctx.qr, /^<svg/);
  assert.deepEqual(ctx.links.map((l) => [l.seat, l.state]), [['master', 'off'], ['s1', 'off']]);
  await sc.refresh();
  clearInterval(sc.pollTimer);
  assert.deepEqual(sc.context(true).links.map((l) => l.state), ['off', 'listening']);
  assert.equal(sc.context(true).micOn, true);
});

test('the live transcript, a correction, and a journal entry per session', async () => {
  await game.settings.set('tabula-foundry', 'scribeOut', 'journal');
  const w = fakeWriter();
  const sc = new Scribe({ writer: w });
  globalThis.fetch = fakeFetch([['POST', /\/apps$/, 201, { id: 'a1', token: 'lilapp.x' }], ['POST', /\/sessions$/, 201, CREATED]]).f;
  await sc.start();
  clearInterval(sc.pollTimer);
  const ws = FakeWS.last;
  await tick();
  assert.deepEqual(ws.sent[0], { t: 'hello', token: 'm.x' });
  ws.emit({ t: 'welcome', speakers, segments: [] });
  ws.emit(seg('b1', { speaker: 'GM', speakerIndex: 0, seat: null, role: 'master', attribution: 'diarization', speakerConfidence: 0.4 }));
  ws.emit(seg('b2'));
  const ctx = sc.context(true);
  assert.deepEqual(ctx.lines.map((l) => [l.label, l.unsure, l.colour]), [['GM', true, 0], ['Isra Kell', false, 1]]);
  // The GM picks who really said b1.
  globalThis.foundry.applications = { api: { DialogV2: { wait: async (o) => { assert.ok(o.buttons.some((b) => b.action === 'master')); return 's1'; } } } };
  await sc.fix('b1');
  assert.deepEqual(ws.sent.at(-1), { t: 'correct', segment: 'b1', seat: 's1' });
  assert.equal(sc.context(true).lines[0].label, 'Isra Kell', 'shown as corrected at once');
  sc.flushJournal();
  await sc.writeJournal();
  const j = game.journal.find((x) => x.getFlag('tabula-foundry', 'scribe') === 'Xq3');
  assert.ok(j, 'a journal entry for the session');
  assert.match(j.pages.contents[0].text.content, /line b2/);
  assert.equal(j.ownership.default, 0, 'the GMs only');
  // The session ends on the scribe: the section says so and forgets it.
  ws.emit({ type: 'session.end', session: 'Xq3' });
  await tick();
  assert.equal(sc.session, null);
  assert.equal(sc.notice, 'TABULA.Scribe.EndedByScribe');
});

test('chat cards: one per line for the GMs and the speaker\'s players; a correction updates it', async () => {
  await game.settings.set('tabula-foundry', 'scribeOut', 'chat');
  const sc = new Scribe({ writer: fakeWriter() });
  sc.session = { ...CREATED, scribe: 'http://scribe.test' };
  const msgs = [];
  globalThis.ChatMessage.create = async (d) => { const m = { id: `m${msgs.length}`, ...d, getFlag: (s, k) => d.flags?.[s]?.[k], update: async (u) => Object.assign(m, u) }; msgs.push(m); game.messages.push(m); return m; };
  sc.transcript.apply({ t: 'welcome', speakers, segments: [] });
  await sc.output(sc.transcript.apply(seg('c1')));
  assert.equal(msgs.length, 1);
  assert.deepEqual(msgs[0].whisper, ['gm1']);
  assert.match(msgs[0].content, /line c1/);
  await sc.output(sc.transcript.apply({ ...seg('c1', { speaker: 'GM', role: 'master', seat: null, rev: 1, attribution: 'manual' }), type: 'segment.update' }));
  assert.equal(msgs.length, 1, 'updated, not posted twice');
  assert.match(msgs[0].content, /GM/);
});

test('stop: the session ends, its app token is revoked, the section says how much was kept', async () => {
  const sc = new Scribe({ writer: fakeWriter() });
  sc.session = { ...CREATED, appId: 'a1', scribe: 'http://scribe.test', sequencer: 'http://lil.test', pid: 'p-1' };
  const { f, calls } = fakeFetch([['DELETE', /\/sessions\/Xq3$/, 200, { segments: 5, logged: 5 }], ['DELETE', /\/apps\/a1$/, 200, {}]]);
  globalThis.fetch = f;
  await sc.stop();
  assert.deepEqual(calls.map((c) => `${c.method} ${c.url}`), ['DELETE http://scribe.test/sessions/Xq3', 'DELETE http://lil.test/tabula/parties/p-1/apps/a1']);
  assert.equal(calls[0].headers.authorization, 'Bearer m.x');
  assert.equal(sc.session, null);
  assert.match(sc.notice, /StoppedLogged/);
  assert.deepEqual(game.settings.get('tabula-foundry', 'scribeSession'), {});
});
