#!/usr/bin/env node
// Copies what Tabula for Foundry VTT reuses from its two sources into vendor/, with a note of
// where each file came from (vendor/VENDOR.md). Run it again to update them; never edit vendor/
// by hand.
//
//   node tools/vendor.mjs
//
// Sources (environment variables, with the defaults of the author's machine):
//   TABULA_REPO     the Tabula protocol (openfantasymap/table-protocol): reference/ and models/
//   CHARSHEET_REPO  AOTM's character sheet (openfantasymap/charsheet), read at CHARSHEET_REF
//                   with `git show` (the working tree is never touched): the slot tables in
//                   src/assets/templates/<ruleset>/rules.json and four pure TypeScript helpers
//   CHARSHEET_REF   the branch or commit to read (default `bureau`)
//   TYPESCRIPT      a TypeScript package to transpile the helpers with (any 5.x)
//   OPENBASTION_REPO  OpenBastion (openfantasymap/openbastion), read at OPENBASTION_REF (default
//                   HEAD) with `git show`: its engine and rules, to replay a bastion attached to
//                   the table (js/replay.js and what it imports, js/storeyplan.js for the floor
//                   plans, js/text.js for the turns' words) and the rules packages they compile
//
// Runs on Node 16 or later.
import { execFileSync } from 'node:child_process';
import { mkdirSync, readFileSync, writeFileSync, readdirSync, rmSync, copyFileSync, statSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { createRequire } from 'node:module';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const VENDOR = join(ROOT, 'vendor');
const TABULA = process.env.TABULA_REPO || '/srv/ofm/table-protocol';
const CHARSHEET = process.env.CHARSHEET_REPO || '/srv/aotm/chars/charsheet';
const REF = process.env.CHARSHEET_REF || 'bureau';
const TS = process.env.TYPESCRIPT || join(CHARSHEET, 'node_modules/typescript');
const OB = process.env.OPENBASTION_REPO || '/srv/games/openbastion';
const OB_REF = process.env.OPENBASTION_REF || 'HEAD';
/** OpenBastion's modules the Bastion view runs (and everything they import), and its rules. */
const OB_ENTRIES = ['js/replay.js', 'js/storeyplan.js', 'js/text.js', 'js/crew.js', 'js/package.js', 'js/engine.js'];
const OB_RULES = ['rules/openbastion', 'rules/srd52-lite', 'rules/forged', 'rules/schema/package.schema.json'];

/** The rulesets whose slot tables name a Foundry system, and that system's id. */
export const RULESETS = {
  dnd5e: 'dnd5e',
  bitd: 'blades-in-the-dark',
  sta1e: 'sta',
  pf1e: 'pf1',
  pf2e: 'pf2e',
  coc7: 'CoC7',
  snv: 'scum-and-villainy',
  mothership1e: 'mosh',
};
/** The Tabula models the module carries (the slot tables of the rulesets above name them). */
const MODELS = ['dnd-5.2', 'blades', 'sta', 'scum-and-villainy', 'mothership'];
/** AOTM's helpers: source path → vendored name, and how their imports are rewritten. */
const HELPERS = {
  'src/app/live/slots.ts': ['slots.js', [["'./tabula/index.js'", "'../tabula/index.js'"], ["'../derive'", "'./derive.js'"], ["'../roll-eval'", "'./roll-eval.js'"]]],
  'src/app/derive.ts': ['derive.js', [["'./field-path'", "'./field-path.js'"]]],
  'src/app/roll-eval.ts': ['roll-eval.js', []],
  'src/app/field-path.ts': ['field-path.js', []],
  'src/app/live/holder.ts': ['holder.js', [["'./slots'", "'./slots.js'"]]],
};

const git = (repo, ...args) => execFileSync('git', ['-C', repo, ...args], { encoding: 'utf8', maxBuffer: 64 << 20 });
const write = (p, s) => { mkdirSync(dirname(p), { recursive: true }); writeFileSync(p, s); };

function copyTree(from, to, skip = () => false) {
  for (const name of readdirSync(from)) {
    const a = join(from, name);
    if (skip(name, a)) continue;
    if (statSync(a).isDirectory()) copyTree(a, join(to, name), skip);
    else { mkdirSync(to, { recursive: true }); copyFileSync(a, join(to, name)); }
  }
}

const tabulaCommit = git(TABULA, 'rev-parse', 'HEAD').trim();
const tabulaDirty = git(TABULA, 'status', '--porcelain', 'reference', 'models').trim() !== '';
const sheetCommit = git(CHARSHEET, 'rev-parse', REF).trim();
const obCommit = git(OB, 'rev-parse', OB_REF).trim();

rmSync(VENDOR, { recursive: true, force: true });

// 1. Tabula's reference library (plain ES modules, no dependencies), without its Node-only files.
copyTree(join(TABULA, 'reference'), join(VENDOR, 'tabula'), (name) => name === 'node.js' || name === 'mock');

// 2. Tabula's system models (model.json only: the module runs no holding engine).
for (const id of MODELS) copyFileSync(join(TABULA, 'models', id, 'model.json'), (mkdirSync(join(VENDOR, 'models'), { recursive: true }), join(VENDOR, 'models', `${id}.json`)));

// 3. AOTM's slot tables: what of each rules.json a table needs.
const tables = {};
for (const [ruleset, system] of Object.entries(RULESETS)) {
  const rules = JSON.parse(git(CHARSHEET, 'show', `${REF}:src/assets/templates/${ruleset}/rules.json`));
  if (rules.tabula?.foundry !== system) throw new Error(`${ruleset}: its slot table names Foundry system ${rules.tabula?.foundry}, not ${system}`);
  tables[ruleset] = {
    ruleset,
    label: rules.name || ruleset,
    tabula: rules.tabula,
    slots: rules.slots || [],
    ...(rules.aliases ? { aliases: rules.aliases } : {}),
    ...(rules.derive ? { derive: rules.derive } : {}),
    ...(rules.rules?.roll?.default ? { roll: rules.rules.roll.default } : {}),
    ...(rules.slotsChecked ? { checked: rules.slotsChecked } : {}),
  };
  write(join(VENDOR, 'slots', `${ruleset}.json`), `${JSON.stringify(tables[ruleset], null, 1)}\n`);
}
write(join(VENDOR, 'slots', 'index.js'), `// Generated by tools/vendor.mjs: the slot tables by ruleset, and the ruleset of each Foundry system.\nexport const TABLES = ${JSON.stringify(tables)};\nexport const SYSTEMS = ${JSON.stringify(Object.fromEntries(Object.entries(RULESETS).map(([r, s]) => [s, r])))};\n`);
write(join(VENDOR, 'models', 'index.js'), `// Generated by tools/vendor.mjs: Tabula's system models by id.\nexport const MODELS = ${JSON.stringify(Object.fromEntries(MODELS.map((id) => [id, JSON.parse(readFileSync(join(VENDOR, 'models', `${id}.json`), 'utf8'))])))};\n`);

// 4. AOTM's pure helpers, transpiled to JavaScript (types erased, nothing else changed).
const ts = createRequire(pathToFileURL(join(ROOT, 'x.js')))(TS);
for (const [src, [name, rewrites]] of Object.entries(HELPERS)) {
  let code = git(CHARSHEET, 'show', `${REF}:${src}`);
  for (const [a, b] of rewrites) {
    if (!code.includes(a)) throw new Error(`${src}: no import ${a} to rewrite`);
    code = code.split(a).join(b);
  }
  const out = ts.transpileModule(code, { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ES2022, removeComments: false }, fileName: src }).outputText;
  write(join(VENDOR, 'aotm', name), `// Vendored from openfantasymap/charsheet ${src} at ${sheetCommit.slice(0, 7)} (tools/vendor.mjs: types erased). GPL-3.0-or-later.\n${out}`);
}

// 5. OpenBastion's engine and rules (the files unchanged, at their own paths under openbastion/).
const obFiles = new Set();
const follow = (path) => {
  if (obFiles.has(path)) return;
  obFiles.add(path);
  const code = git(OB, 'show', `${OB_REF}:${path}`);
  for (const m of code.matchAll(/^\s*(?:import|export)\s[^;]*?from\s+'(\.{1,2}\/[^']+)'/gms)) follow(join(dirname(path), m[1]).replace(/\\/g, '/'));
};
for (const e of OB_ENTRIES) follow(e);
for (const r of OB_RULES) for (const f of git(OB, 'ls-tree', '-r', '--name-only', OB_REF, r).split('\n').filter(Boolean)) obFiles.add(f);
for (const f of [...obFiles].sort()) {
  if (f.startsWith('vendor/') || f.includes('three')) throw new Error(`openbastion: ${f} is not a pure module`);
  write(join(VENDOR, 'openbastion', f), git(OB, 'show', `${OB_REF}:${f}`));
}
write(join(VENDOR, 'openbastion', 'LICENSE.md'), `OpenBastion (https://github.com/openfantasymap/openbastion) at ${obCommit.slice(0, 7)}: the code and rules/openbastion are
GPL-3.0-or-later; rules/srd52-lite is SRD 5.2.1 material under CC-BY-4.0 and rules/forged is based on Blades in the Dark
under CC-BY-3.0, each with its attribution in its package.toml (see OpenBastion's README, "Licence").
`);

// 6. Where everything came from.
const today = new Date().toISOString().slice(0, 10);
write(join(VENDOR, 'VENDOR.md'), `# Vendored code and data

Made by \`tools/vendor.mjs\` on ${today}. Do not edit these files: change them at their source and run
the script again.

| Folder | Source | At | Licence |
|---|---|---|---|
| \`tabula/\` | [openfantasymap/table-protocol](https://github.com/openfantasymap/table-protocol) \`reference/\` (without \`node.js\` and \`mock/\`) | \`${tabulaCommit.slice(0, 7)}\`${tabulaDirty ? ' plus uncommitted changes' : ''} | GPL-3.0-or-later (its GlassBox port: see its header) |
| \`models/\` | the same repository, \`models/{${MODELS.join(',')}}/model.json\` | \`${tabulaCommit.slice(0, 7)}\` | CC-BY-4.0 (structure; each model says what it ships) |
| \`slots/\` | [openfantasymap/charsheet](https://github.com/openfantasymap/charsheet) \`src/assets/templates/<ruleset>/rules.json\`: \`slots\`, \`aliases\`, \`derive\`, \`tabula\`, \`rules.roll.default\` | \`${REF}\` \`${sheetCommit.slice(0, 7)}\` | GPL-3.0-or-later (field names and structure, no rules text) |
| \`aotm/\` | the same repository: ${Object.keys(HELPERS).map((p) => `\`${p}\``).join(', ')}, transpiled to JavaScript | \`${REF}\` \`${sheetCommit.slice(0, 7)}\` | GPL-3.0-or-later |
| \`openbastion/\` | [openfantasymap/openbastion](https://github.com/openfantasymap/openbastion): ${OB_ENTRIES.map((p) => `\`${p}\``).join(', ')} and the modules they import (${obFiles.size} files with the rules), and the rules ${OB_RULES.map((p) => `\`${p}\``).join(', ')}; unchanged, at their own paths | \`${obCommit.slice(0, 7)}\` | GPL-3.0-or-later; the SRD packages CC-BY (\`openbastion/LICENSE.md\`) |

Rulesets and the Foundry systems their slot tables name: ${Object.entries(RULESETS).map(([r, s]) => `\`${r}\` → \`${s}\``).join(', ')}.
`);
console.log(`vendored: tabula ${tabulaCommit.slice(0, 7)}${tabulaDirty ? '+' : ''}, charsheet ${REF} ${sheetCommit.slice(0, 7)}, openbastion ${obCommit.slice(0, 7)} (${obFiles.size} files)`);
