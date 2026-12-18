// The GM's dialogs: sign in, link the world to a party, link actors to seats, ask a roll,
// advance time, invite a player. Each one has a way out (Cancel or Close) at every step.
import { invite as makeInvite } from '../vendor/tabula/index.js';
import { bookFor } from './core/sheets.js';
import { deviceSignIn, windowSignIn, pasteToken, signOut, describeToken, callbackUrl, currentToken } from './auth.js';
import { MODULE, get, set, clientId } from './settings.js';
import { L, esc } from './i18n.js';

const D = () => foundry.applications.api.DialogV2;
const elOf = (x) => (x instanceof HTMLElement ? x : x?.element || x?.[0] || null);
const formOf = (button, dialog) => button?.form || elOf(dialog)?.querySelector('form');
const field = (form, name) => form?.elements?.namedItem(name);

async function choose({ title, content, buttons, render, width = 460 }) {
  return D().wait({
    window: { title, icon: 'fa-solid fa-people-group' },
    // Room for every button on one line (Foundry's buttons do not shrink below their labels).
    position: { width: Math.max(width, 175 * buttons.length + 50) },
    content: `<div class="tabula-dialog">${content}</div>`,
    buttons,
    rejectClose: false,
    ...(render ? { render: (ev, dlg) => render(elOf(dlg) || elOf(ev?.target), dlg) } : {}),
  });
}

// ------------------------------------------------------------------ signing in

export async function signIn(app) {
  const me = describeToken(get('token'));
  const state = me?.valid ? L('SignIn.SignedInAs', { user: me.user }) : me ? L('SignIn.Expired', { user: me.user }) : L('SignIn.NotSignedIn');
  const choice = await choose({
    title: L('SignIn.Title'),
    content: `<p class="tabula-state">${esc(state)}</p><p>${esc(L('SignIn.Intro'))}</p>
      <ul class="tabula-ways"><li><strong>${esc(L('SignIn.CodeTitle'))}</strong>: ${esc(L('SignIn.CodeHint'))}</li>
      <li><strong>${esc(L('SignIn.WindowTitle'))}</strong>: ${esc(L('SignIn.WindowHint', { url: callbackUrl() }))}</li>
      <li><strong>${esc(L('SignIn.PasteTitle'))}</strong>: ${esc(L('SignIn.PasteHint'))}</li></ul>`,
    buttons: [
      { action: 'code', label: L('SignIn.CodeTitle'), icon: 'fa-solid fa-key', default: true },
      { action: 'window', label: L('SignIn.WindowTitle'), icon: 'fa-solid fa-window-restore' },
      { action: 'paste', label: L('SignIn.PasteTitle'), icon: 'fa-solid fa-paste' },
      ...(me ? [{ action: 'out', label: L('SignIn.SignOut'), icon: 'fa-solid fa-right-from-bracket' }] : []),
      { action: 'close', label: L('Dialog.Close'), icon: 'fa-solid fa-xmark' },
    ],
  });
  const auth = { issuer: get('issuer'), clientId: clientId() };
  return signInWith(app, choice, auth);
}

async function signInWith(app, choice, auth) {
  try {
    if (choice === 'code') await codeSignIn(auth);
    else if (choice === 'window') await windowSignIn(auth);
    else if (choice === 'paste') { if (!(await pasteDialog())) return; }
    else if (choice === 'out') { signOut(); app.signedInChanged(); return; }
    else return;
    ui.notifications.info(L('SignIn.Done', { user: describeToken(get('token'))?.user || '' }));
    app.signedInChanged();
  } catch (e) {
    if (e.code === 'cancelled') return;
    if (e.code === 'device-off') { const next = await deviceOffDialog(auth); if (next) await signInWith(app, next, auth); return; }
    const hint = e.code === 'insecure' ? L('SignIn.Insecure') : '';
    ui.notifications.error(`${L('SignIn.Failed', { why: e.message })} ${hint}`, { permanent: !!hint });
  }
}

/**
 * The identity provider refuses sign-in with a code for this application (Zitadel's
 * `unauthorized_client`): say so plainly, what an administrator turns on, and the other ways.
 */
async function deviceOffDialog(auth) {
  const r = await choose({
    title: L('SignIn.DeviceOffTitle'),
    width: 520,
    content: `<p class="tabula-notice"><i class="fa-solid fa-triangle-exclamation"></i> ${esc(L('SignIn.DeviceOffWhat'))}</p>
      <p>${esc(L('SignIn.DeviceOffAdmin', { app: auth.clientId }))}</p>
      <p>${esc(L('SignIn.DeviceOffMeanwhile'))}</p>`,
    buttons: [
      { action: 'paste', label: L('SignIn.PasteTitle'), icon: 'fa-solid fa-paste', default: true },
      { action: 'window', label: L('SignIn.WindowTitle'), icon: 'fa-solid fa-window-restore' },
      { action: 'close', label: L('Dialog.Close'), icon: 'fa-solid fa-xmark' },
    ],
  });
  return r === 'paste' || r === 'window' ? r : null;
}

/** The code to approve, shown while the module waits; Cancel stops waiting. */
async function codeSignIn(auth) {
  const stop = new AbortController();
  let dlg = null;
  let shown = null;
  const waiting = new Promise((resolve) => { shown = resolve; });
  const run = deviceSignIn({
    ...auth, signal: stop.signal,
    onCode: (c) => {
      dlg = new (D())({
        window: { title: L('SignIn.CodeTitle'), icon: 'fa-solid fa-key' },
        position: { width: 420 },
        content: `<div class="tabula-dialog tabula-code"><p>${esc(L('SignIn.CodeStep1'))}</p>
          <p class="tabula-big"><a href="${esc(c.urlComplete)}" target="_blank" rel="noopener">${esc(c.url)}</a></p>
          <p>${esc(L('SignIn.CodeStep2'))}</p><p class="tabula-big tabula-usercode">${esc(c.code)}</p>
          <p class="tabula-hint"><i class="fa-solid fa-spinner fa-spin"></i> ${esc(L('SignIn.Waiting'))}</p></div>`,
        buttons: [{ action: 'cancel', label: L('Dialog.Cancel'), icon: 'fa-solid fa-xmark', callback: () => stop.abort() }],
      });
      dlg.addEventListener?.('close', () => stop.abort());
      dlg.render({ force: true });
      shown();
    },
  });
  try {
    return await run;
  } finally {
    // The dialog shows once the code came; a refusal before that shows none.
    await Promise.race([waiting, new Promise((r) => setTimeout(r, 50))]);
    try { if (dlg?.rendered) await dlg.close(); } catch { /* closed */ }
  }
}

async function pasteDialog() {
  const r = await choose({
    title: L('SignIn.PasteTitle'),
    width: 520,
    content: `<div class="tabula-form"><p>${esc(L('SignIn.PasteHelp'))}</p><textarea name="token" rows="5" placeholder="eyJ…"></textarea>
      <details class="tabula-howto"><summary>${esc(L('SignIn.HowTitle'))}</summary><ol>
        <li>${esc(L('SignIn.How1'))}</li><li>${esc(L('SignIn.How2'))}</li>
        <li>${esc(L('SignIn.How3'))}<br><code class="tabula-code-line">copy(localStorage.getItem('zitadel:id_token').replaceAll('"', ''))</code></li>
        <li>${esc(L('SignIn.How4'))}</li></ol>
        <p class="tabula-hint">${esc(L('SignIn.HowSoon'))}</p></details></div>`,
    buttons: [
      { action: 'ok', label: L('SignIn.Use'), icon: 'fa-solid fa-check', default: true, callback: (ev, b, d) => field(formOf(b, d), 'token')?.value || '' },
      { action: 'cancel', label: L('Dialog.Cancel'), icon: 'fa-solid fa-xmark' },
    ],
  });
  if (!r || r === 'cancel') return false;
  pasteToken(r);
  return true;
}

// ------------------------------------------------------------------ the party

/**
 * The parties of the signed-in user on `server` (Lilienstern's `GET /tabula/parties?mine=1`):
 * [{ id, name, model, ruleset, role, seats, players }], or null when the server has no such route
 * (an older server) or cannot be reached.
 */
export async function myParties(server, token) {
  try {
    const r = await fetch(`${server.replace(/\/+$/, '')}/tabula/parties?mine=1`, { headers: { authorization: `Bearer ${token}` } });
    if (!r.ok) return null;
    const j = await r.json();
    return Array.isArray(j.parties) ? j.parties : null;
  } catch { return null; }
}

/** The picker's choices: the server's list of the user's parties, else those linked before here. */
export function partyChoices(mine, known, current, model) {
  const seen = new Set();
  const out = [];
  for (const p of mine || []) {
    seen.add(p.id);
    out.push({ id: p.id, name: p.name || p.id, role: p.role, model: p.model, master: p.role === 'master', other: !!model && p.model !== model, selected: p.id === current });
  }
  for (const p of known || []) if (!seen.has(p.id) && !mine) out.push({ id: p.id, name: p.name || p.id, role: '', model: '', master: true, other: false, selected: p.id === current });
  return out;
}

export async function linkParty(app) {
  if (!describeToken(get('token'))?.valid) { ui.notifications.warn(L('Link.SignInFirst')); return signIn(app); }
  const party = get('party') || {};
  const server = get('server');
  const known = (get('known') || []).filter((p) => p.server === server.replace(/\/+$/, ''));
  const book = bookFor(game.system.id);
  const token = await currentToken({ issuer: get('issuer'), clientId: clientId() });
  const mine = token ? await myParties(server, token) : null;
  const choices = partyChoices(mine, known, party.id, book?.model.id || null);
  const label = (p) => `${p.name} · ${p.role ? L(p.role === 'master' ? 'Link.RoleMaster' : 'Link.RolePlayer') : L('Link.LinkedBefore')}${p.model ? ` · ${p.model}` : ''} (${p.id})`;
  const options = choices.map((p) => `<option value="${esc(p.id)}" ${p.selected ? 'selected' : ''} ${p.master ? '' : 'disabled'}>${esc(label(p))}</option>`).join('');
  const pickerHint = mine === null ? L('Link.PickerOld') : choices.some((p) => !p.master) ? L('Link.PickerPlayer') : '';
  const r = await choose({
    title: L('Link.Title'),
    width: 520,
    content: `<div class="tabula-form">
      <p>${esc(L('Link.Intro'))}</p>
      <div class="form-group"><label>${esc(L('Link.Server'))}</label><input type="url" name="server" value="${esc(server)}"></div>
      ${choices.length ? `<div class="form-group"><label>${esc(L(mine ? 'Link.Mine' : 'Link.Known'))}</label><select name="known" ${choices.length <= 6 ? `size="${choices.length + 1}"` : ''}><option value="">—</option>${options}</select></div>` : `<p class="tabula-hint">${esc(L(mine ? 'Link.NoParties' : 'Link.PickerOld'))}</p>`}
      ${choices.length && pickerHint ? `<p class="tabula-hint">${esc(pickerHint)}</p>` : ''}
      <div class="form-group"><label>${esc(L('Link.ById'))}</label><input type="text" name="pid" value="${esc(party.id || '')}" placeholder="p-…"></div>
      <p class="tabula-hint">${esc(L('Link.ByIdHint'))}</p>
      <hr><p><strong>${esc(L('Link.NewTitle'))}</strong> ${esc(L('Link.NewHint', { model: book?.model.id || game.system.id }))}</p>
      <div class="form-group"><label>${esc(L('Link.NewName'))}</label><input type="text" name="name" value="${esc(game.world.title || '')}"></div>
    </div>`,
    buttons: [
      { action: 'link', label: L('Link.Link'), icon: 'fa-solid fa-link', default: true, callback: (ev, b, d) => { const f = formOf(b, d); return { act: 'link', server: field(f, 'server').value, pid: field(f, 'known')?.value || field(f, 'pid').value }; } },
      { action: 'create', label: L('Link.Create'), icon: 'fa-solid fa-plus', callback: (ev, b, d) => { const f = formOf(b, d); return { act: 'create', server: field(f, 'server').value, name: field(f, 'name').value }; } },
      ...(party.id ? [{ action: 'unlink', label: L('Link.Unlink'), icon: 'fa-solid fa-link-slash', callback: () => ({ act: 'unlink' }) }] : []),
      { action: 'cancel', label: L('Dialog.Cancel'), icon: 'fa-solid fa-xmark' },
    ],
  });
  if (!r || typeof r !== 'object') return;
  if (r.server && r.server !== server) await set('server', r.server.trim().replace(/\/+$/, ''));
  try {
    if (r.act === 'unlink') {
      await set('party', {});
      await set('links', {});
    } else if (r.act === 'create') {
      const ruleset = book?.table.ruleset || game.system.id;
      const p = await app.writer.createParty({ name: (r.name || game.world.title || 'Table').slice(0, 120), model: book?.model.id || ruleset, ruleset });
      await set('party', { id: p.id, name: p.name, model: p.model, ruleset: p.ruleset });
      await set('processed', {});
      ui.notifications.info(L('Link.Created', { name: p.name, id: p.id }));
    } else {
      const pid = String(r.pid || '').trim();
      if (!pid) return linkParty(app);
      if (pid !== party.id) { await set('party', { id: pid }); await set('links', {}); await set('processed', {}); }
    }
  } catch (e) {
    ui.notifications.error(L('Link.Failed', { why: e.body?.why || e.message }));
    return;
  }
  app.restart();
}

// ------------------------------------------------------------------ actors and seats

export async function linkActors(app) {
  const w = app.writer;
  const st = w?.st;
  if (!st) { ui.notifications.warn(L('Actors.NeedOnline')); return; }
  const links = get('links') || {};
  const actorOf = (seat) => Object.entries(links).find(([, l]) => l.seat === seat)?.[0] || '';
  const holderOf = (seat) => Object.values(links).find((l) => l.seat === seat)?.holder || 'foundry';
  const actors = game.actors.filter((a) => a.type === 'character' || a.hasPlayerOwner).sort((a, b) => a.name.localeCompare(b.name));
  const rows = st.seats.map((s) => `<tr>
      <td><strong>${esc(s.character?.name || s.seat)}</strong><br><span class="tabula-hint">${esc(L('Actors.SeatOf', { seat: s.seat, user: s.user }))}</span></td>
      <td><select name="actor-${esc(s.seat)}"><option value="">${esc(L('Actors.NotLinked'))}</option>${actors.map((a) => `<option value="${a.id}" ${a.id === actorOf(s.seat) ? 'selected' : ''}>${esc(a.name)}</option>`).join('')}</select></td>
      <td><select name="holder-${esc(s.seat)}"><option value="foundry" ${holderOf(s.seat) === 'foundry' ? 'selected' : ''}>${esc(L('Actors.HolderFoundry'))}</option><option value="aotm" ${holderOf(s.seat) === 'aotm' ? 'selected' : ''}>${esc(L('Actors.HolderAotm'))}</option></select></td>
    </tr>`).join('');
  const r = await choose({
    title: L('Actors.Title'),
    width: 640,
    content: `<div class="tabula-form"><p>${esc(L('Actors.Intro'))}</p>
      ${st.seats.length ? `<table class="tabula-links"><thead><tr><th>${esc(L('Actors.Seat'))}</th><th>${esc(L('Actors.Actor'))}</th><th>${esc(L('Actors.Holder'))}</th></tr></thead><tbody>${rows}</tbody></table>`
    : `<p class="tabula-notice">${esc(L('Actors.NoSeats'))}</p>`}
      <p class="tabula-hint">${esc(L('Actors.HolderHint'))}</p></div>`,
    buttons: [
      ...(st.seats.length ? [{ action: 'save', label: L('Dialog.Save'), icon: 'fa-solid fa-check', default: true, callback: (ev, b, d) => {
        const f = formOf(b, d);
        return st.seats.map((s) => ({ seat: s.seat, character: s.character?.id, actor: field(f, `actor-${s.seat}`)?.value || '', holder: field(f, `holder-${s.seat}`)?.value || 'foundry' }));
      } }] : []),
      { action: 'invite', label: L('Actors.Invite'), icon: 'fa-solid fa-ticket' },
      { action: 'cancel', label: L('Dialog.Cancel'), icon: 'fa-solid fa-xmark' },
    ],
  });
  if (r === 'invite') return inviteDialog(app);
  if (!Array.isArray(r)) return;
  const next = {};
  for (const x of r) if (x.actor && x.character) next[x.actor] = { seat: x.seat, character: x.character, holder: x.holder };
  // A newly linked actor takes the table's changes from now on (not the whole history).
  for (const id of Object.keys(next)) {
    if (links[id]?.character === next[id].character) continue;
    const a = game.actors.get(id);
    await a?.setFlag(MODULE, 'stamp', { ...(a.getFlag(MODULE, 'stamp') || {}), [w.pid]: st.rev });
  }
  await set('links', next);
  ui.notifications.info(L('Actors.Saved', { n: Object.keys(next).length }));
}

async function inviteDialog(app) {
  const w = app.writer;
  let code = '';
  try {
    const r = await makeInvite({ url: get('server').replace(/\/+$/, ''), token: await w.token(), pid: w.pid });
    code = r.invite;
  } catch (e) { ui.notifications.error(L('Actors.InviteFailed', { why: e.body?.why || e.message })); return; }
  await choose({
    title: L('Actors.Invite'),
    content: `<p>${esc(L('Actors.InviteIntro'))}</p><p class="tabula-big tabula-usercode"><input type="text" readonly value="${esc(code)}" onclick="this.select()"></p><p class="tabula-hint">${esc(L('Actors.InviteHint'))}</p>`,
    buttons: [
      { action: 'copy', label: L('Dialog.Copy'), icon: 'fa-solid fa-copy', callback: () => { try { navigator.clipboard?.writeText(code); } catch { /* none */ } return 'copy'; } },
      { action: 'close', label: L('Dialog.Close'), icon: 'fa-solid fa-xmark', default: true },
    ],
  });
}

// ------------------------------------------------------------------ rolls and time

export async function askRoll(app, preset = {}) {
  const w = app.writer;
  const st = w?.st;
  if (!st) { ui.notifications.warn(L('Actors.NeedOnline')); return; }
  const book = bookFor(game.system.id);
  const groups = {};
  for (const s of book?.rollables || []) (groups[s.group || ''] ||= []).push(s);
  const opts = Object.entries(groups).map(([g, list]) => `<optgroup label="${esc(g)}">${list.map((s) => `<option value="${esc(s.id)}" ${preset.slot === s.id ? 'selected' : ''}>${esc(s.label)}</option>`).join('')}</optgroup>`).join('');
  const names = w.names();
  const r = await choose({
    title: L('Ask.Title'),
    width: 480,
    content: `<div class="tabula-form"><p>${esc(L('Ask.Intro'))}</p>
      ${book ? `<div class="form-group"><label>${esc(L('Ask.What'))}</label><select name="slot">${opts}<option value="">${esc(L('Ask.Other'))}</option></select></div>` : ''}
      <div class="form-group"><label>${esc(L('Ask.Label'))}</label><input type="text" name="label" placeholder="${esc(L('Ask.LabelHint'))}" value="${esc(preset.label || '')}"></div>
      <div class="form-group"><label>${esc(L('Ask.Dc'))}</label><input type="number" name="dc" min="-100" max="1000" value="${esc(preset.dc ?? '')}"></div>
      <fieldset><legend>${esc(L('Ask.Who'))}</legend>${st.seats.map((s) => `<label class="tabula-check-row"><input type="checkbox" name="seat" value="${esc(s.seat)}" checked> ${esc(names.seat(s.seat))}</label>`).join('') || `<p class="tabula-hint">${esc(L('Actors.NoSeats'))}</p>`}</fieldset>
      <div class="form-group"><label>${esc(L('Ask.Text'))}</label><input type="text" name="text"></div></div>`,
    buttons: [
      { action: 'ask', label: L('Ask.Send'), icon: 'fa-solid fa-dice-d20', default: true, callback: (ev, b, d) => {
        const f = formOf(b, d);
        const seats = [...f.querySelectorAll('input[name="seat"]:checked')].map((x) => x.value);
        const dc = field(f, 'dc').value;
        return { slot: field(f, 'slot')?.value || '', label: field(f, 'label').value.trim(), dc: dc === '' ? null : Number(dc), seats, text: field(f, 'text').value.trim() };
      } },
      { action: 'cancel', label: L('Dialog.Cancel'), icon: 'fa-solid fa-xmark' },
    ],
  });
  if (!r || typeof r !== 'object') return;
  const slot = r.slot || 'roll.other';
  if (!r.slot && !r.label) { ui.notifications.warn(L('Ask.NeedWhat')); return askRoll(app, r); }
  const all = r.seats.length === st.seats.length;
  await w.askRoll({ slot, label: r.label || book?.slot(slot)?.label || '', seats: all ? null : r.seats, dc: Number.isInteger(r.dc) ? r.dc : undefined, text: r.text });
}

export async function advanceTime(app) {
  const w = app.writer;
  if (!w?.st) { ui.notifications.warn(L('Actors.NeedOnline')); return; }
  const v = w.buildView();
  const units = v.calendar?.units || [{ id: 'day', label: 'day' }];
  const phases = v.calendar?.phases || [];
  const r = await choose({
    title: L('Time.Title'),
    content: `<div class="tabula-form"><p>${esc(L('Time.Now', { now: v.calendar?.text || '' }))}</p>
      <div class="form-group"><label>${esc(L('Time.HowMuch'))}</label><input type="number" name="n" min="1" max="100000" value="1"><select name="unit">${units.map((u) => `<option value="${esc(u.id)}">${esc(u.label)}</option>`).join('')}</select></div>
      ${phases.length ? `<div class="form-group"><label>${esc(L('Time.Phase'))}</label><select name="phase"><option value="">${esc(L('Time.PhaseAsUnits'))}</option>${phases.map((p) => `<option value="${esc(p.id)}">${esc(p.label)}</option>`).join('')}</select></div>` : ''}
      <div class="form-group"><label>${esc(L('Time.Why'))}</label><input type="text" name="reason"></div></div>`,
    buttons: [
      { action: 'go', label: L('Time.Advance'), icon: 'fa-solid fa-hourglass-half', default: true, callback: (ev, b, d) => { const f = formOf(b, d); return { n: Math.max(1, Math.trunc(Number(field(f, 'n').value) || 1)), unit: field(f, 'unit').value, phase: field(f, 'phase')?.value || '', reason: field(f, 'reason').value.trim() }; } },
      { action: 'cancel', label: L('Dialog.Cancel'), icon: 'fa-solid fa-xmark' },
    ],
  });
  if (!r || typeof r !== 'object') return;
  await w.advanceTime([{ unit: r.unit, n: r.n }], r.phase, r.reason);
}

// ------------------------------------------------------------------ handouts

/** (The GM) sends a journal entry to the table: to everyone, or sealed for some seats. */
export async function sendHandout(app) {
  const w = app.writer;
  const st = w?.st;
  if (!st) { ui.notifications.warn(L('Actors.NeedOnline')); return; }
  const entries = game.journal.filter((j) => !j.getFlag(MODULE, 'entry')).sort((a, b) => a.name.localeCompare(b.name));
  if (!entries.length) { ui.notifications.warn(L('Handout.NoJournal')); return; }
  const names = w.names();
  const r = await choose({
    title: L('Handout.SendTitle'),
    width: 480,
    content: `<div class="tabula-form"><p>${esc(L('Handout.SendIntro'))}</p>
      <div class="form-group"><label>${esc(L('Handout.Which'))}</label><select name="entry">${entries.map((j) => `<option value="${j.id}">${esc(j.name)}</option>`).join('')}</select></div>
      <fieldset><legend>${esc(L('Handout.ToWhom'))}</legend>
        <label class="tabula-check-row"><input type="radio" name="to" value="all" checked> ${esc(L('Handout.Everyone'))}</label>
        ${st.seats.map((s) => `<label class="tabula-check-row"><input type="checkbox" name="seat" value="${esc(s.seat)}"> ${esc(names.seat(s.seat))} <span class="tabula-sub">(${esc(s.user)} · ${esc(L((st.keys?.[s.user] || []).length ? 'Handout.HasKeys' : 'Handout.NoKeys', { n: (st.keys?.[s.user] || []).length }))})</span></label>`).join('')}
      </fieldset><p class="tabula-hint">${esc(L('Handout.SealHint'))}</p></div>`,
    buttons: [
      { action: 'send', label: L('Handout.Send'), icon: 'fa-solid fa-paper-plane', default: true, callback: (ev, b, d) => {
        const f = formOf(b, d);
        return { entry: field(f, 'entry').value, seats: [...f.querySelectorAll('input[name="seat"]:checked')].map((x) => x.value) };
      } },
      { action: 'cancel', label: L('Dialog.Cancel'), icon: 'fa-solid fa-xmark' },
    ],
  });
  if (!r || typeof r !== 'object') return;
  const j = game.journal.get(r.entry);
  const pages = [...(j?.pages?.contents || [])];
  const html = pages.map((p) => (p.type === 'text' ? p.text?.content || '' : '')).join('\n');
  const d = document.createElement('div');
  d.innerHTML = html;
  const text = (d.textContent || '').trim() || j.name;
  await w.sendHandout({ title: j.name, text, html, seats: r.seats.length ? r.seats : null });
  ui.notifications.info(L('Notify.HandoutSent', { title: j.name }));
}

// ------------------------------------------------------------------ bastions

const bastionOf = (id) => (get('view')?.bastions || []).find((b) => b.id === id) || null;

/**
 * An order to one facility of a bastion: the GM's is committed at once (after a trial on the
 * bastion); a player's goes to the GM's Pending list, and is committed as their character's when
 * the GM accepts it.
 */
export async function orderBastion(app, holding, fid) {
  const b = bastionOf(holding);
  const f = b?.facilities.find((x) => x.id === fid);
  if (!f) return;
  if (!f.orders.length) { ui.notifications.warn(L('Bastion.NoOrders', { name: f.name })); return; }
  const isGM = game.user.isGM;
  const opts = f.orders.map((o) => `<option value="${esc(o.id)}" ${o.id === f.order ? 'selected' : ''}>${esc(o.name)}</option>`).join('');
  const outcomes = (id) => f.orders.find((o) => o.id === id)?.options || [];
  const r = await choose({
    title: L(isGM ? 'Bastion.GiveOrder' : 'Bastion.ProposeOrder'),
    width: 460,
    content: `<div class="tabula-form"><p><strong>${esc(f.name)}</strong>${f.ownerName ? ` <span class="tabula-sub">(${esc(f.ownerName)})</span>` : ''} · ${esc(f.statusText)}</p>
      <p class="tabula-hint">${esc(L(isGM ? 'Bastion.OrderIntroGM' : 'Bastion.OrderIntroPlayer'))}</p>
      <div class="form-group"><label>${esc(L('Bastion.Order'))}</label><select name="order"><option value="">${esc(L('Bastion.NoOrder'))}</option>${opts}</select></div>
      <div class="form-group tabula-option"><label>${esc(L('Bastion.Option'))}</label><select name="option"></select></div></div>`,
    render: (el) => {
      const sel = el?.querySelector('select[name="order"]');
      const opt = el?.querySelector('select[name="option"]');
      const fill = () => {
        const list = outcomes(sel.value);
        opt.innerHTML = list.map((o) => `<option value="${esc(o.id)}">${esc(o.name)}</option>`).join('');
        opt.closest('.tabula-option').hidden = !list.length;
      };
      if (sel && opt) { sel.addEventListener('change', fill); fill(); }
    },
    buttons: [
      { action: 'go', label: L(isGM ? 'Bastion.Give' : 'Bastion.Propose'), icon: 'fa-solid fa-chess-rook', default: true, callback: (ev, btn, d) => { const fm = formOf(btn, d); return { order: field(fm, 'order').value, option: field(fm, 'option')?.value || '' }; } },
      { action: 'cancel', label: L('Dialog.Cancel'), icon: 'fa-solid fa-xmark' },
    ],
  });
  if (!r || typeof r !== 'object') return;
  const order = { op: 'order', fid, order: r.order || null, ...(r.option && outcomes(r.order).length ? { option: r.option } : {}) };
  if (isGM) {
    await app.writer.orderBastion(holding, order);
    ui.notifications.info(L('Bastion.OrderGiven', { name: f.name }));
  } else {
    app.proposeOrder(holding, order);
    ui.notifications.info(L('Bastion.OrderProposed', { name: f.name }));
  }
}

/** (The GM) A crew's score: how it went, its payoff and heat (previewed by the crew's rules). */
export async function scoreHappened(app, holding) {
  const w = app.writer;
  const r0 = w?.bastions.get(holding);
  if (!r0?.state?.crew) return;
  const { scoreText } = await import('./bastion.js');
  const read = (el) => {
    const v = (n) => el.querySelector(`[name="${n}"]`);
    return {
      outcome: el.querySelector('input[name="outcome"]:checked')?.value || 'success',
      target_tier: Number(v('tier').value), quiet: v('quiet').checked, coin: Number(v('coin').value),
      exposure: Number(v('exposure').value), high_profile: v('profile').checked, hostile_turf: v('turf').checked, killing: v('killing').checked,
      crew_xp: Number(v('xp').value), entangle: v('entangle').checked,
    };
  };
  const sel = (name, list, def) => `<select name="${name}">${list.map(([v, l]) => `<option value="${v}" ${v === def ? 'selected' : ''}>${esc(l)}</option>`).join('')}</select>`;
  const scores = (w.model.calendar?.units || []).some((u) => u.id === 'score');
  const res = await choose({
    title: L('Bastion.ScoreTitle'),
    width: 520,
    content: `<div class="tabula-form tabula-score"><p class="tabula-hint">${esc(L('Bastion.ScoreIntro'))}</p>
      <fieldset><legend>${esc(L('Bastion.ScoreHow'))}</legend>
        <label class="tabula-check-row"><input type="radio" name="outcome" value="success" checked> ${esc(L('Bastion.ScoreSuccess'))}</label>
        <label class="tabula-check-row"><input type="radio" name="outcome" value="failure"> ${esc(L('Bastion.ScoreFailure'))}</label>
        <label class="tabula-check-row"><input type="radio" name="outcome" value="none"> ${esc(L('Bastion.ScoreNone'))}</label></fieldset>
      <div class="form-group"><label>${esc(L('Bastion.ScoreTier'))}</label>${sel('tier', [0, 1, 2, 3, 4, 5, 6].map((x) => [x, String(x)]), 0)}</div>
      <div class="form-group"><label>${esc(L('Bastion.ScoreCoin'))}</label>${sel('coin', [0, 2, 4, 6, 8, 10, 12, 16].map((x) => [x, String(x)]), 6)}</div>
      <label class="tabula-check-row"><input type="checkbox" name="quiet"> ${esc(L('Bastion.ScoreQuiet'))}</label>
      <div class="form-group"><label>${esc(L('Bastion.ScoreExposure'))}</label>${sel('exposure', [[0, '0'], [2, '2'], [4, '4'], [6, '6']], 2)}</div>
      <label class="tabula-check-row"><input type="checkbox" name="profile"> ${esc(L('Bastion.ScoreProfile'))}</label>
      <label class="tabula-check-row"><input type="checkbox" name="turf"> ${esc(L('Bastion.ScoreTurf'))}</label>
      <label class="tabula-check-row"><input type="checkbox" name="killing"> ${esc(L('Bastion.ScoreKilling'))}</label>
      <div class="form-group"><label>${esc(L('Bastion.ScoreXp'))}</label>${sel('xp', [0, 1, 2, 3, 4, 5, 6, 7, 8].map((x) => [x, String(x)]), 0)}</div>
      <label class="tabula-check-row"><input type="checkbox" name="entangle" checked> ${esc(L('Bastion.ScoreEntangle'))}</label>
      ${scores ? `<label class="tabula-check-row"><input type="checkbox" name="advance" checked> ${esc(L('Bastion.ScoreAdvance'))}</label>` : ''}
      <p class="tabula-preview"></p></div>`,
    render: (el) => {
      const form = el?.querySelector('.tabula-score');
      const out = form?.querySelector('.tabula-preview');
      if (!form || !out) return;
      const upd = () => { try { out.textContent = scoreText(w.bastions.get(holding), read(form)); } catch (e) { out.textContent = e.message; } };
      form.addEventListener('change', upd);
      upd();
    },
    buttons: [
      { action: 'go', label: L('Bastion.ScoreGo'), icon: 'fa-solid fa-mask', default: true, callback: (ev, btn, d) => { const fm = formOf(btn, d); return { cmd: read(fm), advance: !!fm.querySelector('[name="advance"]')?.checked }; } },
      { action: 'cancel', label: L('Dialog.Cancel'), icon: 'fa-solid fa-xmark' },
    ],
  });
  if (!res || typeof res !== 'object') return;
  await w.scoreHappened(holding, res.cmd, { advance: res.advance });
  ui.notifications.info(L('Bastion.ScoreSent'));
}
