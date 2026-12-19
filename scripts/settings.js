// The module's settings. World settings are the table's link and the switches (every player's
// client reads them: nothing secret there); client settings stay in the GM's browser (the
// sign-in, the device keys that open sealed handouts, entries waiting to be sent).
export const MODULE = 'tabula-foundry';
export const CHANNEL = `module.${MODULE}`;
export const DEFAULTS = {
  server: 'https://lilienstern.fantasymaps.org',
  issuer: 'https://auth.fantasymaps.org',
  // AOTM's application at the identity provider: Lilienstern accepts its tokens.
  clientId: '336784454796257311',
  openbastion: 'https://www.fantasymaps.org/openbastion/',
  // The scribe: live transcripts that know who speaks (integrations/ttt.md). Empty: no Scribe section.
  scribe: 'https://scribe.fantasymaps.org',
};

/** The switches: one per direction (the GM turns each off in the module settings). */
export const SWITCHES = ['actorsOut', 'actorsIn', 'rolls', 'handouts', 'chat'];

export function registerSettings(onChange) {
  const world = (key, type, def, config = false, extra = {}) => game.settings.register(MODULE, key, {
    scope: 'world', config, type, default: def,
    ...(config ? { name: `TABULA.Settings.${key}.Name`, hint: `TABULA.Settings.${key}.Hint` } : {}),
    onChange: () => onChange?.(key), ...extra,
  });
  const client = (key, type, def) => game.settings.register(MODULE, key, { scope: 'client', config: false, type, default: def, onChange: () => onChange?.(key) });

  world('server', String, DEFAULTS.server, true, { requiresReload: false });
  for (const s of SWITCHES) world(s, Boolean, s !== 'chat', true);
  world('issuer', String, DEFAULTS.issuer, true);
  world('clientId', String, DEFAULTS.clientId, true);
  // OpenBastion's page, for "Open in OpenBastion" (its ?party= link opens the table there).
  world('openbastion', String, DEFAULTS.openbastion, true);
  // The scribe's address, and where its transcript goes in Foundry: nowhere, chat cards (for the
  // GMs and the speaker's players), or a journal entry per session (the GMs').
  world('scribe', String, DEFAULTS.scribe, true);
  world('scribeOut', String, 'journal', true, { choices: { off: 'TABULA.Scribe.Out.off', chat: 'TABULA.Scribe.Out.chat', journal: 'TABULA.Scribe.Out.journal' } });
  // The linked party: { id, name, model, ruleset }; the actors: { [actorId]: { seat, character, holder } }.
  world('party', Object, {});
  world('links', Object, {});
  // How far the table's news has reached this world (chat cards, handouts): { party, seq }.
  world('processed', Object, {});
  // Foundry players' changes to values the GM decides, held for the GM (AOTM-held sheets).
  world('requests', Array, []);
  // Foundry players' orders to a bastion, held for the GM: [{ id, user, holding, order, by, at }].
  world('orders', Array, []);
  // The table as the writer last saw it, for every client's Table tab (no secrets: see view.js).
  world('view', Object, {});

  client('token', String, '');
  client('refresh', String, '');
  client('keys', Object, {});
  client('outbox', Array, []);
  client('known', Array, []);
  // The scribe's running session (its control token: this browser only), and the GM's choices.
  client('scribeSession', Object, {});
  client('scribePrefs', Object, { langs: ['it', 'en'], log: true });
}

export const get = (key) => game.settings.get(MODULE, key);

/**
 * The sign-in application's id, as a string. An id of 18 digits saved as a number (a world where
 * the setting was once stored that way) has lost its last digits: the default's is taken back.
 */
export function clientId() {
  const v = String(get('clientId') ?? '').trim();
  if (!v) return DEFAULTS.clientId;
  // "336784454796257300": the default, once a number (JavaScript keeps 15 to 17 digits).
  if (/^\d{16,}$/.test(v) && v !== DEFAULTS.clientId && Number(v) === Number(DEFAULTS.clientId)) return DEFAULTS.clientId;
  return v;
}
export const set = (key, value) => game.settings.set(MODULE, key, value);
export const on = (key) => !!game.settings.get(MODULE, key);
