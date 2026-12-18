// The Bastion view: OpenBastion's holdings replayed with its own engine and rules (vendored), from
// logs that OpenBastion itself wrote at a table (test/fixtures/ob-*-log.json: its tests' round
// trips over table-protocol's mocks: a countryside bastion at a fifth-edition table, and a crew's
// lair in one building at a Blades in the Dark table). Then the GM's and the players' orders.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { install } from './fake-foundry.mjs';

const fixture = (f) => JSON.parse(readFileSync(new URL(`./fixtures/${f}`, import.meta.url)));
const vendored = async (p) => readFileSync(new URL(`../vendor/openbastion/${p}`, import.meta.url), 'utf8');
const model = (id) => JSON.parse(readFileSync(new URL(`../vendor/models/${id}.json`, import.meta.url)));

install({ system: 'dnd5e', users: [{ id: 'gm1', name: 'GM', isGM: true, active: true }, { id: 'wen', name: 'Wenna', isGM: false, active: true }] });
const { loadRules, Bastions, floorPlans, useLanguage } = await import('../scripts/bastion.js');
const ctxFor = await loadRules(vendored);
useLanguage('en');

function bastionsOf(log, modelId) {
  const seats = () => log.filter((e) => e.type === 'party.sync').at(-1).body.seats;
  const b = new Bastions({ model: () => model(modelId), seats, ctxFor });
  for (const e of log) b.take(e);
  return b;
}

test('a countryside bastion at a fifth-edition table: its facilities, orders, hirelings, stores and report', () => {
  const log = fixture('ob-bastion-log.json');
  const b = bastionsOf(log, 'dnd-5.2');
  assert.equal(b.list().length, 1);
  const r = b.list()[0];
  assert.equal(r.lastReport().matches, true, 'this replay agrees with the master\'s report');
  const [v] = b.view({ openUrl: () => 'https://ob.example/?party=p1' });
  assert.equal(v.type, 'bastion');
  assert.equal(v.site, 'countryside');
  assert.equal(v.plan, undefined, 'no floor plans for the countryside');
  const garden = v.facilities.find((f) => f.type === 'herbgarden');
  assert.ok(garden, 'the herb garden');
  assert.equal(garden.order, 'brew');
  assert.equal(garden.ownerName, 'Wenna Thistlecombe', 'owned by the player\'s character');
  assert.match(garden.hirelings, /1\/\d+ skilled/);
  assert.ok(garden.orders.some((o) => o.id === 'brew'));
  assert.ok(v.stores.some((s) => /potion/i.test(s.name)), 'the potions in the stores');
  assert.equal(v.report.tick, 7);
  assert.ok(Array.isArray(v.report.notes));
  assert.match(v.when, /Day 7/);
  assert.equal(v.url, 'https://ob.example/?party=p1');
  assert.equal(b.orderText(v.id, { op: 'order', fid: garden.id, order: 'brew' }), 'Herb garden → Brew potions');
});

test('a crew\'s lair in one building at a Blades table: tier, hold, rep, heat, wanted and coin; floor plans', () => {
  const log = fixture('ob-lair-log.json');
  const b = bastionsOf(log, 'blades');
  const [v] = b.view();
  assert.equal(v.type, 'lair');
  assert.equal(v.site, 'building');
  assert.equal(v.crew.heat, 4);
  assert.equal(v.crew.rep, 2);
  assert.equal(v.crew.score, 1);
  assert.equal(v.crew.wanted, 0);
  assert.ok(v.crew.coin >= 0 && v.crew.vault > 0);
  assert.equal(v.report.tick, 1, 'a lair reports by turn');
  assert.equal(v.report.matches, true);
  // The floor plans: OpenBastion's own storey renderer, from what the view carries.
  const plans = floorPlans(JSON.parse(JSON.stringify(v)), 'en');
  assert.equal(plans.length, 1);
  assert.equal(plans[0].label, 'Ground floor');
  const svg = decodeURIComponent(plans[0].src.replace(/^data:image\/svg\+xml;charset=utf-8,/, ''));
  assert.match(svg, /^<svg /);
  assert.match(svg, new RegExp(v.facilities[0].name), 'rooms named by their facilities');
  assert.match(b.orderText(v.id, { op: 'score', outcome: 'success' }), /score/);
});

test('the writer publishes bastions in the view, gives the GM\'s orders after a trial, and describes them', async () => {
  const { registerSettings, set, get } = await import('../scripts/settings.js');
  registerSettings();
  const { Writer } = await import('../scripts/writer.js');
  const { describeEntry } = await import('../scripts/core/describe.js');
  const log = fixture('ob-bastion-log.json');
  await set('party', { id: log[0].party, name: 'Thistle', model: 'dnd-5.2' });
  const w = new Writer();
  const sent = [];
  w.status = { code: 'online' };
  w.schedule = () => {};
  w.send = async (type, body, opts = {}) => { sent.push({ type, body, opts }); return { id: `sent-${sent.length}` }; };
  const sync = log.filter((e) => e.type === 'party.sync').at(-1).body;
  w.table = { client: { st: { rev: log.length, seats: sync.seats, keys: {}, calendar: { now: { t: { day: 7 } } }, master: { user: 'mira' }, holdings: {} } }, o: { model: model('dnd-5.2') } };
  w.bastions = new Bastions({ model: () => w.model, seats: () => w.st.seats, ctxFor });
  for (const e of log) w.take(e);
  const v = w.buildView();
  assert.equal(v.bastions.length, 1);
  assert.match(v.bastions[0].url, /[?&]party=/);
  assert.ok(v.seats.every((s) => 'character' in s), 'seats carry their character (whose facilities are whose)');
  const hid = v.bastions[0].id;
  const garden = v.bastions[0].facilities.find((f) => f.type === 'herbgarden');
  await assert.rejects(() => w.orderBastion(hid, { op: 'order', fid: garden.id, order: 'no-such-order' }), /Unknown order/);
  await w.orderBastion(hid, { op: 'order', fid: garden.id, order: 'brew' });
  assert.deepEqual(sent.at(-1).body, { holding: hid, order: { op: 'order', fid: garden.id, order: 'brew', by: 'dm' } });
  assert.deepEqual(sent.at(-1).opts.to, ['table']);
  const line = describeEntry({ type: 'holding.order', mode: 'propose', from: { role: 'player', seat: 's1' }, body: sent.at(-1).body }, w.names(), (k, d) => `${k}${d ? JSON.stringify(d) : ''}`);
  assert.match(line.text, /Thistle Hall: Herb garden → Brew potions/);
  void get;
});
