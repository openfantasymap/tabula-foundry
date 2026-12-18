// Bastion scripts (`.bst`): OpenBastion's events, choices, attacks, outcomes and rumours, in the
// family of Lilienstern's .lil and OpenCurator's .cur: blocks from a keyword to `end`, one
// statement a line. GlassBox's own blocks (unitRule, mapRule, agentRule) may sit in the same
// files; js/glassbox/glassbox.js compiles those and hands these back. RULES-FORMAT.md documents
// the language; js/engine.js runs it.
import { GlassBoxError, isCmp, parseNumber } from './glassbox/glassbox.js';
import { parseAmount } from './dice.js';

export class ScriptError extends GlassBoxError {}

export const BLOCKS = ['event', 'decision', 'attack', 'outcome', 'rumour'];
export const CMPS = ['atLeast', 'atMost', 'greater', 'less', 'is'];
export const SEASONS = ['spring', 'summer', 'autumn', 'winter'];
/** Counts a condition (or a weight) can read. */
export const COUNTS = {
  day: 'the day, from 0',
  turn: 'the turn, from 0',
  facilities: 'facilities standing (built, not damaged)',
  damaged: 'facilities damaged',
  staff: 'hirelings',
  defenders: 'defenders',
  defense: 'the defence the bastion would fight with now',
  characters: 'characters in the party',
};
const WHERE = ['gate', 'max', 'mean'];

/** Compiles the blocks (already split from GlassBox's) of one file. `known` checks names. */
export function compileScript(file, blocks, known) {
  const out = { events: [], decisions: [], attacks: [], outcomes: [], rumours: [] };
  for (const b of blocks) {
    const err = (l, m) => new ScriptError(file, l ? l.no : b.no, m);
    const block = { kind: b.kind, id: b.name, file, no: b.no, label: { en: b.name.replace(/[-_]/g, ' ') }, text: {}, conds: [], effects: [], weights: [] };
    if (b.kind === 'event') Object.assign(block, { table: null, once: false, cooldown: 0 });
    if (b.kind === 'decision') Object.assign(block, { for: null, default: false });
    if (b.kind === 'attack') Object.assign(block, { from: 'wilds', foes: [] });
    if (b.kind === 'outcome') Object.assign(block, { ratio: [] });
    const only = (l, ...kinds) => { if (!kinds.includes(b.kind)) throw err(l, `${b.kind} ${b.name}: \`${l.words[0]}\` belongs in ${kinds.map((k) => `a${k === 'event' || k === 'outcome' || k === 'attack' ? 'n' : ''} ${k}`).join(' or ')}`); };
    for (const l of b.lines) {
      const w = l.words;
      const num = (i) => {
        const v = parseNumber(w[i]);
        if (v === null || !Number.isFinite(v)) throw err(l, `expected a number after ${JSON.stringify(w.slice(0, i).join(' '))}`);
        return v;
      };
      const words = () => w.slice(1).join(' ');
      const m = /^(label|text)(?:\.([a-z]{2}))?$/.exec(w[0]);
      if (m) {
        if (w.length < 2) throw err(l, `${w[0]} needs some words`);
        block[m[1]][m[2] || 'en'] = words();
        continue;
      }
      switch (w[0]) {
        case 'table':
          only(l, 'event');
          if (!w[1]) throw err(l, 'table needs a table id');
          if (known && !known.tables.has(w[1])) throw err(l, `there is no table ${JSON.stringify(w[1])} (the package's tables are ${[...known.tables].join(', ')})`);
          block.table = w[1];
          break;
        case 'once': only(l, 'event'); block.once = true; break;
        case 'cooldown': only(l, 'event'); block.cooldown = Math.max(0, Math.round(num(1))); break;
        case 'for': only(l, 'decision'); if (!w[1]) throw err(l, 'for needs the kind of question'); block.for = w[1]; break;
        case 'default': only(l, 'decision'); block.default = true; break;
        case 'from':
          only(l, 'attack');
          if (!['wilds', 'deep', 'sea', 'road'].includes(w[1])) throw err(l, 'from: expected wilds, deep, sea or road');
          block.from = w[1];
          break;
        case 'foe': {
          only(l, 'attack');
          if (!w[1] || !w[2]) throw err(l, 'expected `foe <creature> <count>` (a number or dice, like 2d4+1)');
          const count = parseAmount(w[2]);
          if (!count) throw err(l, `foe ${w[1]}: ${JSON.stringify(w[2])} is not a number or dice`);
          const id = w[1].startsWith('srd.') || w[1].includes('.') ? w[1] : `srd.${w[1]}`;
          if (known && !known.creatures.has(id)) throw err(l, `there is no creature ${JSON.stringify(w[1])} (creatures come from the setting package, e.g. srd52-lite)`);
          block.foes.push({ creature: id, count });
          break;
        }
        case 'ratio':
          only(l, 'outcome');
          if (!isCmp(w[1])) throw err(l, `ratio: expected ${CMPS.join(', ')}`);
          block.ratio.push({ cmp: w[1], value: num(2) });
          break;
        case 'if': block.conds.push(cond(w.slice(1), l, err, known)); break;
        case 'chance': block.conds.push({ t: 'chance', p: Math.min(1, Math.max(0, num(1))), src: w.join(' ') }); break;
        case 'do': only(l, 'event', 'decision', 'outcome'); block.effects.push(effect(w.slice(1), l, err, known, b.kind)); break;
        case 'weight': {
          only(l, 'event', 'decision', 'rumour');
          if (w.length === 2) block.weights.push({ k: num(1) });
          else if (w[1] === 'map' && w.length === 4) { known?.declareMap?.(w[2]); block.weights.push({ map: w[2], k: num(3) }); } else if (w[1] === 'global' && w.length === 4) { block.weights.push({ global: w[2], k: num(3) }); } else if (COUNTS[w[1]] && w.length === 3) block.weights.push({ count: w[1], k: num(2) });
          else throw err(l, `unknown weight ${JSON.stringify(words())}: expected \`weight n\`, \`weight map M k\`, \`weight global R k\` or \`weight <count> k\``);
          break;
        }
        default: throw err(l, `${b.kind} ${b.name}: unknown statement ${JSON.stringify(w[0])}`);
      }
    }
    if (b.kind === 'event' && !block.table) throw new ScriptError(file, b.no, `event ${b.name} needs \`table <id>\``);
    if (b.kind === 'decision' && !block.for) throw new ScriptError(file, b.no, `decision ${b.name} needs \`for <kind>\` (the question it answers)`);
    if (b.kind === 'attack' && !block.foes.length) throw new ScriptError(file, b.no, `attack ${b.name} needs at least one \`foe <creature> <count>\``);
    if (b.kind === 'outcome' && !block.ratio.length) throw new ScriptError(file, b.no, `outcome ${b.name} needs \`ratio <cmp> n\` (defence divided by attack)`);
    if (b.kind === 'rumour' && !block.text.en) throw new ScriptError(file, b.no, `rumour ${b.name} needs \`text ...\``);
    out[{ event: 'events', decision: 'decisions', attack: 'attacks', outcome: 'outcomes', rumour: 'rumours' }[b.kind]].push(block);
  }
  return out;
}

function cmpNum(w, i, l, err) {
  if (!isCmp(w[i])) throw err(l, `${w.slice(0, i).join(' ')}: expected ${CMPS.join(', ')}, found ${JSON.stringify(w[i] ?? '')}`);
  const v = parseNumber(w[i + 1]);
  if (v === null || !Number.isFinite(v)) throw err(l, `expected a number after ${JSON.stringify(w.slice(0, i + 1).join(' '))}`);
  return { cmp: w[i], value: v };
}

/** `at gate|max|mean` and `radius r` after a map statement. */
function mapPlace(w, from, l, err) {
  const out = { at: 'gate', radius: 0 };
  for (let i = from; i < w.length; i++) {
    if (w[i] === 'at') {
      if (!WHERE.includes(w[i + 1])) throw err(l, `at: expected ${WHERE.join(', ')}`);
      out.at = w[++i];
    } else if (w[i] === 'radius') {
      const r = parseNumber(w[i + 1]);
      if (r === null) throw err(l, 'radius needs a number');
      out.radius = Math.max(0, Math.trunc(r));
      i++;
    } else throw err(l, `unexpected ${JSON.stringify(w[i])}`);
  }
  return out;
}

const facilityId = (id, l, err, known) => {
  if (!id) throw err(l, 'which facility?');
  if (known && !known.facilities.has(id)) throw err(l, `there is no facility ${JSON.stringify(id)}`);
  return id;
};

/** One condition (the words after `if`). */
function cond(w, l, err, known) {
  const src = `if ${w.join(' ')}`;
  const q = w[0];
  if (q === 'chance') {
    const p = parseNumber(w[1]);
    if (p === null) throw err(l, 'chance needs a probability');
    return { t: 'chance', p: Math.min(1, Math.max(0, p)), src };
  }
  if (q === 'global') {
    if (!w[1]) throw err(l, 'global needs a resource');
    return { t: 'global', res: w[1], ...cmpNum(w, 2, l, err), src };
  }
  if (q === 'map') {
    if (!w[1]) throw err(l, 'map needs a map');
    known?.declareMap?.(w[1]);
    return { t: 'map', map: w[1], ...cmpNum(w, 2, l, err), ...mapPlace(w, 4, l, err), src };
  }
  if (q === 'facility' || q === 'nofacility') {
    const id = facilityId(w[1], l, err, known);
    if (q === 'nofacility') return { t: 'facility', id, cmp: 'less', value: 1, src };
    if (w.length > 2) return { t: 'facility', id, ...cmpNum(w, 2, l, err), src };
    return { t: 'facility', id, cmp: 'atLeast', value: 1, src };
  }
  if (COUNTS[q]) return { t: 'count', q, ...cmpNum(w, 1, l, err), src };
  if (q === 'season') {
    if (w[1] !== 'is' || !SEASONS.includes(w[2])) throw err(l, `expected \`season is ${SEASONS.join('|')}\``);
    return { t: 'season', season: w[2], src };
  }
  if (q === 'on' || q === 'off') {
    if (!w[1]) throw err(l, `${q} needs a switch`);
    if (known && !known.toggles.has(w[1])) throw err(l, `there is no switch ${JSON.stringify(w[1])}`);
    return { t: 'toggle', id: w[1], on: q === 'on', src };
  }
  if (q === 'preset') {
    if (w[1] !== 'is' || !w[2]) throw err(l, 'expected `preset is <id>`');
    return { t: 'preset', id: w[2], src };
  }
  if (q === 'fired' || q === 'notFired') {
    if (!w[1]) throw err(l, `${q} needs an event`);
    return { t: q, event: w[1], src, no: l.no };
  }
  throw err(l, `unknown condition ${JSON.stringify(w.join(' '))}`);
}

const amount = (w, i, l, err) => {
  const a = parseAmount(w[i] ?? '');
  if (!a) throw err(l, `expected a number or dice after ${JSON.stringify(w.slice(0, i).join(' '))}`);
  return a;
};

/** One effect (the words after `do`). */
function effect(w, l, err, known, kind) {
  const src = `do ${w.join(' ')}`;
  const v = w[0];
  const n = (i) => {
    const x = parseNumber(w[i]);
    if (x === null || !Number.isFinite(x)) throw err(l, `expected a number after ${JSON.stringify(`do ${w.slice(0, i).join(' ')}`)}`);
    return x;
  };
  if (v === 'global') {
    if (!w[1] || !['add', 'set', 'mul'].includes(w[2])) throw err(l, 'expected `do global <resource> add|set|mul <amount>`');
    return { t: 'global', res: w[1], op: w[2], amount: amount(w, 3, l, err), src };
  }
  if (v === 'map') {
    if (!w[1] || !['add', 'set', 'mul'].includes(w[2])) throw err(l, 'expected `do map <map> add|set|mul n [at gate|max] [radius r]`');
    known?.declareMap?.(w[1]);
    return { t: 'map', map: w[1], op: w[2], value: n(3), ...mapPlace(w, 4, l, err), src };
  }
  if (v === 'ask') {
    if (!w[1]) throw err(l, 'expected `do ask <kind>` (decisions `for <kind>` answer it)');
    return { t: 'ask', kind: w[1], src, no: l.no };
  }
  if (v === 'attack') {
    if (!w[1]) throw err(l, 'expected `do attack <attack id>`');
    return { t: 'attack', id: w[1], src, no: l.no };
  }
  if (v === 'damage') {
    const target = w[1] || 'any';
    if (!['any', 'above', 'below', 'target'].includes(target) && known && !known.facilities.has(target)) throw err(l, 'expected `do damage any|above|below|target|<facility> [n]`');
    return { t: 'damage', target, n: w[2] === undefined ? 1 : Math.max(1, Math.round(n(2))), src };
  }
  if (v === 'repair') return { t: 'repair', n: w[1] === undefined ? 1 : Math.max(1, Math.round(n(1))), src };
  if (v === 'staff') {
    if (w[1] === 'leave') return { t: 'staffLeave', amount: amount(w, 2, l, err), src };
    if (w[1] === 'join') {
      if (!['skilled', 'untrained'].includes(w[2])) throw err(l, 'expected `do staff join skilled|untrained <n>`');
      return { t: 'staffJoin', role: w[2], amount: amount(w, 3, l, err), src };
    }
    throw err(l, 'expected `do staff leave <n>` or `do staff join skilled|untrained <n>`');
  }
  if (v === 'defenders') {
    if (w[1] === 'lose') return { t: 'defendersLose', half: w[2] === 'half', amount: w[2] === 'half' ? null : amount(w, 2, l, err), src };
    if (w[1] === 'join') {
      if (!w[2]) throw err(l, 'expected `do defenders join <defender> <n>`');
      if (known && !known.defenders.has(w[2])) throw err(l, `there is no defender ${JSON.stringify(w[2])}`);
      return { t: 'defendersJoin', id: w[2], amount: amount(w, 3, l, err), src };
    }
    throw err(l, 'expected `do defenders lose <n|half>` or `do defenders join <defender> <n>`');
  }
  if (v === 'modifier') {
    if (!w[1]) throw err(l, 'expected `do modifier <id> <turns> <factor> [facility]`');
    return { t: 'modifier', id: w[1], turns: Math.max(1, Math.round(n(2))), factor: n(3), facility: w[4] ? facilityId(w[4], l, err, known) : null, src };
  }
  if (v === 'plunder') {
    if (kind !== 'outcome') throw err(l, 'only an outcome can `do plunder`');
    return { t: 'plunder', share: Math.min(1, Math.max(0, n(1))), src };
  }
  if (v === 'captives') return { t: 'captives', amount: amount(w, 1, l, err), src };
  if (v === 'foretell') return { t: 'foretell', src };
  if (v === 'rumour') return { t: 'rumour', src };
  if (v === 'note') return { t: 'note', text: w.slice(1).join(' '), src };
  if (v === 'log') return { t: 'log', metric: w[1], n: w[2] === undefined ? 1 : n(2), src };
  throw err(l, `unknown effect ${JSON.stringify(w.join(' '))}`);
}

/** Checks names that point across blocks, once every file is compiled; returns error strings. */
export function checkScript(s) {
  const errors = [];
  const ids = new Map();
  for (const list of Object.values(s)) {
    for (const b of list) {
      const k = `${b.kind}:${b.id}`;
      if (ids.has(k)) errors.push(`${b.file}:${b.no}: ${b.kind} ${b.id} twice (also at ${ids.get(k)})`);
      ids.set(k, `${b.file}:${b.no}`);
    }
  }
  const kinds = new Set(s.decisions.map((d) => d.for));
  for (const k of kinds) if (!s.decisions.some((d) => d.for === k && d.default)) errors.push(`decisions for ${k}: one of them must be the \`default\` (what happens when nobody answers)`);
  const attacks = new Set(s.attacks.map((a) => a.id));
  const events = new Set(s.events.map((e) => e.id));
  for (const b of [...s.events, ...s.decisions, ...s.outcomes]) {
    for (const x of b.effects) {
      if (x.t === 'ask' && !kinds.has(x.kind)) errors.push(`${b.file}:${x.no}: ${x.src}: no decision is \`for ${x.kind}\``);
      if (x.t === 'attack' && !attacks.has(x.id)) errors.push(`${b.file}:${x.no}: ${x.src}: there is no attack ${x.id}`);
    }
    for (const c of b.conds) if ((c.t === 'fired' || c.t === 'notFired') && !events.has(c.event)) errors.push(`${b.file}:${c.no}: there is no event ${JSON.stringify(c.event)}`);
  }
  if (s.attacks.length && !s.outcomes.length) errors.push('attacks need at least one `outcome` block (how a fight ends)');
  return errors;
}
