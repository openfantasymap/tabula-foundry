# Vendored code and data

Made by `tools/vendor.mjs` on 2026-12-16. Do not edit these files: change them at their source and run
the script again.

| Folder | Source | At | Licence |
|---|---|---|---|
| `tabula/` | [openfantasymap/table-protocol](https://github.com/openfantasymap/table-protocol) `reference/` (without `node.js` and `mock/`) | `b686a8d` plus uncommitted changes | GPL-3.0-or-later (its GlassBox port: see its header) |
| `models/` | the same repository, `models/{dnd-5.2,blades,sta,scum-and-villainy,mothership}/model.json` | `b686a8d` | CC-BY-4.0 (structure; each model says what it ships) |
| `slots/` | [openfantasymap/charsheet](https://github.com/openfantasymap/charsheet) `src/assets/templates/<ruleset>/rules.json`: `slots`, `aliases`, `derive`, `tabula`, `rules.roll.default` | `bureau` `eed44a0` | GPL-3.0-or-later (field names and structure, no rules text) |
| `aotm/` | the same repository: `src/app/live/slots.ts`, `src/app/derive.ts`, `src/app/roll-eval.ts`, `src/app/field-path.ts`, `src/app/live/holder.ts`, transpiled to JavaScript | `bureau` `eed44a0` | GPL-3.0-or-later |

Rulesets and the Foundry systems their slot tables name: `dnd5e` → `dnd5e`, `bitd` → `blades-in-the-dark`, `sta1e` → `sta`, `pf1e` → `pf1`, `pf2e` → `pf2e`, `coc7` → `CoC7`, `snv` → `scum-and-villainy`, `mothership1e` → `mosh`.
