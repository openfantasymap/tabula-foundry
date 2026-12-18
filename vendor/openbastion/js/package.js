// Rules packages: reading, checking and compiling them.
//
// A package is a folder: package.toml (its manifest), params.toml (its numbers, used as $name in
// every other file), GlassBox rules (.gbx) and bastion scripts (.bst), and catalogues (.toml).
// A game loads several together: a setting package (srd52-lite: hirelings, creatures, items) and
// a bastion package that requires it (openbastion: the original rules). A group may replace
// either with their own (RULES-FORMAT.md); the game checks an imported package against the JSON
// Schema (rules/schema/package.schema.json), GlassBox's parser and the script compiler, and
// reports every problem with its file and line.
import { parseToml, TomlError } from './glassbox/toml.js';
import { substitute } from './glassbox/params.js';
import { Rules, compile as compileGlassBox, GlassBoxError } from './glassbox/glassbox.js';
import { compileScript, checkScript, BLOCKS, ScriptError } from './script.js';
import { validate } from './schema.js';
import { parseAmount } from './dice.js';
import { compileCrew, CREW_RESOURCES, CREW_COIN } from './crew.js';

export class RulesError extends Error {
  constructor(errors) {
    super(errors.length === 1 ? errors[0] : `${errors.length} problems in the rules:\n${errors.slice(0, 12).join('\n')}${errors.length > 12 ? '\n…' : ''}`);
    this.errors = errors;
  }
}

export const SHIPPED = ['srd52-lite', 'openbastion'];
/** Rules shipped with the game that a bastion may be founded with instead (each replaces the two above). */
export const ALTERNATIVES = ['forged'];

/** Reads a package folder with `read(path)` (a fetch or a file read) into { dir, files }. */
export async function readPackage(read, dir) {
  const files = {};
  files['package.toml'] = await read(`${dir}/package.toml`);
  const { value } = parseToml(files['package.toml'].replace(/\$[A-Za-z0-9_]+/g, '0'), `${dir}/package.toml`);
  const names = [value.params, ...(value.scripts || []), ...(value.standalone || []), ...(value.catalogues || [])].filter(Boolean);
  for (const n of names) files[n] = await read(`${dir}/${n}`);
  return { dir, files };
}

const hashText = (s, h = 0x811c9dc5) => {
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 0x01000193) >>> 0;
  return h;
};
/** A short hash of one package's files: a save names a group's own package by its id and this. */
export function packageHash(p) {
  let h = 0x811c9dc5;
  for (const name of Object.keys(p.files).sort()) h = hashText(`${name}\n${p.files[name]}\n`, h);
  return h.toString(16).padStart(8, '0');
}

/** A package's id, read from its manifest (null if it has none). */
export function packageId(p) {
  try { return parseToml((p.files?.['package.toml'] || '').replace(/\$[A-Za-z0-9_]+/g, '0'), 'package.toml').value.id || null; } catch { return null; }
}

/** A short hash of a package set's files, so saves and rooms know which rules they ran. */
export function rulesHash(pkgs) {
  let h = 0x811c9dc5;
  for (const p of [...pkgs].sort((a, b) => a.id.localeCompare(b.id))) {
    for (const name of Object.keys(p.files).sort()) h = hashText(`${p.id}/${name}\n${p.files[name]}\n`, h);
  }
  return h.toString(16).padStart(8, '0');
}

function paramsOf(files, file, errors) {
  if (!file) return {};
  const text = files[file];
  if (text === undefined) { errors.push(`${file}: missing (package.toml names it)`); return {}; }
  try {
    const { value } = parseToml(text, file);
    const out = {};
    for (const [k, v] of Object.entries(value)) {
      if (typeof v === 'object') errors.push(`${file}: ${k}: a parameter is a number, a string or true/false`);
      else out[k] = typeof v === 'string' ? v : String(v);
    }
    return out;
  } catch (e) {
    errors.push(e.message);
    return {};
  }
}

const schemaErrors = (schema, def, value, file, lines) => validate({ ...schema, $ref: `#/$defs/${def}` }, value, schema).map((e) => {
  // The line a key was set on, when the TOML reader knows it.
  const key = e.path.replace(/\[(\d+)\]/g, '.$1');
  let line = 0;
  for (let k = key; k && !line; k = k.includes('.') ? k.slice(0, k.lastIndexOf('.')) : '') line = lines?.get(k) || 0;
  return `${file}${line ? `:${line}` : ''}: ${e.path === '(top)' ? '' : `${e.path}: `}${e.message}`;
});

/**
 * Loads packages ([{ dir?, files, origin }]) as one rule set: parses and checks every manifest,
 * catalogue and parameter file, and resolves what each requires. Throws a RulesError listing
 * every problem. The result is compiled for a game's settings by `compileRules`.
 */
export function loadPackages(list, schema) {
  const errors = [];
  const pkgs = [];
  for (const p of list) {
    const files = p.files || {};
    const where = (f) => `${p.dir || p.id || 'package'}/${f}`;
    if (files['package.toml'] === undefined) { errors.push(`${p.dir || 'a package'}: no package.toml`); continue; }
    let pre;
    try {
      pre = parseToml(files['package.toml'].replace(/\$[A-Za-z0-9_]+/g, '0'), where('package.toml')).value;
    } catch (e) { errors.push(e.message); continue; }
    const params = paramsOf(files, pre.params, errors);
    pkgs.push({ id: pre.id, dir: p.dir || pre.id, origin: p.origin || 'imported', files, params, pre, where, hash: packageHash({ files }), room: !!p.room });
  }
  if (errors.length) throw new RulesError(errors);
  // Later packages of the same id replace earlier ones (an imported package replaces a shipped one).
  const byId = new Map();
  for (const p of pkgs) byId.set(p.id, p);
  // A package may stand in for others (`replaces`): a group's own bastion rules replace the
  // original ones, and the setting package stays.
  for (const p of [...byId.values()]) for (const r of p.pre.replaces || []) if (r !== p.id) byId.delete(r);
  const chosen = [...byId.values()];
  // Parameters: one name space for the whole set.
  const defaults = {};
  const owner = {};
  for (const p of chosen) {
    for (const [k, v] of Object.entries(p.params)) {
      if (k in defaults) errors.push(`${p.where(p.pre.params)}: parameter ${k} is also declared by ${owner[k]}`);
      defaults[k] = v;
      owner[k] = p.id;
    }
  }
  // Requirements, setting packages first.
  const order = [];
  const visiting = new Set();
  const visit = (p, from) => {
    if (order.includes(p)) return;
    if (visiting.has(p.id)) { errors.push(`${p.id}: requires itself (through ${from})`); return; }
    visiting.add(p.id);
    for (const r of p.pre.requires || []) {
      const q = byId.get(r);
      if (!q) errors.push(`${p.where('package.toml')}: requires the package ${r}, which is not loaded`);
      else visit(q, p.id);
    }
    visiting.delete(p.id);
    order.push(p);
  };
  for (const p of chosen) visit(p, p.id);
  // Check every file once with the default parameters.
  for (const p of order) {
    let man;
    try {
      const text = substitute(defaults, p.where('package.toml'), p.files['package.toml']);
      const parsed = parseToml(text, p.where('package.toml'));
      man = parsed.value;
      if (schema) errors.push(...schemaErrors(schema, 'manifest', man, p.where('package.toml'), parsed.lines));
    } catch (e) { errors.push(e.message); continue; }
    p.man = man;
    for (const f of [...(man.scripts || []), ...(man.standalone || []), ...(man.catalogues || [])]) {
      if (p.files[f] === undefined) errors.push(`${p.where(f)}: missing (package.toml names it)`);
    }
    p.cat = {};
    for (const f of man.catalogues || []) {
      if (p.files[f] === undefined) continue;
      try {
        const parsed = parseToml(substitute(defaults, p.where(f), p.files[f]), p.where(f));
        if (schema) errors.push(...schemaErrors(schema, 'catalogue', parsed.value, p.where(f), parsed.lines));
        for (const [k, v] of Object.entries(parsed.value)) (p.cat[k] ||= []).push(...(Array.isArray(v) ? v : []));
      } catch (e) { errors.push(e.message); }
    }
  }
  if (errors.length) throw new RulesError(errors);
  const set = { packages: order, defaults, hash: rulesHash(order.map((p) => ({ id: p.id, files: p.files }))) };
  // Compile once with the defaults, so an imported package's .gbx and .bst errors show at once.
  compileRules(set, {}, { schema });
  return set;
}

const lower = (ns) => ns.toLowerCase();

/** The effective parameters for a game's settings: defaults, then the preset, then switches, then overrides. */
export function effectiveParams(set, settings = {}) {
  const out = { ...set.defaults };
  const bastion = set.packages.find((p) => p.man.kind === 'bastion') || set.packages[set.packages.length - 1];
  const preset = (bastion.man.preset || []).find((x) => x.id === settings.preset);
  const toggles = togglesOf(set, settings);
  const put = (k, v, why) => {
    if (!(k in set.defaults)) throw new RulesError([`${why}: there is no parameter ${k}`]);
    out[k] = typeof v === 'string' ? v : String(v);
  };
  if (preset) for (const [k, v] of Object.entries(preset.params || {})) put(k, v, `preset ${preset.id}`);
  for (const p of set.packages) {
    for (const t of p.man.toggle || []) {
      const side = toggles[t.id] ? t.on : t.off;
      for (const [k, v] of Object.entries(side || {})) put(k, v, `switch ${t.id}`);
    }
  }
  for (const [k, v] of Object.entries(settings.params || {})) put(k, v, 'settings');
  return out;
}

/** Every switch's state: its default, then the preset's, then the game's own choice. */
export function togglesOf(set, settings = {}) {
  const out = {};
  for (const p of set.packages) for (const t of p.man.toggle || []) out[t.id] = t.default;
  const bastion = set.packages.find((p) => p.man.kind === 'bastion');
  const preset = (bastion?.man.preset || []).find((x) => x.id === settings.preset);
  Object.assign(out, preset?.toggles || {});
  for (const [k, v] of Object.entries(settings.toggles || {})) if (k in out) out[k] = !!v;
  return out;
}

/**
 * Compiles a loaded set for a game's settings ({ preset, toggles, params }): the GlassBox rules,
 * the scripts, the catalogue and the engine's numbers. `standalone: false` leaves out the built-in
 * surroundings (a world host brings its own). Throws a RulesError.
 */
export function compileRules(set, settings = {}, { standalone = true } = {}) {
  const errors = [];
  const params = effectiveParams(set, settings);
  const toggles = togglesOf(set, settings);
  const gb = new Rules();
  const cat = { resources: {}, maps: {}, units: {}, lands: [], facilities: {}, defenders: {}, creatures: {}, items: {}, tables: [], presets: [], toggles: [] };
  // The bastion system a package may declare (sizes, categories, level table, order kinds, event
  // tables, an attack rule): null when no package does, and then nothing of it runs.
  let sys = null;
  const sysFiles = {};
  // A crew and its lair (`[crew]`, js/crew.js): null when no package declares one.
  let crewRaw = null;
  let engine = {};
  const seenIds = {};
  const claim = (kind, id, where) => {
    const k = `${kind}:${id}`;
    if (seenIds[k]) errors.push(`${where}: ${kind} ${id} is also defined in ${seenIds[k]}`);
    seenIds[k] = where;
  };
  const mans = [];
  for (const p of set.packages) {
    let man;
    try { man = parseToml(substitute(params, p.where('package.toml'), p.files['package.toml']), p.where('package.toml')).value; } catch (e) { errors.push(e.message); continue; }
    mans.push([p, man]);
    const ns = man.namespace || p.id;
    for (const r of man.resource || []) {
      claim('resource', r.id, p.id);
      try { gb.declareResource(r.id, r.scope, { reach: r.reach ?? 6, private: !!r.private }); } catch (e) { errors.push(`${p.where('package.toml')}: ${e.message}`); }
      cat.resources[r.id] = { ...r, package: p.id };
    }
    for (const m of man.map || []) {
      claim('map', m.id, p.id);
      gb.maps.push({ id: m.id, decay: m.decay ?? 0, diffuse: m.diffuse ?? 0, min: m.min ?? 0, max: m.max ?? Infinity });
      cat.maps[m.id] = { ...m, package: p.id };
    }
    for (const u of man.unit || []) { gb.declareUnit(u.id, u.name || u.id); cat.units[u.id] = u; }
    if (man.kind === 'bastion') {
      engine = { ...man.engine };
      cat.tables = man.table || [];
      cat.presets = man.preset || [];
    }
    cat.toggles.push(...(man.toggle || []));
    // Catalogues, with the parameters filled in.
    for (const f of man.catalogues || []) {
      let value;
      try { value = parseToml(substitute(params, p.where(f), p.files[f]), p.where(f)).value; } catch (e) { errors.push(e.message); continue; }
      for (const l of value.land || []) {
        claim('land', l.id, p.id);
        const unit = `${ns}.land.${l.id}`;
        gb.declareUnit(unit, l.name || l.id);
        cat.lands.push({ ...l, unit });
      }
      if (value.system) {
        if (sys) errors.push(`${p.where(f)}: [system] is also declared in ${sys.file}`);
        else sys = { ...value.system, file: p.where(f), package: p.id, sizes: [], categories: {}, levels: [], orderKinds: [], tables: [], attack: null };
      }
      if (value.crew) {
        if (crewRaw) errors.push(`${p.where(f)}: [crew] is also declared in ${crewRaw.file}`);
        else {
          crewRaw = { raw: value.crew, file: p.where(f) };
          // The crew's tracks are global stores (and Coin, if no package has it).
          for (const r of [...CREW_RESOURCES, ...(cat.resources.Coin ? [] : [CREW_COIN])]) {
            claim('resource', r.id, p.id);
            gb.declareResource(r.id, 'global', { reach: 0 });
            cat.resources[r.id] = { ...r, scope: 'global', package: p.id };
          }
        }
      }
      if (value.system || value.size || value.category || value.level || value.order_kind || value.event_table || value.attack_rule) {
        sysFiles[p.id] = { file: p.where(f), value };
      }
      for (const fac of value.facility || []) {
        claim('facility', fac.id, p.id);
        const unit = `${ns}.${fac.id}`;
        gb.declareUnit(unit, fac.name);
        const orders = {};
        for (const o of fac.order || []) {
          if (orders[o.id]) errors.push(`${p.where(f)}: facility ${fac.id} has two orders ${o.id}`);
          orders[o.id] = { ...o, unit: `${unit}.${o.id}` };
          gb.declareUnit(orders[o.id].unit, `${fac.name}: ${o.name}`);
        }
        cat.facilities[fac.id] = { ...fac, unit, orders, package: p.id, area: undefined, file: p.where(f) };
      }
      for (const d of value.defender || []) {
        claim('defender', d.id, p.id);
        const unit = `${ns}.defender.${d.id}`;
        gb.declareUnit(unit, d.name || d.id);
        cat.defenders[d.id] = { ...d, unit };
      }
      for (const c of value.creature || []) {
        const id = `${lower(ns)}.${c.id}`;
        claim('creature', id, p.id);
        cat.creatures[id] = { ...c, id, package: p.id };
      }
      for (const it of value.item || []) {
        const id = `${lower(ns)}.${it.id}`;
        claim('item', id, p.id);
        cat.items[id] = { ...it, id, package: p.id };
      }
    }
  }
  // The bastion system's sections, gathered from every catalogue that has them.
  if (!sys && Object.keys(sysFiles).length) {
    const first = Object.values(sysFiles)[0];
    errors.push(`${first.file}: sizes, categories, levels, order kinds, event tables and attack rules belong to a bastion system: add a [system] table`);
  }
  if (sys) compileSystem(sys, sysFiles, cat, errors);
  let crew = null;
  if (crewRaw) {
    if (!sys) errors.push(`${crewRaw.file}: [crew] belongs to a bastion system: add a [system] table`);
    crew = compileCrew(crewRaw.raw, crewRaw.file, cat.facilities, errors);
  }
  if (sys?.attack?.method === 'fitd' && !crew) errors.push(`${sys.file}: attack_rule: method "fitd" needs a [crew]`);
  // Facilities that leave out where, seat or build: a bastion system's take them from it.
  for (const fac of Object.values(cat.facilities)) {
    if (!sys) {
      for (const k of ['where', 'seat', 'build']) if (fac[k] === undefined) errors.push(`${fac.file}: facility ${fac.id}: needs \`${k}\``);
      for (const o of Object.values(fac.orders)) {
        if (!o.staff) errors.push(`${fac.file}: facility ${fac.id}: order ${o.id} needs \`staff\` (skilled or untrained)`);
        if (o.kind && !ORDER_KINDS.includes(o.kind)) errors.push(`${fac.file}: facility ${fac.id}: order ${o.id}: kind must be one of ${ORDER_KINDS.join(', ')} (or declare order kinds in a bastion system), not ${JSON.stringify(o.kind)}`);
      }
    }
    fac.where ??= 'either';
    fac.seat ??= ['any'];
  }
  // Cross-references in the catalogue.
  for (const fac of Object.values(cat.facilities)) {
    for (const r of fac.requires || []) if (!cat.facilities[r]) errors.push(`facility ${fac.id}: requires ${r}, which no package defines`);
    for (const k of Object.keys({ ...fac.build, ...fac.enlarge })) if (k !== 'days' && !cat.resources[k]) errors.push(`facility ${fac.id}: its cost names ${k}, which is not a declared resource`);
    if (fac.needs && !cat.maps[fac.needs]) errors.push(`facility ${fac.id}: needs ${fac.needs}, which is not a declared map`);
  }
  for (const d of Object.values(cat.defenders)) {
    if (!cat.creatures[d.creature]) errors.push(`defender ${d.id}: there is no creature ${d.creature} (from a setting package such as srd52-lite)`);
    for (const r of d.requires || []) if (!cat.facilities[r]) errors.push(`defender ${d.id}: requires ${r}, which no package defines`);
  }
  // Scripts: GlassBox blocks compile into `gb`; bastion blocks into `script`.
  const script = { events: [], decisions: [], attacks: [], outcomes: [], rumours: [] };
  const known = {
    tables: new Set(cat.tables.map((t) => t.id)),
    creatures: new Set(Object.keys(cat.creatures)),
    facilities: new Set(Object.keys(cat.facilities)),
    defenders: new Set(Object.keys(cat.defenders)),
    toggles: new Set(cat.toggles.map((t) => t.id)),
    declareMap: (m) => gb.declareMap(m),
  };
  const warnings = [];
  for (const [p, man] of mans) {
    const files = [...(man.scripts || []), ...(standalone ? man.standalone || [] : [])];
    for (const f of files) {
      const file = p.where(f);
      try {
        const { warnings: w, rest } = compileGlassBox(gb, file, substitute(params, file, p.files[f]), BLOCKS);
        warnings.push(...w);
        const s = compileScript(file, rest, known);
        for (const k of Object.keys(script)) script[k].push(...s[k]);
      } catch (e) {
        if (e instanceof GlassBoxError || e instanceof ScriptError || e instanceof TomlError) errors.push(e.message);
        else errors.push(`${file}: ${e.message}`);
      }
    }
  }
  errors.push(...checkScript(script));
  // Every unit kind the engine places needs at least a declaration; a facility with an order but
  // no rule for it would do nothing, which is worth saying.
  const ruled = new Set(gb.unitRules.flatMap((r) => r.units));
  for (const fac of Object.values(cat.facilities)) {
    for (const o of Object.values(fac.orders)) if (!ruled.has(gb.unit(o.unit))) errors.push(`facility ${fac.id}: order ${o.id} has no GlassBox rule (appliesTo ${o.unit})`);
  }
  if (errors.length) throw new RulesError(errors);
  if (sys?.attack?.method === 'sum' && sys.attack.attackId && !script.attacks.some((a) => a.id === sys.attack.attackId)) {
    // The sum needs an `attack` block (and outcomes) in the package's scripts.
    errors.push(`${sys.file}: attack_rule: method "sum" needs \`attack ${sys.attack.attackId}\` in a script`);
    throw new RulesError(errors);
  }
  for (const t of cat.tables) t.weight = Number(t.weight);
  const attribution = set.packages.map((p) => p.man.attribution).filter(Boolean);
  return {
    gb, script, cat, engine, params, toggles, warnings, attribution, hash: set.hash, sys, crew,
    packages: set.packages.map((p) => ({ id: p.id, version: p.man.version, name: p.man.name, name_it: p.man.name_it, original: !!p.man.original, origin: p.origin, license: p.man.license, kind: p.man.kind, ...(p.origin !== 'shipped' ? { hash: p.hash, private: !!p.man.private, notice: p.man.notice || '', notice_it: p.man.notice_it || '', room: !!p.room } : {}) })),
  };
}

/** The order kinds of a package with no bastion system (OpenBastion's own). */
export const ORDER_KINDS = ['craft', 'gather', 'trade', 'recruit', 'study', 'tend', 'host', 'patrol', 'train'];

/**
 * Checks and compiles a bastion system (RULES-FORMAT.md, "A bastion system from your own book"):
 * sizes in order, categories, the level table, order kinds, every facility's category, level, size
 * and orders with their outcomes, the event tables and the attack rule. Amounts and dice are
 * parsed once here; the engine only rolls them.
 */
function compileSystem(sys, sysFiles, cat, errors) {
  const amountOf = (v, where) => {
    const a = parseAmount(String(v));
    if (!a) errors.push(`${where}: ${JSON.stringify(v)} is not a number or dice`);
    return a || { value: 0 };
  };
  const amounts = (tbl, where) => {
    const out = {};
    for (const [res, v] of Object.entries(tbl || {})) {
      if (!cat.resources[res]) errors.push(`${where}: ${res} is not a declared resource`);
      out[res] = amountOf(v, `${where}.${res}`);
    }
    return out;
  };
  const seen = (kind, list, file) => {
    const ids = new Set();
    for (const x of list) {
      if (ids.has(x.id)) errors.push(`${file}: ${kind} ${x.id} twice`);
      ids.add(x.id);
    }
  };
  for (const { file, value } of Object.values(sysFiles)) {
    seen('size', value.size || [], file);
    seen('category', value.category || [], file);
    seen('order kind', value.order_kind || [], file);
    seen('event table', value.event_table || [], file);
    for (const z of value.size || []) sys.sizes.push({ ...z, space: z.space ?? 0, build: z.build || {}, enlarge: z.enlarge || {} });
    for (const c of value.category || []) sys.categories[c.id] = { counts: false, acquire: 'build', enlarge: true, ...c };
    for (const l of value.level || []) sys.levels.push({ level: l.level, counts: { ...(l.counts || {}) } });
    for (const k of value.order_kind || []) sys.orderKinds.push(k);
    for (const tb of value.event_table || []) {
      const where = `${file}: event table ${tb.id}`;
      const dice = parseAmount(String(tb.dice));
      if (!dice) errors.push(`${where}: dice ${JSON.stringify(tb.dice)} is not dice`);
      const when = tb.when || 'turn';
      if ((when === 'order_all' || when === 'order_any') && !tb.order_kind) errors.push(`${where}: when = "${when}" needs order_kind`);
      const rows = (tb.row || []).map((r, i) => {
        const at = `${where}: row ${i + 1}`;
        if (r.min > r.max) errors.push(`${at}: min ${r.min} is above max ${r.max}`);
        const effects = [];
        for (const [res, a] of Object.entries(amounts(r.give, `${at}: give`))) effects.push({ t: 'global', res, op: 'add', amount: a });
        for (const [res, a] of Object.entries(amounts(r.take, `${at}: take`))) effects.push({ t: 'global', res, op: 'add', amount: { ...a, ...(a.value !== undefined ? { value: -a.value } : { sign: -a.sign }) } });
        if (r.damage) effects.push({ t: 'damage', target: 'any', n: r.damage });
        if (r.defenders_lose !== undefined) effects.push({ t: 'defendersLose', half: false, amount: amountOf(r.defenders_lose, `${at}: defenders_lose`) });
        if (r.attack) effects.push({ t: 'bookAttack', dice: r.attack_dice !== undefined ? amountOf(r.attack_dice, `${at}: attack_dice`) : null });
        if (r.note) effects.push({ t: 'note', text: r.note });
        return { ...r, id: `${tb.id}:${i + 1}`, label: { en: r.label || `${r.min}–${r.max}`, ...(r.label_it ? { it: r.label_it } : {}) }, text: { en: r.text || '', ...(r.text_it ? { it: r.text_it } : {}) }, effects };
      });
      // Rows must not overlap: one roll, one row.
      const sorted = rows.slice().sort((a, b) => a.min - b.min);
      for (let i = 1; i < sorted.length; i++) if (sorted[i].min <= sorted[i - 1].max) errors.push(`${where}: rows ${sorted[i - 1].min}–${sorted[i - 1].max} and ${sorted[i].min}–${sorted[i].max} overlap`);
      sys.tables.push({ ...tb, when, every: tb.every || 1, chance: tb.chance ?? 1, dice: dice || { value: 0 }, diceText: String(tb.dice), rows });
    }
    if (value.attack_rule) {
      if (sys.attack) errors.push(`${file}: attack_rule is also declared elsewhere`);
      const a = value.attack_rule;
      const where = `${file}: attack_rule`;
      sys.attack = {
        ...a,
        count: amountOf(a.dice ?? 0, `${where}.dice`),
        sides: a.sides || 6,
        lose_on: a.lose_on || [],
        undefended_damage: a.undefended_damage ?? 0,
        modifiers: a.modifier || [],
        foes: (a.foe || []).map((x) => ({ creature: x.creature, count: amountOf(x.count, `${where}.foe`) })),
        attackId: a.method === 'sum' ? 'book-raid' : null,
      };
      for (const m of sys.attack.modifiers) if (!cat.facilities[m.facility]) errors.push(`${where}: modifier names facility ${m.facility}, which no package defines`);
      for (const x of sys.attack.foes) if (!cat.creatures[x.creature]) errors.push(`${where}: there is no creature ${x.creature}`);
      for (const face of sys.attack.lose_on) if (face > sys.attack.sides) errors.push(`${where}: lose_on ${face} is more than a d${sys.attack.sides} shows`);
    }
  }
  sys.levels.sort((a, b) => a.level - b.level);
  sys.start_level ??= 1;
  const kinds = new Set(sys.orderKinds.map((k) => k.id));
  for (const l of sys.levels) for (const c of Object.keys(l.counts)) if (!sys.categories[c]) errors.push(`${sys.file}: level ${l.level}: there is no category ${c}`);
  for (const tb of sys.tables) if (tb.order_kind && kinds.size && !kinds.has(tb.order_kind)) errors.push(`${sys.file}: event table ${tb.id}: there is no order kind ${tb.order_kind}`);
  const sizes = new Map(sys.sizes.map((z) => [z.id, z]));
  for (const fac of Object.values(cat.facilities)) {
    const where = `${fac.file}: facility ${fac.id}`;
    if (fac.category !== undefined && !sys.categories[fac.category]) errors.push(`${where}: there is no category ${fac.category}`);
    if (fac.size !== undefined && !sizes.has(fac.size)) errors.push(`${where}: there is no size ${fac.size}`);
    const size = sizes.get(fac.size) || (fac.size === undefined ? sys.sizes[0] : null);
    const grant = sys.categories[fac.category]?.acquire === 'grant';
    // What it costs to build: its own `build`, else its size's; a category that is granted costs nothing.
    if (grant) fac.build = { days: 0 };
    else if (!fac.build) fac.build = { ...(size?.build || {}) };
    if (!fac.size && size) fac.size = size.id;
    for (const o of Object.values(fac.orders)) {
      if (o.kind !== undefined && kinds.size && !kinds.has(o.kind)) errors.push(`${where}: order ${o.id}: there is no order kind ${o.kind}`);
      const ids = new Set();
      o.outcomes = (o.outcome || []).map((x) => {
        if (ids.has(x.id)) errors.push(`${where}: order ${o.id}: outcome ${x.id} twice`);
        ids.add(x.id);
        const at = `${where}: order ${o.id}: outcome ${x.id}`;
        const roll = x.roll !== undefined ? parseAmount(String(x.roll)) : null;
        if (x.roll !== undefined && !roll) errors.push(`${at}: roll ${JSON.stringify(x.roll)} is not dice`);
        const defenders = {};
        for (const [k, v] of Object.entries(x.defenders || {})) {
          if (!cat.defenders[k]) errors.push(`${at}: there is no defender ${k}`);
          defenders[k] = amountOf(v, `${at}: defenders.${k}`);
        }
        return { ...x, gives: amounts(x.give, `${at}: give`), costs: x.cost || {}, fails: amounts(x.fail, `${at}: fail`), rollDice: roll, defenders };
      });
      for (const x of o.outcome || []) for (const k of Object.keys(x.cost || {})) if (k !== 'days' && !cat.resources[k]) errors.push(`${where}: order ${o.id}: outcome ${x.id}: its cost names ${k}, which is not a declared resource`);
    }
  }
  for (const z of sys.sizes) for (const k of Object.keys({ ...z.build, ...z.enlarge })) if (k !== 'days' && !cat.resources[k]) errors.push(`${sys.file}: size ${z.id}: its cost names ${k}, which is not a declared resource`);
}

/** Reads the shipped alternatives (ALTERNATIVES) with `read(path)`; one that cannot be read is left out. */
export async function readAlternatives(read, base = 'rules') {
  const out = [];
  for (const id of ALTERNATIVES) {
    try { out.push({ ...(await readPackage(read, `${base}/${id}`)), origin: 'shipped' }); } catch { /* not in this build */ }
  }
  return out;
}

/** Reads the shipped packages with `read(path)` (relative to the game's folder). */
export async function readShipped(read, base = 'rules') {
  const out = [];
  for (const id of SHIPPED) out.push({ ...(await readPackage(read, `${base}/${id}`)), origin: 'shipped' });
  return out;
}
