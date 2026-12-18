# Vendored code and data

Made by `tools/vendor.mjs` on 2026-12-18. Do not edit these files: change them at their source and run
the script again.

| Folder | Source | At | Licence |
|---|---|---|---|
| `tabula/` | [openfantasymap/table-protocol](https://github.com/openfantasymap/table-protocol) `reference/` (without `node.js` and `mock/`) | `4478e52` | GPL-3.0-or-later (its GlassBox port: see its header) |
| `models/` | the same repository, `models/{dnd-5.2,blades,sta,scum-and-villainy,mothership}/model.json` | `4478e52` | CC-BY-4.0 (structure; each model says what it ships) |
| `slots/` | [openfantasymap/charsheet](https://github.com/openfantasymap/charsheet) `src/assets/templates/<ruleset>/rules.json`: `slots`, `aliases`, `derive`, `tabula`, `rules.roll.default` | `bureau` `de44595` | GPL-3.0-or-later (field names and structure, no rules text) |
| `aotm/` | the same repository: `src/app/live/slots.ts`, `src/app/derive.ts`, `src/app/roll-eval.ts`, `src/app/field-path.ts`, `src/app/live/holder.ts`, transpiled to JavaScript | `bureau` `de44595` | GPL-3.0-or-later |
| `openbastion/` | [openfantasymap/openbastion](https://github.com/openfantasymap/openbastion): `js/replay.js`, `js/storeyplan.js`, `js/text.js`, `js/crew.js`, `js/package.js`, `js/engine.js` and the modules they import (42 files with the rules), and the rules `rules/openbastion`, `rules/srd52-lite`, `rules/forged`, `rules/schema/package.schema.json`; unchanged, at their own paths | `16405b1` | GPL-3.0-or-later; the SRD packages CC-BY (`openbastion/LICENSE.md`) |

Rulesets and the Foundry systems their slot tables name: `dnd5e` → `dnd5e`, `bitd` → `blades-in-the-dark`, `sta1e` → `sta`, `pf1e` → `pf1`, `pf2e` → `pf2e`, `coc7` → `CoC7`, `snv` → `scum-and-villainy`, `mothership1e` → `mosh`.
