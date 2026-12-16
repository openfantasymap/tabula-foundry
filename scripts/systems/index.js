// What differs between Foundry systems beyond their slot tables (vendor/slots): where they keep
// conditions, and how their own chat rolls say which skill or save they were.
//
//   conditions  'statuses': conditions are Foundry status effects (actor.statuses, toggled with
//               actor.toggleStatusEffect), whatever path the slot table names for other origins;
//               'paths' (the default): the slot table's Foundry paths (Blades' trauma checkboxes).
//   rollSlot    (message, book) → the rollable a system's own chat roll was, or null.
import { slotByLabel, slotByPath } from '../core/rolls.js';

const byLabel = (message, book) => slotByLabel(book, `${message.flavor || ''} ${message.content || ''}`);

const dnd5e = {
  conditions: 'statuses',
  rollSlot(message, book) {
    const r = message.flags?.dnd5e?.roll || {};
    if (r.type === 'skill' && r.skillId) return slotByPath(book, `system.skills.${r.skillId}.total`);
    if (r.type === 'save' && r.abilityId) return slotByPath(book, `system.abilities.${r.abilityId}.save`);
    if ((r.type === 'ability' || r.type === 'check') && r.abilityId) return slotByPath(book, `system.abilities.${r.abilityId}.value`);
    return byLabel(message, book);
  },
};

const pf2e = {
  conditions: 'paths',
  rollSlot(message, book) {
    const c = message.flags?.pf2e?.context || {};
    const id = c.domains?.find((d) => /-check$|^perception$|-saving-throw$/.test(d));
    return (id && byLabel({ flavor: id.replace(/-check$|-saving-throw$/, '') }, book)) || byLabel(message, book);
  },
};

const fallback = { conditions: 'paths', rollSlot: byLabel };

export const ADAPTERS = { dnd5e, pf2e };

/** The adapter of a Foundry system. */
export const adapterFor = (systemId) => ADAPTERS[systemId] || fallback;
