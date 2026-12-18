// Signing the GM in with their AOTM account (the identity provider AOTM and Lilienstern share,
// Zitadel), three ways:
//
// 1. Device sign-in (OAuth 2.0 device authorization grant, RFC 8628): the module shows a short
//    code and a link; the GM approves on any device; the module polls for the token. It needs no
//    redirect back into Foundry, so it works for a Foundry server at any address — when the
//    provider allows the grant for the application (see the README: an administrator ticks
//    "Device Code" on the application, or makes an application for Tabula for Foundry VTT).
// 2. A sign-in window (authorization code with PKCE): works where the provider lists
//    `<this Foundry>/modules/tabula-foundry/oidc-callback.html` among the application's redirect URIs.
// 3. Pasting a token: always works (a token from AOTM's site).
//
// The token is kept in this browser only (a client setting): never in the world, which players
// can read. The id token is used (its audience is the application, which Lilienstern checks).
import { get, set, MODULE } from './settings.js';

const B64 = (bytes) => btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const random = (n) => B64(globalThis.crypto.getRandomValues(new Uint8Array(n)));
const fail = (code, message) => Object.assign(new Error(message), { code });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
export const MESSAGE = 'tabula:oidc';

/** The claims of a JWT, unverified (to show who is signed in, and until when). */
export function claimsOf(token) {
  try {
    const p = String(token).split('.')[1].replace(/-/g, '+').replace(/_/g, '/');
    return JSON.parse(decodeURIComponent(escape(atob(p + '='.repeat((4 - (p.length % 4)) % 4)))));
  } catch { return null; }
}

/** { user, exp, valid } of a token, or null. */
export function describeToken(token) {
  const c = token ? claimsOf(token) : null;
  if (!c) return null;
  return { user: c.preferred_username || c.email || c.sub || '', exp: c.exp || null, valid: !c.exp || c.exp * 1000 > Date.now() + 30_000 };
}

const discovered = new Map();
async function discover(issuer) {
  const base = issuer.replace(/\/+$/, '');
  if (discovered.has(base)) return discovered.get(base);
  const r = await fetch(`${base}/.well-known/openid-configuration`);
  if (!r.ok) throw fail('net', `the identity provider did not answer (${r.status})`);
  const c = await r.json();
  discovered.set(base, c);
  return c;
}

async function tokenCall(cfg, params) {
  const r = await fetch(cfg.token_endpoint, { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams(params).toString() });
  let j = {};
  try { j = await r.json(); } catch { /* not JSON */ }
  return { ok: r.ok, status: r.status, body: j };
}

function keep(j) {
  const token = j.id_token || j.access_token;
  if (!token) throw fail('token', 'the identity provider gave no token');
  set('token', token);
  if (j.refresh_token) set('refresh', j.refresh_token);
  return token;
}

/** How long before its end a token is refreshed (when a refresh token is kept), and the GM warned (when not). */
export const REFRESH_AHEAD = 5 * 60_000;
export const WARN_AHEAD = 15 * 60_000;

/** Milliseconds until a token ends (Infinity: it says no end; null: no token). */
export function timeLeft(token) {
  const d = describeToken(token);
  if (!d) return null;
  return d.exp ? d.exp * 1000 - Date.now() : Infinity;
}

/** A new token from the kept refresh token, or null (none kept, refused, or offline). */
export async function refresh({ issuer, clientId }) {
  const rt = get('refresh');
  if (!rt) return null;
  try {
    const cfg = await discover(issuer);
    const r = await tokenCall(cfg, { grant_type: 'refresh_token', refresh_token: rt, client_id: clientId, scope: 'openid profile email offline_access' });
    if (r.ok) return keep(r.body);
    if (r.status === 400 || r.status === 401) set('refresh', '');
  } catch { /* offline: try again later */ }
  return null;
}

/**
 * The current token: refreshed first when it ends within REFRESH_AHEAD and a refresh token is
 * kept; null when it has ended and cannot be refreshed.
 */
export async function currentToken(auth) {
  const t = get('token');
  const d = describeToken(t);
  const left = timeLeft(t);
  if (d?.valid && (left > REFRESH_AHEAD || !get('refresh'))) return t;
  const fresh = await refresh(auth);
  if (fresh) return fresh;
  return d?.valid ? t : d ? null : (t || null);
}

export function signOut() { set('token', ''); set('refresh', ''); }

export function pasteToken(token) {
  const t = String(token || '').trim().replace(/^Bearer\s+/i, '').replace(/^"|"$/g, '');
  const d = describeToken(t);
  if (!d) throw fail('token', 'this is not a token (it should have three parts separated by dots)');
  if (!d.valid) throw fail('expired', 'this token has expired: copy a fresh one');
  set('token', t);
  set('refresh', '');
  return d;
}

/**
 * Device sign-in. `onCode({ code, url, urlComplete, expires })` shows the code; `signal` (an
 * AbortSignal) stops waiting. Resolves to the token.
 */
export async function deviceSignIn({ issuer, clientId, onCode, signal }) {
  const cfg = await discover(issuer);
  if (!cfg.device_authorization_endpoint) throw fail('setup', 'the identity provider has no device sign-in');
  const r = await fetch(cfg.device_authorization_endpoint, { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ client_id: clientId, scope: 'openid profile email offline_access' }).toString() });
  const d = await r.json().catch(() => ({}));
  if (!r.ok) throw refusal(d, r.status);
  // Ask once at once: an identity provider that refuses the grant for this application says so
  // now (Zitadel: unauthorized_client), before anyone is shown a code that could never work.
  const first = await tokenCall(cfg, { grant_type: 'urn:ietf:params:oauth:grant-type:device_code', device_code: d.device_code, client_id: clientId });
  if (first.ok) return keep(first.body);
  if (!['authorization_pending', 'slow_down'].includes(first.body.error)) throw refusal(first.body, first.status);
  onCode?.({ code: d.user_code, url: d.verification_uri, urlComplete: d.verification_uri_complete || d.verification_uri, expires: d.expires_in });
  let wait = Math.max(5, Number(d.interval) || 5) * 1000;
  const end = Date.now() + (Number(d.expires_in) || 300) * 1000;
  while (Date.now() < end) {
    await sleep(wait);
    if (signal?.aborted) throw fail('cancelled', 'the sign-in was cancelled');
    const t = await tokenCall(cfg, { grant_type: 'urn:ietf:params:oauth:grant-type:device_code', device_code: d.device_code, client_id: clientId });
    if (t.ok) return keep(t.body);
    const e = t.body.error;
    if (e === 'authorization_pending') continue;
    if (e === 'slow_down') { wait += 5000; continue; }
    if (e === 'expired_token') break;
    throw refusal(t.body, t.status);
  }
  throw fail('expired', 'the code expired before it was approved');
}

/**
 * What an identity provider's refusal of the device grant means. `device-off`: the application
 * does not allow sign-in with a code (Zitadel answers `unauthorized_client`, "grant_type
 * device_code not allowed", until an administrator ticks Device Code for it).
 */
export function refusal(body = {}, status = 400) {
  const e = body.error || '';
  const why = String(body.error_description || '');
  if (e === 'unauthorized_client' || (e === 'invalid_client' && /grant|device/i.test(why)) || /device_code not allowed|grant type.*not allowed/i.test(why)) {
    return fail('device-off', 'the identity provider does not allow sign-in with a code for this application yet');
  }
  if (e === 'access_denied') return fail('denied', 'the sign-in was refused');
  return fail('device', why || e || `the identity provider refused (${status})`);
}

/** The redirect URI of the sign-in window: this Foundry's copy of the module's callback page. */
export const callbackUrl = () => new URL(`modules/${MODULE}/oidc-callback.html`, window.location.href.replace(/\/(game|join|setup)([?#].*)?$/, '/')).toString();

/** Sign-in window (PKCE). Call it from a click. Resolves to the token. */
export async function windowSignIn({ issuer, clientId }) {
  if (!globalThis.crypto?.subtle) throw fail('insecure', 'this page is not served over https, so the sign-in window cannot work: use the code or paste a token');
  const verifier = random(48);
  const state = random(16);
  const popup = window.open('about:blank', 'tabula-oidc', 'width=480,height=720');
  if (!popup) throw fail('popup', 'the sign-in window was blocked: allow pop-ups for this page');
  const cfg = await discover(issuer);
  const challenge = B64(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier))));
  const redirect = callbackUrl();
  const u = new URL(cfg.authorization_endpoint);
  u.search = new URLSearchParams({ client_id: clientId, response_type: 'code', redirect_uri: redirect, scope: 'openid profile email offline_access', state, code_challenge: challenge, code_challenge_method: 'S256' }).toString();
  popup.location.href = u.toString();
  const code = await new Promise((resolve, reject) => {
    let bc = null;
    const done = (d) => {
      if (!d || d.type !== MESSAGE || d.state !== state) return;
      window.removeEventListener('message', onMsg);
      bc?.close();
      clearInterval(watch);
      if (d.code) resolve(d.code); else reject(fail('cancelled', d.error || 'the sign-in was cancelled'));
    };
    const onMsg = (e) => { if (e.origin === window.location.origin) done(e.data); };
    window.addEventListener('message', onMsg);
    try { bc = new BroadcastChannel(MESSAGE); bc.onmessage = (e) => done(e.data); } catch { /* none */ }
    const watch = setInterval(() => { if (popup.closed) { clearInterval(watch); setTimeout(() => reject(fail('cancelled', 'the sign-in window was closed')), 800); } }, 500);
  });
  const r = await tokenCall(cfg, { grant_type: 'authorization_code', code, redirect_uri: redirect, client_id: clientId, code_verifier: verifier });
  if (!r.ok) throw fail('token', r.body.error_description || `the identity provider refused the sign-in (${r.status})`);
  return keep(r.body);
}
