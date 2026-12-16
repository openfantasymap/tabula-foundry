// The module's logic in Node, with a minimal fake Foundry (fake-foundry.mjs): mapping changes to
// effects and effects to updates per system, echo suppression, the GM election, receipts.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { install, addActor } from './fake-foundry.mjs';
import { electWriter } from '../scripts/core/election.js';
import { bookFor, readSlots, diffSlots, planFor, pairTransfers, emptyPlan } from '../scripts/core/sheets.js';
import { formulaFor, judge, freeRoll, freeOutcome, slotByLabel } from '../scripts/core/rolls.js';
import { adapterFor } from '../scripts/systems/index.js';
import { describeEntry } from '../scripts/core/describe.js';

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

async function writerWith({ system = 'blades-in-the-dark', holder = 'foundry' } = {}) {
  install({ system });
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
  return { w, actor, sent, add, worldTag };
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
