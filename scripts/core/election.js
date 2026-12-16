// Which Foundry client talks to the table: one GM's, and only one even when several GMs are
// connected. Every client computes the same answer from what it knows (the users connected, and
// which GMs said they are signed in), so nobody needs to ask.

/**
 * The writer among `users` (Foundry's User documents, or `{id, active, isGM}`): an active GM,
 * preferring those who said they hold a Tabula sign-in (`signedIn`: user id → true), then the
 * lowest user id. Null when no GM is connected.
 */
export function electWriter(users, signedIn = {}) {
  const gms = [...users].filter((u) => u.active && u.isGM).sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  if (!gms.length) return null;
  return gms.find((u) => signedIn[u.id]) || gms[0];
}
