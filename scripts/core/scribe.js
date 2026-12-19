// The scribe (openfantasymap/scribe): it transcribes the table and knows who speaks (Tabula's
// integrations/ttt.md). Plain logic, no Foundry: the GM's session (an app token from the party's
// Lilienstern server, the session, its end), the live transcript from the events socket, the
// corrections, and a QR code as SVG. AOTM's master view does the same (src/app/live/scribe.ts in
// openfantasymap/charsheet); the two are kept in step by hand.
import { create as qrCreate } from '../../lib/qrcode/qrcode.js';

const trim = (u) => String(u || '').replace(/\/+$/, '');
const why = (b) => String(b?.detail ?? b?.why ?? b?.code ?? '').slice(0, 300);

/** A failure the GM can act on: `code` picks the words (Scribe.Err.<code>), `detail` is the server's. */
export class ScribeError extends Error {
  constructor(code, detail = '') { super(detail || code); this.code = code; this.detail = detail; }
}

/** The Lilienstern step (the app token). */
export function lilError(status, body = null) {
  if (status === undefined || status === 0 || status >= 500) return new ScribeError('lilDown', why(body));
  if (status === 401) return new ScribeError('expired', why(body));
  if (status === 403) return new ScribeError('notMaster', why(body));
  if (status === 404) return new ScribeError('noParty', why(body));
  return new ScribeError('refused', why(body));
}

/** The scribe step (the session). */
export function scribeError(status, body = null) {
  const d = why(body);
  if (status === undefined || status === 0) return new ScribeError('down', d);
  if (status === 503) return new ScribeError('busy', d);
  if (status === 404) return new ScribeError('ended', d);
  if (status === 403 && /expired|unknown token|revoked/i.test(d)) return new ScribeError('expired', d);
  if (status === 502) return new ScribeError('lilDown', d);
  if (status >= 500) return new ScribeError('down', d);
  return new ScribeError('refused', d);
}

async function call(f, url, init) {
  const r = await f(url, init);
  const text = await r.text();
  let body = null;
  try { body = text ? JSON.parse(text) : null; } catch { body = { detail: text.slice(0, 200) }; }
  return { status: r.status, body };
}

/** The number of the session the scribe transcribes: the live one, else the next. */
export function sessionNumber(st) {
  const s = st?.session;
  if (s?.live && Number.isInteger(s.number) && s.number >= 1) return s.number;
  return (Number.isInteger(s?.number) ? s.number : 0) + 1;
}

export const LANGS = ['it', 'en', 'de', 'fr', 'es'];
export function langChoice(picked) {
  const l = (picked || []).filter((x) => LANGS.includes(x));
  return l.length ? l : 'auto';
}

async function revokeApp(f, seq, pid, id, token) {
  if (!id) return;
  await f(`${trim(seq)}/tabula/parties/${encodeURIComponent(pid)}/apps/${encodeURIComponent(id)}`, { method: 'DELETE', headers: { authorization: `Bearer ${await token()}` } });
}

/**
 * (GM) Starts a session: an app token for the scribe (transcript:write, context:read), then the
 * session with it. The GM's own token never reaches the scribe. Throws ScribeError; when the
 * scribe refuses, the app token is revoked again.
 */
export async function startScribe(o) {
  const f = o.fetch || globalThis.fetch.bind(globalThis);
  const seq = trim(o.sequencer);
  const scribe = trim(o.scribe);
  if (!o.pid) throw new ScribeError('noParty');
  const hours = o.hours || 8;
  let app;
  try {
    const r = await call(f, `${seq}/tabula/parties/${encodeURIComponent(o.pid)}/apps`, {
      method: 'POST',
      headers: { authorization: `Bearer ${await o.token()}`, 'content-type': 'application/json' },
      body: JSON.stringify({ app: 'scribe', scope: ['transcript:write', 'context:read'], ttl: Math.round(hours * 3600) + 600, label: `Scribe, session ${o.number} (Foundry)` }),
    });
    if (r.status >= 300) throw lilError(r.status, r.body);
    app = r.body;
  } catch (e) {
    throw e instanceof ScribeError ? e : lilError(undefined, { detail: e?.message });
  }
  const revoke = () => revokeApp(f, seq, o.pid, app.id, o.token).catch(() => undefined);
  let r;
  try {
    r = await call(f, `${scribe}/sessions`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ party: { sequencer: seq, id: o.pid, token: app.token }, lang: o.lang, log: o.log, number: o.number, masterLabel: o.masterLabel || 'GM', hours }),
    });
  } catch (e) {
    await revoke();
    throw scribeError(undefined, { detail: e?.message });
  }
  if (r.status >= 300) { await revoke(); throw scribeError(r.status, r.body); }
  const s = r.body;
  return {
    session: s.session, expires: s.expires, lang: s.lang, log: !!s.log, number: s.number ?? o.number,
    whip: s.whip, control: s.control, listen: s.listen, events: s.events,
    qrText: s.qrText, deepLink: s.deepLink, links: s.links || [],
    appId: app.id || null, scribe, pid: o.pid, sequencer: seq,
  };
}

/** (GM) Ends a session (a session already over is fine), then revokes its app token. */
export async function stopScribe(s, token, fetchFn) {
  const f = fetchFn || globalThis.fetch.bind(globalThis);
  let r;
  try {
    r = await call(f, `${trim(s.scribe)}/sessions/${encodeURIComponent(s.session)}`, { method: 'DELETE', headers: { authorization: `Bearer ${s.control}` } });
  } catch (e) {
    throw scribeError(undefined, { detail: e?.message });
  }
  if (r.status >= 300 && r.status !== 404) throw scribeError(r.status, r.body);
  await revokeApp(f, s.sequencer, s.pid, s.appId, token).catch(() => undefined);
  return r.status === 404 ? {} : r.body || {};
}

/** The session's status (sources, devices, counts), or ScribeError('ended'). */
export async function scribeStatus(s, fetchFn) {
  const f = fetchFn || globalThis.fetch.bind(globalThis);
  let r;
  try {
    r = await call(f, `${trim(s.scribe)}/sessions/${encodeURIComponent(s.session)}`, { headers: { authorization: `Bearer ${s.control}` } });
  } catch (e) {
    throw scribeError(undefined, { detail: e?.message });
  }
  if (r.status === 404 || r.status === 401) throw new ScribeError('ended', why(r.body));
  if (r.status >= 300) throw scribeError(r.status, r.body);
  return r.body;
}

/** Per seat: a device listening now, connected but quiet, or (absent) off. */
export function deviceStates(status) {
  const out = {};
  for (const d of status?.devices || []) {
    if (d.live) out[d.seat] = 'listening';
    else if (!out[d.seat]) out[d.seat] = 'connected';
  }
  return out;
}

/** Whether the scribe is unsure of a line's speaker (below 0.5, nobody, or an unnamed voice). */
export function unsure(m) {
  if (m?.attribution === 'manual' || m?.attribution === 'discord') return false;
  if (!m?.attribution || m.attribution === 'none' || m.role === 'other') return true;
  return !(Number(m.speakerConfidence) >= 0.5);
}

/** "That was Isra", as the events socket takes it. */
export const correctMessage = (segment, seat) => ({ t: 'correct', segment, seat });

export const colourOf = (index) => ((index % 8) + 8) % 8;

/** The live transcript: speakers and lines from the events socket's messages. */
export class TranscriptState {
  constructor(keep = 400) { this.keep = keep; this.speakers = []; this.lines = []; this.ended = false; this.byId = new Map(); }

  /** The seats a line can be corrected to: the master and the players. */
  get seats() {
    return this.speakers.filter((s) => s.role === 'master' || s.role === 'player')
      .map((s) => ({ key: s.role === 'master' ? 'master' : s.seat || '', label: s.label, index: s.index })).filter((s) => s.key);
  }

  /** Applies a message; returns the line it added or changed (or true for a welcome or the end). */
  apply(m) {
    if (!m || typeof m !== 'object') return false;
    if (m.t === 'welcome') {
      this.speakers = Array.isArray(m.speakers) ? m.speakers : [];
      this.lines = [];
      this.byId.clear();
      for (const s of m.segments || []) this.put(s);
      this.sort();
      return true;
    }
    if (m.type === 'session.end') { this.ended = true; return true; }
    if (typeof m.id === 'string' && typeof m.text === 'string' && !m.t) {
      const isNew = !this.byId.has(m.id);
      const line = this.put(m);
      if (isNew) this.sort();
      return line || false;
    }
    return false;
  }

  pending(id, key) { const l = this.byId.get(id); if (l) l.pending = key; }

  put(m) {
    const old = this.byId.get(m.id);
    if (old && Number(m.rev ?? 0) < old.rev) return null;
    const role = String(m.role || 'other');
    const line = {
      id: m.id, text: String(m.text || ''), key: role === 'master' ? 'master' : role === 'player' ? String(m.seat || '') : '',
      label: String(m.speaker || '?'), index: Number(m.speakerIndex ?? -1), role,
      confidence: Number(m.speakerConfidence ?? 0), attribution: String(m.attribution || 'none'), overlap: !!m.overlap,
      rev: Number(m.rev ?? 0), t0: String(m.t0 || m.timestamp || ''), unsure: unsure(m), seat: m.seat || null,
    };
    if (old) { Object.assign(old, line); delete old.pending; return old; }
    this.lines.push(line);
    this.byId.set(line.id, line);
    return line;
  }

  sort() {
    this.lines.sort((a, b) => (a.t0 < b.t0 ? -1 : a.t0 > b.t0 ? 1 : 0));
    if (this.lines.length > this.keep) for (const l of this.lines.splice(0, this.lines.length - this.keep)) this.byId.delete(l.id);
  }
}

/** A QR code as an SVG string (black on white, a quiet zone of 4 modules), sized by its viewBox. */
export function qrSvg(text, { level = 'M', label = 'QR' } = {}) {
  const q = qrCreate(String(text), { errorCorrectionLevel: level });
  const n = q.modules.size;
  const d = q.modules.data;
  const pad = 4;
  let path = '';
  for (let y = 0; y < n; y++) {
    for (let x = 0; x < n; x++) {
      if (!d[y * n + x]) continue;
      let w = 1;
      while (x + w < n && d[y * n + x + w]) w++;
      path += `M${x + pad} ${y + pad}h${w}v1h-${w}z`;
      x += w - 1;
    }
  }
  const size = n + 2 * pad;
  const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${size} ${size}" role="img" aria-label="${esc(label)}" shape-rendering="crispEdges"><rect width="${size}" height="${size}" fill="#fff"/><path d="${path}" fill="#000"/></svg>`;
}

/** The transcript of a session as HTML (a journal page): one paragraph per line, in time order. */
export function transcriptHtml(lines, { esc, time = (iso) => iso.slice(11, 19) } = {}) {
  const e = esc || ((s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]));
  return lines.map((l) => `<p data-segment="${e(l.id)}"><span class="tabula-sub">${e(time(l.t0))}</span> <strong>${e(l.label)}${l.unsure ? ' (?)' : ''}:</strong> ${e(l.text)}</p>`).join('\n');
}
