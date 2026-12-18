// Tabula for Foundry 0.2: signing in (a refused device grant said at once, the token refreshed
// before it ends), the party picker, a Foundry player's order to a bastion (held for the GM, then
// committed as the character's), sealed copies for AOTM players' devices, and the Table tab on
// Foundry 12's and 13's sidebars.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { install, addActor } from './fake-foundry.mjs';
import { makeDeviceKeys, openHandout } from '../vendor/tabula/index.js';

const fixture = (f) => JSON.parse(readFileSync(new URL(`./fixtures/${f}`, import.meta.url)));
const GM = { id: 'gm1', name: 'GM', isGM: true, active: true };
const WEN = { id: 'wen', name: 'Wenna', isGM: false, active: true };
install({ system: 'dnd5e', users: [GM, WEN] });
const S = await import('../scripts/settings.js');
S.registerSettings();
const b64 = (o) => Buffer.from(JSON.stringify(o)).toString('base64url');
const jwt = (claims) => `${b64({ alg: 'none' })}.${b64(claims)}.`;
const now = () => Math.floor(Date.now() / 1000);

/** A fetch that answers like Zitadel: discovery, the device endpoint, and a token endpoint. */
function fakeIdp(tokenAnswer) {
  const calls = [];
  globalThis.fetch = async (url, init = {}) => {
    calls.push({ url: String(url), body: String(init.body || '') });
    const json = (status, body) => ({ ok: status < 300, status, json: async () => body });
    if (String(url).endsWith('/.well-known/openid-configuration')) return json(200, { token_endpoint: 'https://idp/token', device_authorization_endpoint: 'https://idp/device', authorization_endpoint: 'https://idp/auth' });
    if (String(url) === 'https://idp/device') return json(200, { device_code: 'dc', user_code: 'ABCD-EFGH', verification_uri: 'https://idp/device', interval: 5, expires_in: 300 });
    if (String(url) === 'https://idp/token') return tokenAnswer(new URLSearchParams(String(init.body)));
    return json(404, {});
  };
  return calls;
}

test('sign-in with a code: a refused grant is said at once, before any code is shown', async () => {
  const auth = await import('../scripts/auth.js');
  fakeIdp(() => ({ ok: false, status: 400, json: async () => ({ error: 'unauthorized_client', error_description: 'grant_type device_code not allowed' }) }));
  let shown = false;
  await assert.rejects(auth.deviceSignIn({ issuer: 'https://idp-a', clientId: '336784454796257311', onCode: () => { shown = true; } }), (e) => e.code === 'device-off');
  assert.equal(shown, false, 'no code that could never work');
  assert.equal(auth.refusal({ error: 'invalid_client', error_description: 'grant type not allowed for client' }).code, 'device-off');
  assert.equal(auth.refusal({ error: 'access_denied' }).code, 'denied');
  assert.equal(auth.refusal({ error: 'server_error' }).code, 'device');
});

test('the token is refreshed before it ends when a refresh token is kept; without one, it is kept until it ends', async () => {
  const auth = await import('../scripts/auth.js');
  const soon = jwt({ preferred_username: 'mira', exp: now() + 120 });
  const later = jwt({ preferred_username: 'mira', exp: now() + 3600 });
  const calls = fakeIdp((p) => ({ ok: true, status: 200, json: async () => (p.get('grant_type') === 'refresh_token' ? { id_token: later, refresh_token: 'r2' } : {}) }));
  await S.set('token', soon);
  await S.set('refresh', 'r1');
  assert.ok(auth.timeLeft(soon) < auth.REFRESH_AHEAD);
  assert.equal(await auth.currentToken({ issuer: 'https://idp-b', clientId: 'x' }), later, 'refreshed ahead of its end');
  assert.equal(S.get('refresh'), 'r2');
  assert.ok(calls.some((c) => c.body.includes('grant_type=refresh_token') && c.body.includes('refresh_token=r1')));
  await S.set('token', soon);
  await S.set('refresh', '');
  assert.equal(await auth.currentToken({ issuer: 'https://idp-b', clientId: 'x' }), soon, 'no refresh token: the old one while it lasts');
  await S.set('token', jwt({ preferred_username: 'mira', exp: now() - 10 }));
  assert.equal(await auth.currentToken({ issuer: 'https://idp-b', clientId: 'x' }), null, 'ended');
});

test('the party picker: the user\'s parties from the server (only those mastered can be picked); else those linked before', async () => {
  globalThis.foundry.applications = { api: { DialogV2: class {} } };
  const { partyChoices, myParties } = await import('../scripts/dialogs.js');
  const mine = [
    { id: 'p-crows', name: 'Crows', role: 'master', model: 'dnd-5.2', seats: [] },
    { id: 'p-other', name: 'Ana\'s table', role: 'player', model: 'dnd-5.2', seats: ['s2'] },
    { id: 'p-blades', name: 'Lamplighters', role: 'master', model: 'blades', seats: [] },
  ];
  const c = partyChoices(mine, [{ id: 'p-old', name: 'Old' }], 'p-crows', 'dnd-5.2');
  assert.deepEqual(c.map((x) => [x.id, x.master, x.other, x.selected]), [['p-crows', true, false, true], ['p-other', false, false, false], ['p-blades', true, true, false]]);
  assert.deepEqual(partyChoices(null, [{ id: 'p-old', name: 'Old' }], '', null).map((x) => x.id), ['p-old'], 'an older server: those linked before');
  let asked = null;
  globalThis.fetch = async (url, init) => { asked = { url, auth: init.headers.authorization }; return { ok: true, json: async () => ({ user: 'mira', parties: mine }) }; };
  assert.equal((await myParties('https://lil.example/', 'T')).length, 3);
  assert.deepEqual(asked, { url: 'https://lil.example/tabula/parties?mine=1', auth: 'Bearer T' });
  globalThis.fetch = async () => ({ ok: false, status: 404, json: async () => ({}) });
  assert.equal(await myParties('https://lil.example', 'T'), null);
});

test('a Foundry player\'s order to a bastion: held for the GM, refused if not theirs, committed as their character\'s', async () => {
  const { Tabula } = await import('../scripts/module.js');
  const { Writer } = await import('../scripts/writer.js');
  const { Bastions, loadRules } = await import('../scripts/bastion.js');
  const ctxFor = await loadRules(async (p) => readFileSync(new URL(`../vendor/openbastion/${p}`, import.meta.url), 'utf8'));
  const log = fixture('ob-bastion-log.json');
  const seats = log.filter((e) => e.type === 'party.sync').at(-1).body.seats;
  const cid = seats[0].character.id;
  const actor = addActor({ ...fixture('dnd5e-actor.json'), _id: 'actorWenna000000', name: 'Wenna', ownership: { default: 0, wen: 3 } });
  await S.set('party', { id: log[0].party, name: 'Thistle', model: 'dnd-5.2' });
  await S.set('links', { [actor.id]: { seat: seats[0].seat, character: cid, holder: 'foundry' } });
  const w = new Writer();
  const sent = [];
  w.status = { code: 'online' };
  w.schedule = () => {};
  w.send = async (type, body, opts = {}) => { sent.push({ type, body, opts }); return { id: `sent-${sent.length}` }; };
  w.table = { client: { st: { rev: log.length, seats, keys: {}, calendar: { now: { t: {} } }, master: { user: 'mira' }, holdings: {} } }, o: { model: JSON.parse(readFileSync(new URL('../vendor/models/dnd-5.2.json', import.meta.url))) } };
  w.bastions = new Bastions({ model: () => w.model, seats: () => w.st.seats, ctxFor });
  for (const e of log) w.take(e);
  await S.set('view', w.buildView());
  const app = new Tabula();
  app.writer = w;
  app.isWriter = () => true;
  const hid = S.get('view').bastions[0].id;
  const facs = S.get('view').bastions[0].facilities;
  const garden = facs.find((f) => f.type === 'herbgarden');
  const keep = facs.find((f) => f.owner !== cid);

  assert.equal(app.seatOfUser('wen').character, cid, 'Wenna plays the seat of her linked actor');
  // The player's client sends it on the module's socket; the writer holds it for the GM.
  const emitted = [];
  globalThis.game.socket = { emit: (ch, m) => emitted.push(m) };
  globalThis.game.user = globalThis.game.users.get('wen');
  app.proposeOrder(hid, { op: 'order', fid: garden.id, order: 'brew' });
  assert.deepEqual(emitted[0], { t: 'bastion-order', user: 'wen', holding: hid, order: { op: 'order', fid: garden.id, order: 'brew' } });
  const ctxPlayer = app.bastionContext(hid);
  assert.equal(ctxPlayer.b.facilities.find((f) => f.id === garden.id).mine, true, 'her facility is hers in her window');
  globalThis.game.user = globalThis.game.users.get('gm1');
  await app.holdOrder(emitted[0]);
  assert.equal(S.get('orders').length, 1);
  assert.equal(S.get('orders')[0].by, cid);
  // Not hers: refused with a whisper, nothing held.
  ChatMessage.created.length = 0;
  await app.holdOrder({ user: 'wen', holding: hid, order: { op: 'order', fid: keep.id, order: Object.keys({})[0] || null } });
  assert.equal(S.get('orders').length, 1);
  assert.deepEqual(ChatMessage.created[0].whisper, ['wen']);
  // The GM's Pending list, then Accept: committed as Wenna's character.
  const ctxGM = app.bastionContext(hid);
  assert.equal(ctxGM.held.length, 1);
  assert.match(ctxGM.held[0].text, /Herb garden → Brew potions/);
  await app.decideOrder(S.get('orders')[0].id, true);
  assert.deepEqual(sent.at(-1).body.order, { op: 'order', fid: garden.id, order: 'brew', by: cid });
  assert.equal(S.get('orders').length, 0);
});

test('a sealed handout: a sealed copy for every device of an AOTM player; a Foundry-only seat is addressed but has none', async () => {
  const { sealRecipients, sealPlan } = await import('../scripts/writer.js');
  const { sealHandout } = await import('../vendor/tabula/index.js');
  const mira = await makeDeviceKeys('mira-fvtt', 'Foundry');
  const adaPhone = await makeDeviceKeys('ada-phone', 'AOTM');
  const adaTab = await makeDeviceKeys('ada-tab', 'AOTM');
  const st = { master: { user: 'mira' }, seats: [{ seat: 's2', user: 'bo' }, { seat: 's3', user: 'ada' }], keys: { mira: [mira.public], ada: [adaPhone.public, adaTab.public] } };
  assert.deepEqual(sealPlan(st, ['s2', 's3']), { sealed: ['s3'], keyless: ['s2'] });
  const rec = sealRecipients(st, ['s2', 's3']);
  assert.deepEqual(rec.map((r) => [r.to, r.keys.length]), [['master', 1], ['seat:s3', 2]]);
  const { sealed } = await sealHandout(mira, 'h-1', { title: 'For Ada', text: 'The key is under the stair.' }, rec);
  for (const k of [adaPhone, adaTab, mira]) assert.equal((await openHandout(k, 'h-1', sealed, mira.public)).content.text, 'The key is under the stair.', `${k.kid} opens it`);
});

test('the Table tab: on Foundry 13\'s sidebar (before Settings), and on Foundry 12\'s', async () => {
  const { registerTab } = await import('../scripts/sidebar.js');
  // Foundry 13: foundry.applications.sidebar, with Sidebar.TABS.
  class AbstractSidebarTab { static DEFAULT_OPTIONS = {}; }
  const Sidebar = { TABS: { chat: { icon: 'c' }, actors: { icon: 'a' }, settings: { icon: 's' } } };
  globalThis.CONFIG.ui = {};
  globalThis.foundry.applications = { sidebar: { Sidebar, AbstractSidebarTab }, api: { HandlebarsApplicationMixin: (C) => class extends C {} } };
  globalThis.game.release = { generation: 13 };
  registerTab({ context: () => ({}), bind: () => {} });
  assert.deepEqual(Object.keys(Sidebar.TABS), ['chat', 'actors', 'tabula', 'settings']);
  assert.equal(CONFIG.ui.tabula.tabName, 'tabula');
  assert.deepEqual(CONFIG.ui.tabula.PARTS.main.template, 'modules/tabula-foundry/templates/table.hbs');
  // Foundry 12: the global Sidebar's getData gets the tab; the tab is a SidebarTab.
  globalThis.game.release = { generation: 12 };
  globalThis.foundry.applications = {};
  globalThis.foundry.utils.mergeObject = (a, b) => ({ ...a, ...b });
  globalThis.Sidebar = class { getData() { return { tabs: { chat: {}, settings: {} } }; } };
  globalThis.SidebarTab = class { static get defaultOptions() { return {}; } };
  globalThis.CONFIG.ui = {};
  registerTab({ context: () => ({}), bind: () => {} });
  assert.deepEqual(Object.keys(new globalThis.Sidebar().getData().tabs), ['chat', 'tabula', 'settings']);
  assert.equal(CONFIG.ui.tabula.defaultOptions.id, 'tabula');
});

test('a client id stored as a number (its last digits lost) is the default again', async () => {
  await S.set('clientId', 336784454796257311);
  assert.equal(S.clientId(), '336784454796257311');
  await S.set('clientId', '336784454796257300');
  assert.equal(S.clientId(), '336784454796257311', 'as Foundry gives it back: a string of the rounded number');
  await S.set('clientId', '123456');
  assert.equal(S.clientId(), '123456');
  await S.set('clientId', '');
  assert.equal(S.clientId(), '336784454796257311');
});
