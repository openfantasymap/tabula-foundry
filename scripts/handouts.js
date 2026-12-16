// Handouts: the table's handouts become journal entries (a sealed one only for the players it
// is addressed to), and a journal entry or page the GM shows to players becomes a handout
// (sealed for the seats of the users it is shown to).
import { MODULE, get, on } from './settings.js';
import { recipientsOf, usersOfSeat } from './cards.js';
import { L, esc } from './i18n.js';

const FOLDER = 'Tabula';
const textOf = (html) => {
  const d = document.createElement('div');
  d.innerHTML = String(html || '');
  return (d.textContent || '').replace(/\s+\n/g, '\n').trim();
};

async function folder() {
  const f = game.folders.find((x) => x.type === 'JournalEntry' && x.getFlag(MODULE, 'handouts'));
  if (f) return f;
  return Folder.create({ name: FOLDER, type: 'JournalEntry', flags: { [MODULE]: { handouts: true } } });
}

/** A handout from the table as a journal entry (once per entry). */
export async function receive(w, e) {
  if (game.journal.find((j) => j.getFlag(MODULE, 'entry') === e.id)) return;
  const b = e.body;
  let html;
  let title = b.title || L('Handout.Untitled');
  if (b.public) html = `<p>${esc(b.public.text).replace(/\n/g, '<br>')}</p>${(b.public.media || []).map((u) => `<p><img src="${esc(u)}" alt=""></p>`).join('')}`;
  else if (b.sealed) {
    const opened = await w.open(e);
    const c = opened?.content ?? opened;
    if (c && typeof c === 'object') {
      if (c.title) title = c.title;
      html = c.html || `<p>${esc(c.text ?? JSON.stringify(c)).replace(/\n/g, '<br>')}</p>`;
    } else {
      html = `<p><em>${esc(L('Handout.CannotOpen'))}</em></p>`;
    }
  }
  const users = recipientsOf(e);
  const { NONE, OBSERVER } = CONST.DOCUMENT_OWNERSHIP_LEVELS;
  const ownership = { default: users ? NONE : OBSERVER };
  for (const id of users || []) if (!game.users.get(id)?.isGM) ownership[id] = OBSERVER;
  const f = await folder();
  const j = await JournalEntry.create({
    name: title, folder: f.id, ownership,
    pages: [{ name: title, type: 'text', text: { content: html } }],
    flags: { [MODULE]: { entry: e.id, sealed: !!b.sealed, to: e.to } },
  });
  const whisper = users ? users.filter((id) => !game.users.get(id)?.isGM) : null;
  if (!users || whisper.length) {
    await ChatMessage.create({
      content: `<div class="tabula-card"><header class="tabula-card-head"><i class="fa-solid fa-${b.sealed ? 'envelope' : 'scroll'}"></i> ${esc(L('Handout.Arrived'))}</header><p>@UUID[${j.uuid}]{${esc(title)}}</p></div>`,
      speaker: { alias: 'Tabula' },
      ...(whisper ? { whisper: [...whisper, ...game.users.filter((u) => u.isGM).map((u) => u.id)] } : {}),
      flags: { [MODULE]: { notice: true, entry: `${e.id}#note` } },
    });
  }
}

/** The seats a set of Foundry users play (through their linked actors). */
export function seatsOfUsers(userIds) {
  const seats = new Set();
  for (const l of Object.values(get('links') || {})) {
    if (usersOfSeat(l.seat).some((u) => userIds.includes(u.id))) seats.add(l.seat);
  }
  return [...seats];
}

/** Wraps Journal.show: what the GM shows to players goes to the table too (switch "handouts"). */
export function install(app) {
  const J = CONFIG.JournalEntry.collection;
  if (!J?.show || J.show.tabula) return;
  const original = J.show;
  const wrapped = function show(doc, options = {}) {
    const r = original.call(this, doc, options);
    Promise.resolve(r).then(() => shown(app, doc, options)).catch((e) => console.warn('tabula: a shown journal', e));
    return r;
  };
  wrapped.tabula = true;
  J.show = wrapped;
}

async function shown(app, doc, { force = false, users = [] } = {}) {
  if (!app.isWriter() || !on('handouts') || !app.writer?.pid) return;
  const entry = doc.documentName === 'JournalEntryPage' ? doc.parent : doc;
  if (entry?.getFlag(MODULE, 'entry')) return; // it came from the table
  const pages = doc.documentName === 'JournalEntryPage' ? [doc] : [...(doc.pages?.contents || [])];
  const html = pages.map((p) => (p.type === 'text' ? p.text?.content || '' : p.type === 'image' && p.src ? `<p><img src="${p.src}" alt=""></p>` : '')).join('\n');
  const text = pages.map((p) => (p.type === 'text' ? textOf(p.text?.content) : p.type === 'image' ? `[${p.name}]` : '')).filter(Boolean).join('\n\n') || doc.name;
  const players = game.users.filter((u) => !u.isGM).map((u) => u.id);
  let to = users?.length ? users : force ? players : players.filter((id) => doc.testUserPermission(game.users.get(id), 'OBSERVER'));
  const everyone = players.every((id) => to.includes(id));
  const w = app.writer;
  try {
    if (everyone) await w.sendHandout({ title: doc.name, text });
    else {
      const seats = seatsOfUsers(to);
      if (!seats.length) return;
      await w.sendHandout({ title: doc.name, text, html, seats });
    }
    ui.notifications.info(L('Notify.HandoutSent', { title: doc.name }));
  } catch (e) {
    ui.notifications.warn(L('Notify.HandoutNotSent', { why: e.message }));
  }
}
