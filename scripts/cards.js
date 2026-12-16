// Chat: the table's rolls, roll requests (with a Roll button for the linked players), talk and
// notices as Foundry chat cards; Foundry's rolls and the GM's talk sent to the table.
import { bookFor } from './core/sheets.js';
import { formulaFor, resultsOf, judge, rollOf, freeRoll, freeOutcome } from './core/rolls.js';
import { adapterFor } from './systems/index.js';
import { MODULE, get, on } from './settings.js';
import { L, esc } from './i18n.js';

const flagOf = (m) => m?.flags?.[MODULE] || {};
const findCard = (entryId) => game.messages.find((m) => flagOf(m).entry === entryId);

/** The linked actor of a seat, and the seat of an actor. */
export function actorOfSeat(seat) {
  const id = Object.entries(get('links') || {}).find(([, l]) => l.seat === seat)?.[0];
  return id ? game.actors.get(id) : null;
}
export const linkOfActor = (actor) => (actor ? (get('links') || {})[actor.id] || null : null);

/** The users who play a seat in Foundry: owners of its linked actor (not the GMs). */
export function usersOfSeat(seat) {
  const a = actorOfSeat(seat);
  if (!a) return [];
  return game.users.filter((u) => !u.isGM && a.testUserPermission(u, 'OWNER'));
}

/** The Foundry users an entry is for: everyone for the table, else the seats' players and the GMs. */
export function recipientsOf(e) {
  const to = e.to || [];
  if (to.includes('*') || to.includes('table')) return null;
  const seats = to.filter((x) => x.startsWith('seat:')).map((x) => x.slice(5));
  const users = new Set(game.users.filter((u) => u.isGM).map((u) => u.id));
  for (const s of seats) for (const u of usersOfSeat(s)) users.add(u.id);
  return [...users];
}

function card(icon, head, body) {
  return `<div class="tabula-card"><header class="tabula-card-head"><i class="${icon}"></i> ${esc(head)}</header>${body}</div>`;
}

// ------------------------------------------------------------------ table → Foundry

/** A roll request: who rolls what, their answers so far, and a Roll button. */
function requestHtml(w, e) {
  const b = e.body;
  const names = w.names();
  const label = b.check?.label || names.slot(b.check?.slot);
  const seats = b.seats?.length ? b.seats : (w.st?.seats || []).map((s) => s.seat);
  const results = w.st?.rolls?.[e.id]?.results || {};
  const rows = seats.map((s) => {
    const r = results[s];
    const res = r ? `<strong>${esc(r.total ?? r.value ?? '')}</strong>${r.outcome ? ` <span class="tabula-outcome">${esc(r.outcome)}</span>` : ''}` : `<em>${esc(L('Card.Waiting'))}</em>`;
    return `<li data-seat="${esc(s)}"><span>${esc(names.seat(s))}</span> ${res}</li>`;
  }).join('');
  const dc = b.dc !== undefined ? ` <span class="tabula-dc">${esc(L('Msg.Dc', { n: b.dc }))}</span>` : '';
  const open = seats.some((s) => !results[s]);
  return card('fa-solid fa-dice-d20', L('Card.RollAsked', { who: e.from?.role === 'master' ? L('Msg.TheGM') : names.seat(e.from?.seat) }),
    `<p class="tabula-check"><strong>${esc(label)}</strong>${dc}</p>${b.text ? `<p class="tabula-text">${esc(b.text)}</p>` : ''}<ul class="tabula-answers">${rows}</ul>`
    + (open ? `<button type="button" class="tabula-roll" data-tabula-roll="${esc(e.id)}"><i class="fa-solid fa-dice"></i> ${esc(L('Card.Roll'))}</button>` : ''));
}

export async function rollRequest(w, e) {
  if (findCard(e.id)) return;
  const b = e.body;
  await ChatMessage.create({
    content: requestHtml(w, e),
    speaker: { alias: 'Tabula' },
    flags: { [MODULE]: { entry: e.id, kind: 'request', seats: b.seats || null, slot: b.check?.slot, label: b.check?.label || '', dc: b.dc ?? null } },
  });
}

/** Updates a request's card with the answers so far. */
export async function refreshRequest(w, id) {
  const m = findCard(id);
  const e = w.byId.get(id);
  if (!m || !e) return;
  const html = requestHtml(w, e);
  if (m.content !== html) await m.update({ content: html });
}

export async function rollResult(w, e) {
  if (findCard(e.id)) return;
  const b = e.body;
  const r = b.roll || {};
  const names = w.names();
  const actor = actorOfSeat(b.seat);
  const label = b.check?.label || names.slot(b.check?.slot);
  await ChatMessage.create({
    content: card('fa-solid fa-dice', L('Card.RolledAt', { who: names.seat(b.seat) }),
      `<p class="tabula-check">${esc(label)}${b.dc !== undefined ? ` <span class="tabula-dc">${esc(L('Msg.Dc', { n: b.dc }))}</span>` : ''}</p>`
      + `<p class="tabula-total"><strong>${esc(b.total ?? r.value ?? '')}</strong>${b.outcome ? ` <span class="tabula-outcome">${esc(b.outcome)}</span>` : ''}</p>`
      + `<p class="tabula-dice">${esc(r.dice || '')} [${esc((r.results || []).join(', '))}]</p>`),
    speaker: actor ? { actor: actor.id, alias: actor.name } : { alias: names.seat(b.seat) },
    flags: { [MODULE]: { entry: e.id, kind: 'result' } },
  });
}

export async function chat(w, e) {
  if (findCard(e.id)) return;
  const names = w.names();
  const who = e.from?.role === 'master' ? L('Msg.TheGM') : names.seat(e.from?.seat) || e.from?.user;
  const whisper = recipientsOf(e);
  await ChatMessage.create({
    content: card(e.body.re ? 'fa-solid fa-flag' : 'fa-solid fa-comment', L('Card.SaysAtTable', { who }), `<p>${esc(e.body.text)}</p>`),
    speaker: { alias: who },
    ...(whisper ? { whisper } : {}),
    flags: { [MODULE]: { entry: e.id, kind: 'chat' } },
  });
}

/** Time passing, a holding's report: a short public notice. */
export async function notice(w, e) {
  if (findCard(e.id)) return;
  const b = e.body;
  let body = '';
  if (e.type === 'time.advance') {
    const v = w.buildView();
    body = `<p>${esc(L('Msg.TimePasses', { what: (b.by || []).map((x) => `${x.n} ${x.unit}`).join(', ') }))}</p>${b.reason ? `<p class="tabula-text">${esc(b.reason)}</p>` : ''}<p class="tabula-when"><i class="fa-solid fa-calendar-day"></i> ${esc(v.calendar?.text || '')}</p>`;
  } else if (e.type === 'holding.report') {
    const h = w.st?.holdings?.[b.holding];
    const stores = Object.entries(b.delta || {}).map(([k, n]) => `${k} ${n > 0 ? '+' : ''}${n}`).join(', ');
    body = `<p><strong>${esc(h?.name || b.holding)}</strong> · ${esc(L('Card.Tick', { n: b.tick }))}</p>${stores ? `<p class="tabula-text">${esc(stores)}</p>` : ''}`;
  }
  await ChatMessage.create({ content: card(e.type === 'time.advance' ? 'fa-solid fa-hourglass-half' : 'fa-solid fa-chess-rook', L('Card.Table'), body), speaker: { alias: 'Tabula' }, flags: { [MODULE]: { entry: e.id, kind: 'notice' } } });
}

// ------------------------------------------------------------------ the Roll button

/** The actor a user rolls for on a request: a linked actor they own, of a seat still to answer. */
function rollerFor(user, flags, answered) {
  const links = get('links') || {};
  const seats = flags.seats || Object.values(links).map((l) => l.seat);
  for (const [id, l] of Object.entries(links)) {
    if (!seats.includes(l.seat) || answered.includes(l.seat)) continue;
    const a = game.actors.get(id);
    if (a && (user.isGM ? true : a.testUserPermission(user, 'OWNER'))) return { actor: a, link: l };
  }
  return null;
}

/** Shows the Roll button only to those who can answer the request. */
export function decorate(message, html) {
  const el = html instanceof HTMLElement ? html : html?.[0];
  const f = flagOf(message);
  if (!el || f.kind !== 'request') return;
  const btn = el.querySelector('[data-tabula-roll]');
  if (!btn) return;
  const answered = [...el.querySelectorAll('.tabula-answers li')].filter((li) => !li.querySelector('em')).map((li) => li.dataset.seat);
  const who = rollerFor(game.user, f, answered);
  if (!who) { btn.remove(); return; }
  btn.innerHTML = `<i class="fa-solid fa-dice"></i> ${esc(L('Card.RollAs', { name: who.actor.name }))}`;
  btn.addEventListener('click', (ev) => { ev.preventDefault(); btn.disabled = true; rollFor(message, who).catch((x) => { btn.disabled = false; ui.notifications.error(x.message); }); });
}

/** Rolls a requested slot for an actor in Foundry; the writer sends the result to the table. */
export async function rollFor(message, { actor, link }) {
  const f = flagOf(message);
  const book = bookFor(game.system.id);
  const slot = book?.slot(f.slot) || null;
  const sheet = { ...actor.toObject(), system: actor.system };
  const number = slot && book ? book.rollNumber(sheet, slot) : 0;
  const formula = formulaFor(slot?.dice, number);
  const roll = new Roll(formula);
  await roll.evaluate();
  const o = judge(slot?.dice, number, f.dc ?? undefined, resultsOf(roll, { all: true }), book?.rollOptions || {});
  const label = f.label || slot?.label || f.slot;
  await roll.toMessage({
    speaker: ChatMessage.getSpeaker({ actor }),
    flavor: `${esc(label)}${f.dc !== null && f.dc !== undefined ? ` · ${esc(L('Msg.Dc', { n: f.dc }))}` : ''} · ${esc(o.outcome)}`,
    flags: { [MODULE]: { answer: f.entry, seat: link.seat, slot: f.slot, label, dc: f.dc ?? null, outcome: o } },
  });
}

// ------------------------------------------------------------------ Foundry → table

/**
 * (The writer) a new chat message: a roll on a linked actor becomes a roll.result (answering
 * its request), the GM's table talk a chat.message.
 */
export async function onMessage(w, message) {
  const f = flagOf(message);
  if (f.entry || f.notice || f.sent) return;
  const rolls = message.rolls || [];
  if (rolls.length) {
    if (!on('rolls') || message.blind) return;
    const actor = message.speaker?.actor ? game.actors.get(message.speaker.actor) : null;
    const link = linkOfActor(actor);
    if (!link) return;
    const book = bookFor(game.system.id);
    let body;
    if (f.answer) {
      const o = f.outcome;
      body = { request: f.answer, seat: link.seat, character: link.character, check: { slot: f.slot, ...(f.label ? { label: String(f.label).slice(0, 200) } : {}) }, roll: rollOf(o), total: Math.trunc(o.total), ...(f.dc !== null && f.dc !== undefined ? { dc: f.dc } : {}), outcome: o.outcome };
    } else {
      const slot = book ? adapterFor(game.system.id).rollSlot(message, book) : null;
      const open = Object.values(w.st?.rolls || {}).reverse().find((r) => (!r.seats || r.seats.includes(link.seat)) && !r.results?.[link.seat] && (!slot || r.check?.slot === slot.id));
      const { roll, total } = freeRoll(rolls[0]);
      const dc = open?.dc;
      const outcome = freeOutcome(slot?.dice, roll.results, total, dc);
      const label = (slot?.label || String(message.flavor || '').replace(/<[^>]*>/g, '').trim() || L('Card.ARoll')).slice(0, 200);
      body = { ...(open ? { request: open.id } : {}), seat: link.seat, character: link.character, check: { slot: slot?.id || 'roll.free', label }, roll, total, ...(dc !== undefined && dc !== null ? { dc } : {}), ...(outcome ? { outcome } : {}) };
    }
    const sent = await w.send('roll.result', body, { to: ['table'], ...(body.request ? { causes: [body.request] } : {}) });
    if (message.isOwner) await message.setFlag(MODULE, 'sent', sent?.id || 'kept');
    return;
  }
  // The GM's talk at the table (switch "chat"): not whispers to the GM, not commands.
  if (!on('chat')) return;
  const author = message.author || message.user;
  if (!author?.isGM) return;
  const text = String(message.content || '').replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim();
  if (!text || text.startsWith('/')) return;
  const whisper = message.whisper || [];
  let to = ['table'];
  if (whisper.length) {
    const seats = new Set();
    for (const [id, l] of Object.entries(get('links') || {})) {
      const a = game.actors.get(id);
      if (a && whisper.some((uid) => { const u = game.users.get(uid); return u && !u.isGM && a.testUserPermission(u, 'OWNER'); })) seats.add(l.seat);
    }
    if (!seats.size) return;
    to = ['master', ...[...seats].map((s) => `seat:${s}`)];
  }
  await w.send('chat.message', { text: text.slice(0, 4000) }, { to });
}
