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
  // The linked party: { id, name, model, ruleset }; the actors: { [actorId]: { seat, character, holder } }.
  world('party', Object, {});
  world('links', Object, {});
  // How far the table's news has reached this world (chat cards, handouts): { party, seq }.
  world('processed', Object, {});
  // Foundry players' changes to values the GM decides, held for the GM (AOTM-held sheets).
  world('requests', Array, []);
  // The table as the writer last saw it, for every client's Table tab (no secrets: see view.js).
  world('view', Object, {});

  client('token', String, '');
  client('refresh', String, '');
  client('keys', Object, {});
  client('outbox', Array, []);
  client('known', Array, []);
}

export const get = (key) => game.settings.get(MODULE, key);
export const set = (key, value) => game.settings.set(MODULE, key, value);
export const on = (key) => !!game.settings.get(MODULE, key);
