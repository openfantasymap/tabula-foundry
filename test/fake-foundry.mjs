// A minimal fake of the Foundry client API the module touches: game (settings, users, actors,
// journal, folders, i18n, world, system), Hooks, ui, foundry.utils, CONST, Actor with update and
// embedded items and status effects, JournalEntry and Folder, Journal.show, ChatMessage, and a
// bare document.createElement. Enough to run the module's logic in Node.
const clone = (v) => (v === undefined ? undefined : JSON.parse(JSON.stringify(v)));

export function getProperty(o, path) { return String(path).split('.').reduce((a, k) => (a === null || a === undefined ? undefined : a[k]), o); }
export function setProperty(o, path, v) {
  const parts = String(path).split('.');
  let cur = o;
  parts.forEach((k, i) => {
    if (i === parts.length - 1) {
      if (k.startsWith('-=')) delete cur[k.slice(2)]; else cur[k] = v;
    } else cur = (cur[k] ??= {});
  });
}

export class FakeHooks {
  constructor() { this.h = new Map(); }
  on(name, fn) { (this.h.get(name) || this.h.set(name, []).get(name)).push(fn); return fn; }
  once(name, fn) { return this.on(name, fn); }
  callAll(name, ...args) { for (const f of this.h.get(name) || []) f(...args); return true; }
  call(name, ...args) { return this.callAll(name, ...args); }
}

let ids = 0;
const newId = () => `id${String(++ids).padStart(14, '0')}`;

const LEVELS = { NONE: 0, LIMITED: 1, OBSERVER: 2, OWNER: 3 };

/** Foundry's rule: a GM can do anything; else the user's own level, or the default. */
function permitted(ownership, user, level) {
  if (!user) return false;
  if (user.isGM) return true;
  const own = ownership || {};
  const has = own[user.id] ?? own.default ?? LEVELS.NONE;
  return has >= (typeof level === 'number' ? level : LEVELS[level]);
}

export class FakeActor {
  constructor(data) {
    this._data = clone({ effects: [], items: [], flags: {}, ...data });
    this._data._id ||= newId();
  }
  get id() { return this._data._id; }
  get name() { return this._data.name; }
  get system() { return this._data.system; }
  get documentName() { return 'Actor'; }
  toObject() { return clone(this._data); }
  getFlag(scope, key) { return this._data.flags?.[scope]?.[key]; }
  async setFlag(scope, key, v) { ((this._data.flags ||= {})[scope] ||= {})[key] = clone(v); }
  /** Without `ownership` in its data an actor is everyone's (the older tests); with it, Foundry's rule. */
  testUserPermission(user, level) { return this._data.ownership ? permitted(this._data.ownership, user, level) : true; }
  get isOwner() { return true; }
  async update(changes, options = {}) {
    for (const [k, v] of Object.entries(changes)) setProperty(this._data, k, clone(v));
    globalThis.Hooks.callAll('updateActor', this, changes, options, globalThis.game.user.id);
    return this;
  }
  async createEmbeddedDocuments(type, docs, options = {}) {
    const made = [];
    for (const d of docs) {
      const doc = clone(d);
      if (!options.keepId || !doc._id) doc._id = newId();
      this._data.items.push(doc);
      made.push(doc);
      globalThis.Hooks.callAll('createItem', { parent: this, ...doc }, options, globalThis.game.user.id);
    }
    return made;
  }
  async updateEmbeddedDocuments(type, updates, options = {}) {
    for (const u of updates) {
      const it = this._data.items.find((i) => i._id === u._id);
      for (const [k, v] of Object.entries(u)) if (k !== '_id') setProperty(it, k, clone(v));
      globalThis.Hooks.callAll('updateItem', { parent: this, ...it }, u, options, globalThis.game.user.id);
    }
  }
  async deleteEmbeddedDocuments(type, idList, options = {}) {
    for (const id of idList) {
      const it = this._data.items.find((i) => i._id === id);
      this._data.items = this._data.items.filter((i) => i._id !== id);
      globalThis.Hooks.callAll('deleteItem', { parent: this, ...it }, options, globalThis.game.user.id);
    }
  }
  async toggleStatusEffect(id, { active } = {}) {
    const has = this._data.effects.find((e) => (e.statuses || []).includes(id));
    if (active && !has) {
      const e = { _id: newId(), name: id, statuses: [id], disabled: false };
      this._data.effects.push(e);
      globalThis.Hooks.callAll('createActiveEffect', { parent: this, ...e }, {}, globalThis.game.user.id);
    } else if (!active && has) {
      this._data.effects = this._data.effects.filter((e) => e !== has);
      globalThis.Hooks.callAll('deleteActiveEffect', { parent: this, ...has }, {}, globalThis.game.user.id);
    }
  }
}

class FakeFolder {
  constructor(data) { this._data = clone({ flags: {}, ...data }); this._data._id ||= newId(); }
  get id() { return this._data._id; }
  get name() { return this._data.name; }
  get type() { return this._data.type; }
  getFlag(scope, key) { return this._data.flags?.[scope]?.[key]; }
  static async create(data) { const f = new FakeFolder(data); globalThis.game.folders.push(f); return f; }
}

export class FakeJournalEntry {
  constructor(data) {
    this._data = clone({ flags: {}, ownership: { default: LEVELS.NONE }, pages: [], ...data });
    this._data._id ||= newId();
    this.pages = { contents: this._data.pages.map((p) => ({ _id: newId(), ...p, documentName: 'JournalEntryPage', parent: this })) };
  }
  get id() { return this._data._id; }
  get uuid() { return `JournalEntry.${this.id}`; }
  get name() { return this._data.name; }
  get folder() { return this._data.folder; }
  get ownership() { return this._data.ownership; }
  get documentName() { return 'JournalEntry'; }
  getFlag(scope, key) { return this._data.flags?.[scope]?.[key]; }
  testUserPermission(user, level) { return permitted(this._data.ownership, user, level); }
  static async create(data) {
    const j = new FakeJournalEntry(data);
    globalThis.game.journal.push(j);
    globalThis.Hooks.callAll('createJournalEntry', j, {}, globalThis.game.user.id);
    return j;
  }
}

class Collection extends Array {
  get(id) { return this.find((x) => x.id === id); }
  getName(n) { return this.find((x) => x.name === n); }
  get contents() { return [...this]; }
}

/** Installs the fake globals; returns handles for the test. */
export function install({ system = 'blades-in-the-dark', users = [{ id: 'gm1', name: 'GM', isGM: true, active: true }], user = 'gm1' } = {}) {
  const settings = new Map();
  const g = {
    settings: {
      get: (m, k) => clone(settings.get(`${m}.${k}`)),
      set: async (m, k, v) => { settings.set(`${m}.${k}`, clone(v)); return v; },
      register: (m, k, o) => { if (!settings.has(`${m}.${k}`)) settings.set(`${m}.${k}`, clone(o.default)); },
    },
    i18n: { localize: (k) => k, format: (k, d) => `${k}${d ? ` ${JSON.stringify(d)}` : ''}` },
    users: Collection.from(users),
    actors: new Collection(),
    messages: new Collection(),
    journal: new Collection(),
    folders: new Collection(),
    world: { id: 'test-world', title: 'Test world' },
    system: { id: system, title: system },
    release: { generation: 13 },
  };
  g.user = g.users.get(user);
  globalThis.game = g;
  globalThis.Hooks = new FakeHooks();
  globalThis.ui = { notifications: { info() {}, warn() {}, error() {} } };
  globalThis.foundry = { utils: { getProperty, setProperty } };
  globalThis.Actor = FakeActor;
  globalThis.ChatMessage = { created: [], create: async (d) => { globalThis.ChatMessage.created.push(d); return d; } };
  globalThis.CONST = { DOCUMENT_OWNERSHIP_LEVELS: { ...LEVELS } };
  globalThis.JournalEntry = FakeJournalEntry;
  globalThis.Folder = FakeFolder;
  // Journal.show: records what Foundry was asked to show, to whom.
  const shows = [];
  globalThis.CONFIG = { JournalEntry: { collection: { shows, show: async (doc, options = {}) => { shows.push({ doc, options }); return doc; } } } };
  // Enough of the DOM for reading the text of a page's HTML.
  globalThis.document = { createElement: () => { const el = { html: '' }; Object.defineProperty(el, 'innerHTML', { get: () => el.html, set: (v) => { el.html = String(v); } }); Object.defineProperty(el, 'textContent', { get: () => el.html.replace(/<[^>]*>/g, ' ').replace(/[ \t]+/g, ' ').trim() }); return el; } };
  return { settings, game: g };
}

export function addJournal(data) {
  const j = new FakeJournalEntry(data);
  globalThis.game.journal.push(j);
  return j;
}

export function addActor(data) {
  const a = new FakeActor(data);
  globalThis.game.actors.push(a);
  return a;
}
