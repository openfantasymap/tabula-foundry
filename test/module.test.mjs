// The module's logic in Node, with a minimal fake Foundry (fake-foundry.mjs): mapping changes to
// effects and effects to updates per system, echo suppression, the GM election, receipts.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { install, addActor, addJournal } from './fake-foundry.mjs';
import { electWriter } from '../scripts/core/election.js';
import { bookFor, readSlots, diffSlots, planFor, pairTransfers, emptyPlan } from '../scripts/core/sheets.js';
import { formulaFor, judge, freeRoll, freeOutcome, slotByLabel } from '../scripts/core/rolls.js';
import { adapterFor } from '../scripts/systems/index.js';
import { describeEntry } from '../scripts/core/describe.js';
import { makeDeviceKeys, openHandout } from '../vendor/tabula/index.js';

const fixture = (f) => JSON.parse(readFileSync(new URL(`./fixtures/${f}`, import.meta.url)));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const cid = 'c1';

test('the writer is one active GM, preferring a signed-in one, then the lowest id', () => {
  const u = (id, isGM, active = true) => ({ id, isGM, active });
  assert.equal(electWriter([u('p1', false), u('p2', false)]), null, 'no GM: nobody writes');
  assert.equal(electWriter([u('gB', true), u('gA', true), u('p1', false)]).id, 'gA');
  assert.equal(electWriter([u('gB', true), u('gA', true)], { gB: true }).id, 'gB', 'the signed-in GM first');
  assert.equal(electWriter([u('gB', true), u('gA', true, false)]).id, 'gB', 'an absent GM does not count');
});

test('Blades: a change on the sheet becomes canonical effects (stress set, coin adjusted, items, trauma)', () => {
  const book = bookFor('blades-in-the-dark');
  const a = fixture('blades-actor.json');
  const b = structuredClone(a);
  b.system.stress.value = '7';
  b.system.coins = 4;
  b.system.trauma.list.cold = true;
  b.items.push({ _id: 'It9zzzzzzzzzzzzz', name: 'Spyglass', type: 'item', system: { num_available: 1 } });
  b.items = b.items.filter((i) => i.name !== 'A blade or two');
  const fx = diffSlots(book, readSlots(book, a), readSlots(book, b), cid);
  const by = (op, k) => fx.find((x) => x.op === op && (x.field === k || x.condition === k || x.item?.name === k));
  assert.deepEqual(by('set', 'tracks.stress').value, 7, 'stress overflows into trauma, so it is set');
  assert.equal(by('adjust', 'currencies.coin').delta, 2);
  assert.ok(by('condition.add', 'cold'));
  assert.equal(by('item.add', 'Spyglass').item.qty, 1);
  assert.ok(by('item.remove', 'A blade or two'));
  assert.equal(fx.length, 5);
});

test('Blades: effects become Foundry updates on source fields (strings, as the system keeps them) and new items', () => {
  const book = bookFor('blades-in-the-dark');
  const a = fixture('blades-actor.json');
  const plan = planFor(book, adapterFor('blades-in-the-dark'), a, [
    { op: 'adjust', target: { character: cid }, field: 'tracks.stress', delta: 5 },
    { op: 'adjust', target: { character: cid }, field: 'currencies.coin', delta: -1 },
    { op: 'item.add', target: { character: cid }, item: { kind: 'item', id: 'rope', name: 'Rope', qty: 1 } },
  ], 'e-1');
  assert.equal(plan.update['system.stress.value'], '0', 'stress 5 + 5 reaches 9: a trauma, and stress back to 0');
  assert.equal(plan.update['system.trauma.value'], '2');
  assert.equal(plan.update['system.coins'], '1');
  assert.equal(plan.create.length, 1);
  assert.equal(plan.create[0].name, 'Rope');
  assert.match(plan.create[0]._id, /^[A-Za-z0-9]{16}$/);
  const again = planFor(book, null, a, [
    { op: 'adjust', target: { character: cid }, field: 'tracks.stress', delta: 5 },
    { op: 'adjust', target: { character: cid }, field: 'currencies.coin', delta: -1 },
    { op: 'item.add', target: { character: cid }, item: { kind: 'item', id: 'rope', name: 'Rope', qty: 1 } },
  ], 'e-1');
  assert.equal(again.create[0]._id, plan.create[0]._id, 'the same entry gives the same item id everywhere');
  assert.throws(() => planFor(book, null, a, [{ op: 'adjust', target: { character: cid }, field: 'currencies.coin', delta: -10 }], 'e-2'), /coin/i, 'not enough coin: refused, nothing done');
});

test('D&D 5e: conditions are status effects; hit points, money and quantities are source fields', () => {
  const book = bookFor('dnd5e');
  const ad = adapterFor('dnd5e');
  const a = fixture('dnd5e-actor.json');
  const b = structuredClone(a);
  b.system.attributes.hp.value = 14;
  b.system.currency.gp = 200;
  b.effects.push({ _id: 'e1', name: 'Prone', statuses: ['prone'] });
  b.items.find((i) => i.name === 'Rope').system.quantity = 3;
  const fx = diffSlots(book, readSlots(book, a, ad), readSlots(book, b, ad), cid);
  assert.deepEqual(fx.map((x) => [x.op, x.field || x.condition || x.item?.name, x.delta ?? x.item?.qty ?? true]).sort(), [
    ['adjust', 'currencies.gp', -12], ['adjust', 'tracks.hp', -7], ['condition.add', 'prone', true], ['item.add', 'Rope', 1],
  ].sort());
  const plan = planFor(book, ad, a, [
    { op: 'adjust', target: { character: cid }, field: 'tracks.hp', delta: -5 },
    { op: 'condition.add', target: { character: cid }, condition: 'poisoned' },
    { op: 'item.remove', target: { character: cid }, item: { kind: 'item', id: 'rope', name: 'Rope', qty: 2 } },
  ], 'e-3');
  assert.equal(plan.update['system.attributes.hp.value'], 16);
  assert.deepEqual(plan.statuses, [{ id: 'poisoned', active: true }]);
  assert.equal(Object.keys(plan.update).some((k) => k.includes('conditions')), false, 'no made-up condition fields');
  assert.ok(plan.deleteItems.length === 1 || plan.updateItems.length === 1, 'the rope goes');
});

test('what one character lost and another gained in the same moment is a transfer', () => {
  const { transfers, rest } = pairTransfers([
    { cid: 'a', effects: [{ op: 'item.remove', item: { id: 'rope', name: 'Rope', qty: 1 } }, { op: 'adjust', field: 'currencies.gp', delta: -5 }] },
    { cid: 'b', effects: [{ op: 'item.add', item: { id: 'rope', name: 'Rope', qty: 1 } }, { op: 'adjust', field: 'currencies.gp', delta: 5 }, { op: 'adjust', field: 'tracks.hp', delta: -1 }] },
  ]);
  assert.deepEqual(transfers, [{ from: 'a', to: 'b', items: [{ kind: 'item', id: 'rope', name: 'Rope', qty: 1 }, { kind: 'currency', id: 'gp', qty: 5 }] }]);
  assert.deepEqual(rest, [{ cid: 'b', effects: [{ op: 'adjust', field: 'tracks.hp', delta: -1 }] }]);
});

test('rolls: slot dice as Foundry formulas, judged with AOTM\'s rules; free rolls from a system\'s card', () => {
  assert.equal(formulaFor('pool:d6', 2), '2d6kh');
  assert.equal(formulaFor('pool:d6', 0), '2d6kl');
  assert.equal(formulaFor('1d20+', 5), '1d20 + 5');
  assert.equal(formulaFor('1d20+', -1), '1d20 - 1');
  assert.equal(judge('pool:d6', 2, undefined, [6, 6]).outcome, 'critical');
  assert.equal(judge('pool:d6', 0, undefined, [6, 3]).outcome, 'failure', 'zero dice: the lowest of two');
  assert.equal(judge('1d20+', 5, 15, [10]).outcome, 'success');
  assert.equal(judge('1d20+', 5, 15, [9]).outcome, 'failure');
  const roll = { total: 17, dice: [{ number: 1, faces: 20, results: [{ result: 12, active: true }] }] };
  assert.deepEqual(freeRoll(roll).roll, { mode: 'declared', dice: '1d20+5', results: [12], value: 17, read: 'sum' });
  assert.equal(freeOutcome('pool:d6', [4, 2], 4), 'partial');
  assert.equal(freeOutcome('1d20+', [12], 17, 15), 'success');
  assert.equal(slotByLabel(bookFor('blades-in-the-dark'), '<h2>Prowl</h2> Risky / Standard').id, 'roll.prowl');
  assert.equal(adapterFor('dnd5e').rollSlot({ flags: { dnd5e: { roll: { type: 'skill', skillId: 'ste' } } } }, bookFor('dnd5e')).id, 'roll.stealth');
  assert.equal(adapterFor('dnd5e').rollSlot({ flags: { dnd5e: { roll: { type: 'save', abilityId: 'wis' } } } }, bookFor('dnd5e')).id, 'roll.save-wis');
});

test('every supported system has a slot book, with a Foundry format', () => {
  for (const s of ['dnd5e', 'blades-in-the-dark', 'sta', 'pf1', 'pf2e', 'CoC7', 'scum-and-villainy', 'mosh']) {
    const book = bookFor(s);
    assert.ok(book, s);
    assert.ok(book.model.formats.some((f) => f.id.startsWith('foundry:')), `${s} has a Foundry format`);
  }
  assert.equal(bookFor('some-other-system'), null, 'other systems: the generic fallback');
});

test('history lines read well', () => {
  const names = { master: 'the GM', seat: (s) => ({ s1: 'Isra' })[s] || s, character: () => 'Isra', slot: (id) => id.split('.').pop() };
  const t = (k, d) => `${k}${d ? JSON.stringify(d) : ''}`;
  const l = describeEntry({ type: 'event.raise', mode: 'commit', from: { role: 'master' }, body: { event: 'slot', target: { character: 'c1' }, effects: [{ op: 'adjust', field: 'tracks.stress', delta: 2 }] } }, names, t);
  assert.equal(l.text, 'stress +2 → Isra');
  assert.equal(describeEntry({ type: 'receipt', body: {} }, names, t), null);
});

// ------------------------------------------------------------------ with the fake Foundry

async function writerWith({ system = 'blades-in-the-dark', holder = 'foundry', users } = {}) {
  install({ system, ...(users ? { users } : {}) });
  const { registerSettings, set } = await import('../scripts/settings.js');
  registerSettings();
  const { Writer, worldTag } = await import('../scripts/writer.js');
  const sheet = fixture(system === 'dnd5e' ? 'dnd5e-actor.json' : 'blades-actor.json');
  const actor = addActor({ ...sheet, _id: 'actorPell0000000', name: 'Pell' });
  await set('party', { id: 'p1', name: 'Crows' });
  await set('links', { [actor.id]: { seat: 's2', character: 'c2', holder } });
  await actor.setFlag('tabula-foundry', 'stamp', { p1: 0 });
  const w = new Writer();
  const sent = [];
  w.status = { code: 'online' };
  w.schedule = () => {};
  w.send = async (type, body, opts = {}) => { sent.push({ type, body, opts }); return { id: `sent-${sent.length}` }; };
  const entries = [];
  w.table = { client: { st: { rev: 0, seats: [{ seat: 's2', user: 'bo', character: { id: 'c2', name: 'Pell' } }], keys: {}, calendar: { now: { t: {} } }, master: { user: 'mira' } } }, o: { model: bookFor(system).model } };
  const add = (e) => { e.seq = entries.length + 1; entries.push(e); w.take(e); w.table.client.st.rev = e.seq; return e; };
  return { w, actor, sent, add, worldTag, entries: () => entries };
}

const raise = (id, effects, extra = {}) => ({ id, type: 'event.raise', mode: 'commit', from: { role: 'master', user: 'mira' }, to: ['master', 'seat:s2'], body: { event: 'slot', target: { character: 'c2' }, effects }, ...extra });

test('table → actor: committed changes apply once, after the stamp; Foundry-made ones are not applied again; receipts', async () => {
  const { w, actor, sent, add, worldTag } = await writerWith();
  add(raise('m-1', [{ op: 'adjust', target: { character: 'c2' }, field: 'currencies.coin', delta: 3 }]));
  add(raise(`fvtt-${worldTag()}-s-abc`, [{ op: 'adjust', target: { character: 'c2' }, field: 'currencies.coin', delta: 100 }]));
  add(raise('m-2', [{ op: 'adjust', target: { character: 'c2' }, field: 'currencies.coin', delta: -50 }]));
  await w.applyToActors();
  assert.equal(actor.toObject().system.coins, '5', '2 + 3; the Foundry-made +100 is already on the sheet; -50 is refused');
  assert.equal(actor.getFlag('tabula-foundry', 'stamp').p1, 3);
  const receipts = sent.filter((x) => x.type === 'receipt');
  assert.deepEqual(receipts.map((r) => [r.body.state, r.body.refs, r.body.character]), [['applied', ['m-1'], 'c2'], ['refused', ['m-2'], 'c2']]);
  assert.deepEqual(receipts[0].opts.to, ['master', 'seat:s2']);
  // Again (a reload, a second pass): nothing twice.
  await w.applyToActors();
  assert.equal(actor.toObject().system.coins, '5');
});

test('table → actor: an accepted proposal applies at its accept; an AOTM-held actor mirrors without receipts', async () => {
  const { w, actor, sent, add } = await writerWith({ holder: 'aotm' });
  add({ id: 'bo-1', type: 'event.raise', mode: 'propose', from: { role: 'player', user: 'bo', seat: 's2' }, to: ['master', 'seat:s2'], body: { event: 'request', target: { character: 'c2' }, effects: [{ op: 'adjust', target: { character: 'c2' }, field: 'tracks.stress', delta: -2 }] } });
  await w.applyToActors();
  assert.equal(actor.toObject().system.stress.value, '5', 'a proposal changes nothing');
  add({ id: 'm-acc', type: 'accept', mode: 'commit', from: { role: 'master' }, to: ['table'], body: { ref: 'bo-1' } });
  await w.applyToActors();
  assert.equal(actor.toObject().system.stress.value, '3');
  assert.equal(sent.filter((x) => x.type === 'receipt').length, 0, 'the AOTM app answers for its sheet');
});

test('Foundry → table: the GM\'s edit is one event.raise; the module\'s own updates are never sent back (no echo)', async () => {
  const { w, actor, sent } = await writerWith();
  const { ActorWatch } = await import('../scripts/actors.js');
  const app = { writer: w, isWriter: () => true };
  const watch = new ActorWatch(app);
  watch.install();
  watch.snapshot();
  await actor.update({ 'system.stress.value': '6', 'system.coins': '4' });
  await sleep(700);
  const raised = sent.filter((x) => x.type === 'event.raise');
  assert.equal(raised.length, 1);
  assert.deepEqual(raised[0].body.effects.map((e) => [e.field, e.delta ?? e.value]).sort(), [['currencies.coin', 2], ['tracks.stress', 6]]);
  assert.match(raised[0].opts.id, /^fvtt-testworld-s-/, 'marked as made on this world\'s sheet');
  // The table's change applied by the module: hooks fire, nothing is sent.
  const plan = planFor(bookFor('blades-in-the-dark'), null, actor.toObject(), [{ op: 'adjust', target: { character: 'c2' }, field: 'currencies.coin', delta: 1 }], 'm-9');
  assert.equal(emptyPlan(plan), false);
  await w.applyPlan(actor, plan);
  await sleep(1500);
  assert.equal(sent.filter((x) => x.type === 'event.raise').length, 1, 'no echo');
  assert.equal(actor.toObject().system.coins, '5');
  // And a later edit is a change again, from the right starting point.
  await actor.update({ 'system.coins': '6' });
  await sleep(700);
  const last = sent.filter((x) => x.type === 'event.raise').pop();
  assert.deepEqual(last.body.effects.map((e) => [e.field, e.delta]), [['currencies.coin', 1]]);
});

test('Foundry → table: a status effect toggled by the module (no options to mark it) is not sent back either', async () => {
  const { w, actor, sent } = await writerWith({ system: 'dnd5e' });
  const { ActorWatch } = await import('../scripts/actors.js');
  const watch = new ActorWatch({ writer: w, isWriter: () => true });
  watch.install();
  watch.snapshot();
  const plan = planFor(bookFor('dnd5e'), adapterFor('dnd5e'), actor.toObject(), [{ op: 'condition.add', target: { character: 'c2' }, condition: 'prone' }], 'm-1');
  await w.applyPlan(actor, plan);
  await sleep(1500);
  assert.equal(sent.length, 0);
  assert.ok(actor.toObject().effects.some((e) => e.statuses.includes('prone')));
});

// ------------------------------------------------------------------ handouts

const MOD = 'tabula-foundry';
const GM = { id: 'gm1', name: 'GM', isGM: true, active: true };
const BO = { id: 'bo', name: 'Bo', isGM: false, active: true };

/**
 * A writer at a table with two seats: s2 played in Foundry by Bo (he owns the actor Pell, linked
 * to it), s3 played only on AOTM (Ada: no Foundry user, no linked actor). Bo is every Foundry
 * player in the world. The log is a list kept here: what the writer posts lands in it, as the
 * server would put it, and the master's device keys are real (sealing and opening are).
 */
async function handoutTable() {
  const t = await writerWith({ users: [GM, BO] });
  const { w, actor, add } = t;
  actor._data.ownership = { default: 0, bo: 3 };
  const keys = await makeDeviceKeys('mira-fvtt', 'Foundry');
  const st = w.table.client.st;
  st.seats.push({ seat: 's3', user: 'ada', character: { id: 'c3', name: 'Ada' } });
  st.keys = { mira: [keys.public] };
  const client = {
    st, keys,
    draft: (type, body, opts = {}) => ({ id: opts.id, type, mode: 'commit', from: { role: 'master', user: 'mira' }, to: opts.to || ['table'], body }),
  };
  const table = { client, o: w.table.o, open: async (e) => openHandout(keys, e.id, e.body.sealed, keys.public) };
  const { Writer } = await import('../scripts/writer.js');
  const { set } = await import('../scripts/settings.js');
  /** The writer as it is after a (re)load of the GM's client: the same log, nothing in memory. */
  const writer = (prev) => {
    const x = prev || new Writer();
    x.status = { code: 'online' };
    x.schedule = () => {};
    x.table = table;
    x.post = async (d) => add(structuredClone(d));
    x.send = async (type, body, opts = {}) => x.post(client.draft(type, body, opts));
    for (const e of t.entries()) x.take(e);
    return x;
  };
  await set('processed', { party: 'p1', seq: 0 });
  return { ...t, w: writer(w), writer, set };
}

test('Send a handout to a Foundry player\'s seat: his sealed journal entry, the GM\'s list; nothing twice after a reload', async () => {
  const t = await handoutTable();
  const { w } = t;
  const handouts = await import('../scripts/handouts.js');
  const toBo = await w.sendHandout({ title: 'The fence\'s ledger', text: 'Page 3: Pell owes 2 coin.', html: '<p>Page 3: Pell owes <b>2</b> coin.</p>', seats: ['s2'] });
  const toAll = await w.sendHandout({ title: 'A city map', text: 'Doskvol, the docks.' });
  const toAda = await w.sendHandout({ title: 'Ada\'s letter', text: 'For Ada only.', seats: ['s3'] });
  assert.match(toBo.id, /^fvtt-testworld-/, 'sent from this world');
  assert.deepEqual(toBo.to, ['master', 'seat:s2']);
  assert.ok(toBo.body.sealed && !toBo.body.public, 'sealed in the log');
  await w.announce();

  const made = (e) => game.journal.filter((j) => j.getFlag(MOD, 'entry') === e.id);
  const [jBo] = made(toBo);
  assert.equal(made(toBo).length, 1, 'Bo\'s handout is a journal entry');
  const tabula = game.folders.find((f) => f.getFlag(MOD, 'handouts'));
  assert.equal(tabula.name, 'Tabula');
  assert.equal(jBo.folder, tabula.id, 'in the Tabula folder');
  assert.equal(jBo.name, 'The fence\'s ledger');
  assert.equal(jBo.getFlag(MOD, 'sealed'), true);
  assert.deepEqual(jBo.ownership, { default: 0, bo: 2 }, 'only Bo observes it (and the GM, as GM)');
  assert.match(jBo.pages.contents[0].text.content, /Pell owes <b>2<\/b> coin/, 'what was sealed, as sent');
  const [jAll] = made(toAll);
  assert.equal(jAll.ownership.default, 2, 'a public handout: everyone');
  const [jAda] = made(toAda);
  assert.deepEqual(jAda.ownership, { default: 0 }, 'an AOTM-only seat: no Foundry player sees it');

  // The Table tab's Handouts list.
  assert.deepEqual([...handouts.listFor(GM)].map((h) => [h.name, h.sealed]), [['Ada\'s letter', true], ['A city map', false], ['The fence\'s ledger', true]], 'the GM sees all three');
  assert.deepEqual([...handouts.listFor(BO)].map((h) => h.name), ['A city map', 'The fence\'s ledger'], 'Bo sees his and the public one');
  // A chat notice for those who can open it: Bo's whispered to him and the GMs; none for Ada's.
  const notices = ChatMessage.created.filter((m) => m.flags?.[MOD]?.notice);
  assert.deepEqual(notices.map((m) => [m.flags[MOD].entry, m.whisper ? [...m.whisper].sort() : 'all']), [[`${toBo.id}#note`, ['bo', 'gm1']], [`${toAll.id}#note`, 'all']]);

  // One more handout, and the GM reloads before the writer shows it: the new writer has nothing
  // of it in memory, opens it with the GM's device keys; and starting over makes nothing twice.
  const late = await w.sendHandout({ title: 'A second note', text: 'Meet at the bridge.', seats: ['s2'] });
  await t.set('processed', { party: 'p1', seq: 0 });
  const w2 = t.writer();
  await w2.announce();
  await w2.announce();
  assert.equal(game.journal.length, 4, 'four handouts, four journal entries');
  for (const e of [toBo, toAll, toAda, late]) assert.equal(made(e).length, 1, `${e.body.title} once`);
  assert.match(made(late)[0].pages.contents[0].text.content, /Meet at the bridge/, 'opened with the device keys');
  assert.equal(ChatMessage.created.filter((m) => m.flags?.[MOD]?.notice).length, 3, 'no notice twice');
});

test('a journal shown to some Foundry users is sealed for their seats, even when they are every Foundry player; only "all players" is public', async () => {
  const t = await handoutTable();
  const { w } = t;
  const handouts = await import('../scripts/handouts.js');
  const sentOut = [];
  w.sendHandout = async (h) => { sentOut.push(h); return { id: `h-${sentOut.length}` }; };
  const app = { writer: w, isWriter: () => true };
  const note = addJournal({ name: 'A note under the door', pages: [{ name: 'A note under the door', type: 'text', text: { content: '<p>They know.</p>' } }] });
  const last = () => sentOut[sentOut.length - 1];

  // The bug: shown to Bo only (Foundry's Show dialog: force, users [Bo]), Bo being every player.
  handouts.install(app);
  await CONFIG.JournalEntry.collection.show(note, { force: true, users: ['bo'] });
  await sleep(20);
  assert.equal(sentOut.length, 1, 'Journal.show is wrapped: it goes to the table');
  assert.deepEqual(last().seats, ['s2'], 'sealed for Bo\'s seat; not the table, not Ada');
  assert.equal(last().text, 'They know.');
  assert.match(last().html, /They know/);

  // Users as documents, a GM among them: the same, the GM adds no seat.
  await handouts.shown(app, note, { force: true, users: [BO, GM] });
  assert.deepEqual(last().seats, ['s2']);
  // Shown to the GM alone: no seat, nothing sent.
  await handouts.shown(app, note, { force: true, users: ['gm1'] });
  assert.equal(sentOut.length, 2);

  // Without force, to those who may see it: nobody yet; then Bo, as an observer.
  await handouts.shown(app, note, {});
  assert.equal(sentOut.length, 2, 'nobody can see it: nothing sent');
  note._data.ownership.bo = 2;
  await handouts.shown(app, note, {});
  assert.deepEqual(last().seats, ['s2'], 'the observers\' seats, sealed (not chosen as everyone)');

  // A page shown to Bo: that page, sealed for him.
  const page = note.pages.contents[0];
  await handouts.shown(app, page, { force: true, users: ['bo'] });
  assert.deepEqual(last().seats, ['s2']);

  // "All players" (force, no users): the GM chose everyone, so the whole table, AOTM seats too.
  await handouts.shown(app, note, { force: true, users: [] });
  assert.equal(last().seats, undefined, 'public: to the table');
  assert.equal(last().title, 'A note under the door');
  assert.equal(sentOut.filter((h) => !h.seats).length, 1, 'only the "all players" show went public');
  assert.ok(sentOut.every((h) => !(h.seats || []).includes('s3')), 'Ada\'s AOTM-only seat never got a page shown to Foundry users');

  // A handout that came from the table is not sent back when shown.
  const back = addJournal({ name: 'From AOTM', flags: { [MOD]: { entry: 'aotm-1' } } });
  await handouts.shown(app, back, { force: true, users: [] });
  assert.equal(sentOut.length, 5);
});
