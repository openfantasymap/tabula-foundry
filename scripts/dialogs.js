// The GM's dialogs: sign in, link the world to a party, link actors to seats, ask a roll,
// advance time, invite a player. Each one has a way out (Cancel or Close) at every step.
import { invite as makeInvite } from '../vendor/tabula/index.js';
import { bookFor } from './core/sheets.js';
import { deviceSignIn, windowSignIn, pasteToken, signOut, describeToken, callbackUrl } from './auth.js';
import { MODULE, get, set } from './settings.js';
import { L, esc } from './i18n.js';

const D = () => foundry.applications.api.DialogV2;
const elOf = (x) => (x instanceof HTMLElement ? x : x?.element || x?.[0] || null);
const formOf = (button, dialog) => button?.form || elOf(dialog)?.querySelector('form');
const field = (form, name) => form?.elements?.namedItem(name);

async function choose({ title, content, buttons, render, width = 460 }) {
  return D().wait({
    window: { title, icon: 'fa-solid fa-people-group' },
    position: { width },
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
  const auth = { issuer: get('issuer'), clientId: get('clientId') };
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
    const hint = e.code === 'device-off' ? L('SignIn.DeviceOff') : e.code === 'insecure' ? L('SignIn.Insecure') : '';
    ui.notifications.error(`${L('SignIn.Failed', { why: e.message })} ${hint}`, { permanent: !!hint });
  }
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
    await waiting.catch(() => {});
    try { if (dlg?.rendered) await dlg.close(); } catch { /* closed */ }
  }
}

async function pasteDialog() {
  const r = await choose({
    title: L('SignIn.PasteTitle'),
    content: `<div class="tabula-form"><p>${esc(L('SignIn.PasteHelp'))}</p><textarea name="token" rows="5" placeholder="eyJ…"></textarea></div>`,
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

export async function linkParty(app) {
  if (!describeToken(get('token'))?.valid) { ui.notifications.warn(L('Link.SignInFirst')); return signIn(app); }
  const party = get('party') || {};
  const server = get('server');
  const known = (get('known') || []).filter((p) => p.server === server.replace(/\/+$/, ''));
  const book = bookFor(game.system.id);
  const options = known.map((p) => `<option value="${esc(p.id)}" ${p.id === party.id ? 'selected' : ''}>${esc(p.name)} (${esc(p.id)})</option>`).join('');
  const r = await choose({
    title: L('Link.Title'),
    width: 520,
    content: `<div class="tabula-form">
      <p>${esc(L('Link.Intro'))}</p>
      <div class="form-group"><label>${esc(L('Link.Server'))}</label><input type="url" name="server" value="${esc(server)}"></div>
      ${known.length ? `<div class="form-group"><label>${esc(L('Link.Known'))}</label><select name="known"><option value="">—</option>${options}</select></div>` : ''}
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
        ${st.seats.map((s) => `<label class="tabula-check-row"><input type="checkbox" name="seat" value="${esc(s.seat)}"> ${esc(names.seat(s.seat))} <span class="tabula-sub">(${esc(s.user)})</span></label>`).join('')}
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
