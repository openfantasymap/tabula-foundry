// Vendored from openfantasymap/charsheet src/app/derive.ts at aa8a288 (tools/vendor.mjs: types erased). GPL-3.0-or-later.
/**
 * Derived values: the numbers a system computes from what a character stores. A sheet binds the
 * "prepared" paths (`system.skills.acrobatics.value`, `system.attributes.ac.value`); a Roll20
 * sheet stores them (its sheet workers compute them), an AOTM blank sheet has them typed in, but a
 * Foundry export keeps only its source data (ranks, boosts, class items) and Foundry computes the
 * rest when it loads the actor. This module computes them the same way, for the paths a sheet
 * reads and finds empty. A stored value always wins over a derived one.
 *
 * rules.json names its deriver: `"derive": "pf2e"`. Pure logic: no Angular.
 *
 * Mechanics only: Pathfinder 1e (OGL 1.0a, the PRD), Pathfinder 2e (ORC: the remaster's
 * attribute boosts and proficiency), and facts of Call of Cthulhu 7e (half and fifth values,
 * hit points, magic points, damage bonus and build, movement).
 */
import { getPath, setPath } from './field-path.js';
const num = (v, d = 0) => {
    const n = typeof v === 'string' ? parseFloat(v) : Number(v);
    return Number.isFinite(n) ? n : d;
};
const has = (v) => v !== undefined && v !== null && v !== '';
const itemsOf = (sheet, type) => (Array.isArray(sheet?.items) ? sheet.items.filter((i) => i?.type === type) : []);
const slug = (s) => String(s ?? '').toLowerCase().normalize('NFKD').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
export const ABILITIES = ['str', 'dex', 'con', 'int', 'wis', 'cha'];
// ------------------------------------------------------------------------------- Pathfinder 1e
/** PF1 skills: Foundry id → [key ability, Roll20 attribute, label]. */
export const PF1_SKILLS = [
    ['acr', 'dex', 'acrobatics', 'Acrobatics'], ['apr', 'int', 'appraise', 'Appraise'], ['blf', 'cha', 'bluff', 'Bluff'],
    ['clm', 'str', 'climb', 'Climb'], ['crf', 'int', 'craft', 'Craft'], ['dip', 'cha', 'diplomacy', 'Diplomacy'],
    ['dev', 'dex', 'disable_device', 'Disable Device'], ['dis', 'cha', 'disguise', 'Disguise'], ['esc', 'dex', 'escape_artist', 'Escape Artist'],
    ['fly', 'dex', 'fly', 'Fly'], ['han', 'cha', 'handle_animal', 'Handle Animal'], ['hea', 'wis', 'heal', 'Heal'],
    ['int', 'cha', 'intimidate', 'Intimidate'], ['kar', 'int', 'knowledge_arcana', 'Knowledge (arcana)'],
    ['kdu', 'int', 'knowledge_dungeoneering', 'Knowledge (dungeoneering)'], ['ken', 'int', 'knowledge_engineering', 'Knowledge (engineering)'],
    ['kge', 'int', 'knowledge_geography', 'Knowledge (geography)'], ['khi', 'int', 'knowledge_history', 'Knowledge (history)'],
    ['klo', 'int', 'knowledge_local', 'Knowledge (local)'], ['kna', 'int', 'knowledge_nature', 'Knowledge (nature)'],
    ['kno', 'int', 'knowledge_nobility', 'Knowledge (nobility)'], ['kpl', 'int', 'knowledge_planes', 'Knowledge (planes)'],
    ['kre', 'int', 'knowledge_religion', 'Knowledge (religion)'], ['lin', 'int', 'linguistics', 'Linguistics'],
    ['per', 'wis', 'perception', 'Perception'], ['prf', 'cha', 'perform', 'Perform'], ['pro', 'wis', 'profession', 'Profession'],
    ['rid', 'dex', 'ride', 'Ride'], ['sen', 'wis', 'sense_motive', 'Sense Motive'], ['slt', 'dex', 'sleight_of_hand', 'Sleight of Hand'],
    ['spl', 'int', 'spellcraft', 'Spellcraft'], ['ste', 'dex', 'stealth', 'Stealth'], ['sur', 'wis', 'survival', 'Survival'],
    ['swm', 'str', 'swim', 'Swim'], ['umd', 'cha', 'use_magic_device', 'Use Magic Device'],
];
const PF1_SIZE = { fine: 8, dim: 4, tiny: 2, sm: 1, med: 0, lg: -1, huge: -2, grg: -4, col: -8 };
const PF1_SAVES = [['fort', 'con'], ['ref', 'dex'], ['will', 'wis']];
/** Foundry PF1: ability modifiers, level, BAB, saves, hit points, skills, AC, CMB/CMD, conditions. */
export const pf1e = (sheet) => {
    const out = {};
    const sys = sheet?.system || {};
    const mod = {};
    for (const k of ABILITIES) {
        const a = sys.abilities?.[k];
        if (!a || !has(a.value))
            continue;
        const total = num(a.value, 10) - num(a.drain);
        mod[k] = Math.floor((total - 10) / 2) - Math.floor(num(a.damage) / 2) - Math.floor(num(a.userPenalty) / 2);
        out[`system.abilities.${k}.total`] = total;
        out[`system.abilities.${k}.mod`] = mod[k];
    }
    const classes = itemsOf(sheet, 'class').filter((c) => c.system?.subType !== 'mythic');
    const level = classes.reduce((a, c) => a + num(c.system?.level), 0);
    if (classes.length)
        out['system.details.level.value'] = level;
    const bab = classes.reduce((a, c) => {
        const l = num(c.system?.level);
        const prog = c.system?.bab;
        return a + (prog === 'high' ? l : prog === 'med' ? Math.floor((l * 3) / 4) : prog === 'low' ? Math.floor(l / 2) : 0);
    }, 0);
    if (classes.length)
        out['system.attributes.bab.total'] = bab;
    for (const [save, ab] of PF1_SAVES) {
        const base = has(sys.attributes?.savingThrows?.[save]?.base)
            ? num(sys.attributes.savingThrows[save].base)
            : classes.reduce((a, c) => {
                const l = num(c.system?.level);
                const prog = c.system?.savingThrows?.[save]?.value;
                return a + (prog === 'high' ? 2 + Math.floor(l / 2) : prog === 'low' ? Math.floor(l / 3) : 0);
            }, 0);
        if (classes.length || has(sys.attributes?.savingThrows?.[save]?.base))
            out[`system.attributes.savingThrows.${save}.total`] = base + (mod[ab] ?? 0);
    }
    // Hit points: the classes' rolled hit points plus Constitution per hit die; the current value
    // is stored (older exports) or the maximum plus a stored offset (newer ones).
    const hp = sys.attributes?.hp || {};
    let max = has(hp.max) ? num(hp.max) : undefined;
    if (max === undefined && classes.length)
        max = classes.reduce((a, c) => a + num(c.system?.hp), 0) + (mod['con'] ?? 0) * level;
    if (max !== undefined)
        out['system.attributes.hp.max'] = max;
    if (!has(hp.value) && max !== undefined)
        out['system.attributes.hp.value'] = max + num(hp.offset);
    // Skills: ranks, the key ability, +3 for a trained class skill.
    const classSkill = (id) => classes.some((c) => c.system?.classSkills?.[id] === true);
    const skillItems = itemsOf(sheet, 'skill');
    for (const [id, ab] of PF1_SKILLS) {
        const s = sys.skills?.[id];
        const it = skillItems.find((x) => x.system?.identifier === id || x.system?.tag === id);
        // A skill without ranks rolls its ability modifier alone.
        const rank = s ? num(s.rank) : it ? num(it.system?.rank) : 0;
        if (mod[ab] === undefined && !s && !it)
            continue;
        const cs = s?.cs === true || it?.system?.classSkill === true || classSkill(id);
        out[`system.skills.${id}.mod`] = rank + (mod[ab] ?? 0) + (cs && rank > 0 ? 3 : 0);
    }
    // Armour class: armour and shields worn, Dexterity (capped by the armour), size, natural armour.
    const equipped = (Array.isArray(sheet?.items) ? sheet.items : []).filter((i) => i?.type === 'equipment' && i.system?.equipped);
    const kind = (i) => i.system?.subType || i.system?.equipmentType;
    const bonus = (list) => list.reduce((a, i) => a + num(i.system?.armor?.value) + num(i.system?.armor?.enh), 0);
    const armor = equipped.filter((i) => kind(i) === 'armor');
    const shields = equipped.filter((i) => kind(i) === 'shield');
    const caps = [...armor, ...shields].map((i) => i.system?.armor?.dex).filter((d) => has(d)).map(Number);
    const dex = mod['dex'] ?? 0;
    const capped = caps.length ? Math.min(dex, ...caps) : dex;
    const size = PF1_SIZE[sys.traits?.size || 'med'] ?? 0;
    const natural = num(sys.attributes?.naturalAC);
    if (mod['dex'] !== undefined) {
        out['system.attributes.ac.normal.total'] = 10 + bonus(armor) + bonus(shields) + capped + size + natural;
        out['system.attributes.ac.touch.total'] = 10 + capped + size;
        out['system.attributes.ac.flatFooted.total'] = 10 + bonus(armor) + bonus(shields) + Math.min(capped, 0) + size + natural;
        out['system.attributes.init.total'] = dex + num(sys.attributes?.init?.value);
    }
    if (mod['str'] !== undefined && classes.length) {
        out['system.attributes.cmb.total'] = bab + mod['str'] - size;
        out['system.attributes.cmd.total'] = 10 + bab + mod['str'] + dex - size;
    }
    // Conditions: Active Effects with statuses (newer), or the old flags.
    for (const e of Array.isArray(sheet?.effects) ? sheet.effects : []) {
        if (e?.disabled)
            continue;
        for (const st of e?.statuses || [])
            out[`system.conditions.${st}`] = true;
    }
    for (const [k, v] of Object.entries(sys.attributes?.conditions || {}))
        if (v === true)
            out[`system.conditions.${k}`] = true;
    return out;
};
// ------------------------------------------------------------------------------- Pathfinder 2e
/** PF2e skills (the remaster's names) and their attribute. */
export const PF2E_SKILLS = [
    ['acrobatics', 'dex', 'Acrobatics'], ['arcana', 'int', 'Arcana'], ['athletics', 'str', 'Athletics'], ['crafting', 'int', 'Crafting'],
    ['deception', 'cha', 'Deception'], ['diplomacy', 'cha', 'Diplomacy'], ['intimidation', 'cha', 'Intimidation'], ['medicine', 'wis', 'Medicine'],
    ['nature', 'wis', 'Nature'], ['occultism', 'int', 'Occultism'], ['performance', 'cha', 'Performance'], ['religion', 'wis', 'Religion'],
    ['society', 'int', 'Society'], ['stealth', 'dex', 'Stealth'], ['survival', 'wis', 'Survival'], ['thievery', 'dex', 'Thievery'],
];
/** The short ids older pf2e exports used for the same skills. */
const PF2E_SHORT = {
    acr: 'acrobatics', arc: 'arcana', ath: 'athletics', cra: 'crafting', dec: 'deception', dip: 'diplomacy', itm: 'intimidation', med: 'medicine',
    nat: 'nature', occ: 'occultism', prf: 'performance', rel: 'religion', soc: 'society', ste: 'stealth', sur: 'survival', thi: 'thievery',
};
export const PF2E_SAVES = [['fortitude', 'con'], ['reflex', 'dex'], ['will', 'wis']];
/** Conditions with a value (frightened 2) and the plain ones a sheet shows. */
export const PF2E_VALUED = ['clumsy', 'doomed', 'drained', 'dying', 'enfeebled', 'frightened', 'sickened', 'slowed', 'stunned', 'stupefied', 'wounded'];
export const PF2E_FLAGS = ['blinded', 'confused', 'dazzled', 'deafened', 'fascinated', 'fatigued', 'grabbed', 'immobilized', 'off-guard', 'paralyzed', 'prone', 'restrained', 'unconscious'];
/** A pick among options as pf2e keeps it: `{ value: [...], selected }`; one option is the pick. */
function picked(b) {
    if (!b)
        return undefined;
    if (typeof b === 'string')
        return b;
    if (b.selected)
        return b.selected;
    const v = Array.isArray(b.value) ? b.value : [];
    return v.length === 1 ? v[0] : undefined;
}
/**
 * Attribute modifiers from boosts (remaster): each boost +1, or a partial boost at +4 or more
 * (two partials make +1); flaws −1. Sources in order: ancestry (or its two free boosts),
 * background, class key attribute, the level boosts (1, 5, 10, 15, 20) up to the level.
 */
export function pf2eAttributes(sheet) {
    const sys = sheet?.system || {};
    const manual = ABILITIES.every((k) => has(sys.abilities?.[k]?.mod));
    if (manual)
        return Object.fromEntries(ABILITIES.map((k) => [k, num(sys.abilities[k].mod)]));
    const level = num(sys.details?.level?.value, 1);
    const anc = itemsOf(sheet, 'ancestry')[0];
    const bg = itemsOf(sheet, 'background')[0];
    const cls = itemsOf(sheet, 'class')[0];
    const lvlBoosts = sys.build?.attributes?.boosts || {};
    if (!anc && !bg && !cls && !Object.keys(lvlBoosts).length)
        return null;
    const score = Object.fromEntries(ABILITIES.map((k) => [k, 0]));
    const boost = (k) => { if (k && k in score)
        score[k] += score[k] >= 4 ? 0.5 : 1; };
    const alt = anc?.system?.alternateAncestryBoosts;
    if (Array.isArray(alt) && alt.length)
        alt.forEach(boost);
    else if (anc) {
        for (const b of Object.values(anc.system?.boosts || {}))
            boost(picked(b));
        for (const f of Object.values(anc.system?.flaws || {})) {
            const k = picked(f);
            if (k && k in score)
                score[k] -= 1;
        }
    }
    for (const b of Object.values(bg?.system?.boosts || {}))
        boost(picked(b));
    boost(picked(cls?.system?.keyAbility));
    for (const [lv, list] of Object.entries(lvlBoosts))
        if (num(lv) <= level && Array.isArray(list))
            list.forEach(boost);
    return Object.fromEntries(ABILITIES.map((k) => [k, Math.floor(score[k])]));
}
const pf2eProf = (rank, level) => (rank > 0 ? 2 * rank + level : 0);
/** Foundry pf2e: attributes, hit points, perception, saves, skills, AC, coins, conditions. */
export const pf2e = (sheet) => {
    const out = {};
    const sys = sheet?.system || {};
    const level = num(sys.details?.level?.value, 1);
    const attrs = pf2eAttributes(sheet);
    const anc = itemsOf(sheet, 'ancestry')[0];
    const bg = itemsOf(sheet, 'background')[0];
    const cls = itemsOf(sheet, 'class')[0];
    if (attrs)
        for (const k of ABILITIES)
            out[`system.abilities.${k}.mod`] = attrs[k];
    const m = (k) => attrs?.[k] ?? 0;
    if (anc || cls) {
        out['system.attributes.hp.max'] = num(anc?.system?.hp) + (num(cls?.system?.hp) + m('con')) * level + num(sys.attributes?.hp?.bonus);
    }
    if (anc && has(anc.system?.speed))
        out['system.attributes.speed.value'] = num(anc.system.speed);
    if (cls) {
        const perception = Math.max(num(cls.system?.perception), num(sys.perception?.rank));
        out['system.perception.rank'] = perception;
        out['system.perception.value'] = pf2eProf(perception, level) + m('wis');
        for (const [save, ab] of PF2E_SAVES) {
            const rank = Math.max(num(cls.system?.savingThrows?.[save]), num(sys.saves?.[save]?.rank));
            out[`system.saves.${save}.rank`] = rank;
            out[`system.saves.${save}.value`] = pf2eProf(rank, level) + m(ab);
        }
        const key = picked(cls.system?.keyAbility) || sys.details?.keyability?.value;
        if (key)
            out['system.attributes.classDC.value'] = 10 + pf2eProf(Math.max(1, num(sys.proficiencies?.classDCs?.[cls.system?.slug]?.rank, 1)), level) + m(key);
    }
    const trained = new Set([...(cls?.system?.trainedSkills?.value || []), ...(bg?.system?.trainedSkills?.value || [])].map((s) => PF2E_SHORT[s] || s));
    if (attrs || Object.keys(sys.skills || {}).length) {
        for (const [sk, ab] of PF2E_SKILLS) {
            const stored = sys.skills?.[sk] ?? sys.skills?.[Object.keys(PF2E_SHORT).find((s) => PF2E_SHORT[s] === sk) || ''];
            const rank = Math.max(num(stored?.rank), trained.has(sk) ? 1 : 0);
            out[`system.skills.${sk}.rank`] = rank;
            out[`system.skills.${sk}.value`] = pf2eProf(rank, level) + m(ab);
        }
    }
    // Armour class: 10 + Dexterity (up to the armour's cap) + proficiency in its category + its bonus.
    const armor = itemsOf(sheet, 'armor').find((a) => a.system?.equipped?.inSlot || (a.system?.equipped?.carryType === 'worn' && a.system?.equipped?.inSlot !== false && a.system?.category !== 'shield'));
    if (attrs || cls) {
        const cat = armor?.system?.category || 'unarmored';
        const rank = num(cls?.system?.defenses?.[cat]);
        const cap = armor && has(armor.system?.dexCap) ? num(armor.system.dexCap) : Infinity;
        out['system.attributes.ac.value'] = 10 + Math.min(m('dex'), cap) + pf2eProf(rank, level) + num(armor?.system?.acBonus) + num(armor?.system?.runes?.potency);
    }
    // Coins: treasure items of the coin category, by denomination.
    const coins = {};
    for (const t of itemsOf(sheet, 'treasure')) {
        if (t.system?.category !== 'coin' && t.system?.stackGroup !== 'coins')
            continue;
        for (const [den, v] of Object.entries(t.system?.price?.value || {}))
            coins[den] = (coins[den] || 0) + num(v) * num(t.system?.quantity, 1);
    }
    for (const [den, v] of Object.entries(coins))
        out[`system.currency.${den}`] = v;
    // Conditions: condition items, valued ones with their value.
    for (const c of itemsOf(sheet, 'condition')) {
        const s = c.system?.slug || slug(c.name);
        const v = c.system?.value?.isValued || has(c.system?.value?.value) ? num(c.system?.value?.value, 1) : 1;
        out[`system.conditions.${s}.value`] = Math.max(v, out[`system.conditions.${s}.value`] ?? 0);
    }
    for (const k of ['dying', 'wounded', 'doomed'])
        if (has(sys.attributes?.[k]?.value))
            out[`system.conditions.${k}.value`] = num(sys.attributes[k].value);
    return out;
};
// ------------------------------------------------------------------------------- Call of Cthulhu 7e
export const COC_CHARACTERISTICS = ['str', 'con', 'siz', 'dex', 'app', 'int', 'pow', 'edu'];
/**
 * CoC 7e skills: AOTM key, label, base (a number or a characteristic's half/whole), the Roll20
 * attribute, and the Foundry item names it matches (skillName or name). Facts of the game; the
 * list of the common 1920s skills, as every sheet for it has.
 */
export const COC_SKILLS = [
    { key: 'accounting', label: 'Accounting', base: 5, r20: 'accounting' },
    { key: 'anthropology', label: 'Anthropology', base: 1, r20: 'anthropology' },
    { key: 'appraise', label: 'Appraise', base: 5, r20: 'appraise' },
    { key: 'archaeology', label: 'Archaeology', base: 1, r20: 'archaeology' },
    { key: 'charm', label: 'Charm', base: 15, r20: 'charm' },
    { key: 'climb', label: 'Climb', base: 20, r20: 'climb' },
    { key: 'credit-rating', label: 'Credit Rating', base: 0, r20: 'credit_rating' },
    { key: 'cthulhu-mythos', label: 'Cthulhu Mythos', base: 0, r20: 'cthulhu_mythos' },
    { key: 'disguise', label: 'Disguise', base: 5, r20: 'disguise' },
    { key: 'dodge', label: 'Dodge', base: 'dex/2', r20: 'dodge' },
    { key: 'drive-auto', label: 'Drive Auto', base: 20, r20: 'drive_auto', names: ['Drive Automobile', 'Drive Auto'] },
    { key: 'elec-repair', label: 'Electrical Repair', base: 10, r20: 'elec_repair', names: ['Electrical Repair', 'Elec. Repair'] },
    { key: 'fast-talk', label: 'Fast Talk', base: 5, r20: 'fast_talk' },
    { key: 'fighting-brawl', label: 'Fighting (Brawl)', base: 25, r20: 'fighting_brawl', names: ['Fighting (Brawl)', 'Brawl'] },
    { key: 'firearms-handgun', label: 'Firearms (Handgun)', base: 20, r20: 'firearms_handgun', names: ['Firearms (Handgun)', 'Handgun'] },
    { key: 'firearms-rifle', label: 'Firearms (Rifle/Shotgun)', base: 25, r20: 'firearms_rifle', names: ['Firearms (Rifle/Shotgun)', 'Rifle/Shotgun'] },
    { key: 'first-aid', label: 'First Aid', base: 30, r20: 'first_aid' },
    { key: 'history', label: 'History', base: 5, r20: 'history' },
    { key: 'intimidate', label: 'Intimidate', base: 15, r20: 'intimidate' },
    { key: 'jump', label: 'Jump', base: 20, r20: 'jump' },
    { key: 'language-own', label: 'Language (Own)', base: 'edu', r20: 'language_own', names: ['Language (Own)', 'Own'] },
    { key: 'law', label: 'Law', base: 5, r20: 'law' },
    { key: 'library-use', label: 'Library Use', base: 20, r20: 'library_use' },
    { key: 'listen', label: 'Listen', base: 20, r20: 'listen' },
    { key: 'locksmith', label: 'Locksmith', base: 1, r20: 'locksmith' },
    { key: 'mech-repair', label: 'Mechanical Repair', base: 10, r20: 'mech_repair', names: ['Mechanical Repair', 'Mech. Repair'] },
    { key: 'medicine', label: 'Medicine', base: 1, r20: 'medicine' },
    { key: 'natural-world', label: 'Natural World', base: 10, r20: 'natural_world' },
    { key: 'navigate', label: 'Navigate', base: 10, r20: 'navigate' },
    { key: 'occult', label: 'Occult', base: 5, r20: 'occult' },
    { key: 'op-hv-machine', label: 'Operate Heavy Machinery', base: 1, r20: 'op_hv_machine', names: ['Operate Heavy Machinery', 'Op. Hv. Machine'] },
    { key: 'persuade', label: 'Persuade', base: 10, r20: 'persuade' },
    { key: 'psychoanalysis', label: 'Psychoanalysis', base: 1, r20: 'psychoanalysis' },
    { key: 'psychology', label: 'Psychology', base: 10, r20: 'psychology' },
    { key: 'ride', label: 'Ride', base: 5, r20: 'ride' },
    { key: 'sleight-of-hand', label: 'Sleight of Hand', base: 10, r20: 'sleight_of_hand' },
    { key: 'spot-hidden', label: 'Spot Hidden', base: 25, r20: 'spot_hidden' },
    { key: 'stealth', label: 'Stealth', base: 20, r20: 'stealth' },
    { key: 'swim', label: 'Swim', base: 20, r20: 'swim' },
    { key: 'throw', label: 'Throw', base: 20, r20: 'throw' },
    { key: 'track', label: 'Track', base: 10, r20: 'track' },
];
/** A skill's base: a number, or a characteristic (`edu`) or half of one (`dex/2`). */
export function cocBase(base, ch) {
    if (typeof base === 'number')
        return base;
    const m = /^([a-z]{3})(?:\/(\d))?$/.exec(base);
    if (!m)
        return num(base);
    return Math.floor(num(ch[m[1]]) / Number(m[2] || 1));
}
/** Damage bonus and build from STR + SIZ (the game's table, extended by 80 per step). */
export function cocDamageBuild(strSiz) {
    if (strSiz <= 64)
        return { db: '-2', build: -2 };
    if (strSiz <= 84)
        return { db: '-1', build: -1 };
    if (strSiz <= 124)
        return { db: '0', build: 0 };
    if (strSiz <= 164)
        return { db: '+1D4', build: 1 };
    if (strSiz <= 204)
        return { db: '+1D6', build: 2 };
    const steps = Math.floor((strSiz - 205) / 80) + 1;
    return { db: `+${1 + steps}D6`, build: 2 + steps };
}
/** Movement rate: 7, 8 or 9 from STR, DEX and SIZ; less with age (40s −1 … 80s −5). */
export function cocMove(str, dex, siz, age) {
    let mov = dex < siz && str < siz ? 7 : dex > siz && str > siz ? 9 : 8;
    if (age && age >= 40)
        mov -= Math.min(5, Math.floor((age - 30) / 10));
    return mov;
}
/** A Foundry CoC7 skill item's value: its adjustments (base included), or its base. */
function cocItemValue(it, ch) {
    const s = it?.system || {};
    if (has(s.value) && num(s.value) >= 0)
        return num(s.value);
    const adj = s.adjustments || {};
    const base = has(adj.base) && num(adj.base) ? num(adj.base) : has(s.base) ? cocFormula(s.base, ch) : 0;
    return base + ['personal', 'occupation', 'archetype', 'experiencePackage', 'experience'].reduce((a, k) => a + num(adj[k]), 0);
}
/** Foundry's skill base formulas: a number, or `@DEX/2`, `@EDU`, `floor(@DEX/2)`. */
function cocFormula(f, ch) {
    const s = String(f).trim();
    if (/^-?\d+(\.\d+)?$/.test(s))
        return num(s);
    const m = /@([A-Za-z]{3})\s*(?:\/\s*(\d+))?/.exec(s);
    return m ? Math.floor(num(ch[m[1].toLowerCase()]) / Number(m[2] || 1)) : 0;
}
/** CoC 7e: half and fifth values, hit points, magic points, sanity, damage bonus, build, move, skills. */
export const coc7 = (sheet, get) => {
    const out = {};
    const ch = {};
    for (const k of COC_CHARACTERISTICS) {
        const v = get(`system.characteristics.${k}.value`);
        if (!has(v))
            continue;
        ch[k] = num(v);
        out[`system.characteristics.${k}.half`] = Math.floor(ch[k] / 2);
        out[`system.characteristics.${k}.fifth`] = Math.floor(ch[k] / 5);
    }
    if (has(ch['con']) && has(ch['siz']))
        out['system.attribs.hp.max'] = Math.floor((ch['con'] + ch['siz']) / 10);
    if (has(ch['pow']))
        out['system.attribs.mp.max'] = Math.floor(ch['pow'] / 5);
    if (has(ch['str']) && has(ch['siz'])) {
        const { db, build } = cocDamageBuild(ch['str'] + ch['siz']);
        out['system.attribs.db.value'] = db;
        out['system.attribs.build.value'] = build;
    }
    if (has(ch['str']) && has(ch['dex']) && has(ch['siz']))
        out['system.attribs.mov.value'] = cocMove(ch['str'], ch['dex'], ch['siz'], num(get('system.infos.age')) || undefined);
    // Skills: Foundry keeps them as items; AOTM sheets and Roll20 by key.
    const items = itemsOf(sheet, 'skill');
    for (const s of COC_SKILLS) {
        const names = (s.names || [s.label]).map((n) => n.toLowerCase());
        const it = items.find((i) => names.includes(String(i.name).toLowerCase()) || names.includes(String(i.system?.skillName).toLowerCase()));
        let v = it ? cocItemValue(it, ch) : undefined;
        const stored = get(`system.skills.${s.key}.value`);
        if (has(stored))
            v = num(stored);
        // A skill the sheet doesn't list has its base value (what any investigator rolls).
        if (v === undefined && Object.keys(ch).length)
            v = cocBase(s.base, ch);
        if (v === undefined)
            continue;
        out[`system.skills.${s.key}.value`] = v;
        out[`system.skills.${s.key}.half`] = Math.floor(v / 2);
        out[`system.skills.${s.key}.fifth`] = Math.floor(v / 5);
    }
    const mythos = out['system.skills.cthulhu-mythos.value'];
    if (has(mythos))
        out['system.attribs.san.max'] = 99 - num(mythos);
    for (const k of ['san', 'lck', 'hp', 'mp']) {
        const v = get(`system.attribs.${k}.value`);
        if (has(v)) {
            out[`system.attribs.${k}.half`] = Math.floor(num(v) / 2);
            out[`system.attribs.${k}.fifth`] = Math.floor(num(v) / 5);
        }
    }
    // The backstory as one list of {title, text}: Foundry's biography sections (HTML), its
    // backstory, or Roll20's fields.
    const story = [];
    const plain = (h) => String(h ?? '').replace(/<\/(p|div|li)>|<br\s*\/?>/gi, '\n').replace(/<[^>]*>/g, '').replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&#39;|&apos;/g, "'").replace(/&quot;/g, '"').replace(/\n{3,}/g, '\n\n').trim();
    for (const b of Array.isArray(sheet?.system?.biography) ? sheet.system.biography : [])
        if (plain(b?.value))
            story.push({ title: plain(b?.title) || 'Notes', text: plain(b.value) });
    if (plain(sheet?.system?.backstory))
        story.push({ title: 'Backstory', text: plain(sheet.system.backstory) });
    if (Array.isArray(sheet?.attribs)) {
        for (const [a, title] of COC_ROLL20_STORY) {
            const v = sheet.attribs.find((x) => x?.name === a)?.current;
            if (plain(v))
                story.push({ title, text: plain(v) });
        }
    }
    if (story.length)
        out['system.story'] = story;
    return out;
};
/** Roll20's CoC 7e backstory fields (attribute, title). */
export const COC_ROLL20_STORY = [
    ['personal_description', 'Personal description'], ['ideaology_beliefs', 'Ideology and beliefs'], ['significant_people', 'Significant people'],
    ['meaningful_locations', 'Meaningful locations'], ['treasured_posessions', 'Treasured possessions'], ['traits', 'Traits'],
    ['injuries_scars', 'Injuries and scars'], ['phobias_manias', 'Phobias and manias'], ['tomes_spells_artifacts', 'Arcane tomes, spells and artifacts'],
    ['encounters_with_strange_entities', 'Encounters with strange entities'],
];
export const DERIVERS = { pf1e, pf2e, coc7 };
/** The derived values of a sheet: template path → value (empty for an unknown deriver). */
export function derivedValues(name, sheet, get) {
    const d = name ? DERIVERS[name] : undefined;
    if (!d || !sheet || typeof sheet !== 'object')
        return {};
    try {
        return d(sheet, get || ((p) => getPath(sheet, p)));
    }
    catch {
        return {};
    }
}
/**
 * A copy of `sheet` with derived values written where it has none, for `paths` (all when
 * absent), and the parents of `ensure` created: what the live table writes needs a place.
 * Never for a Roll20 sheet (attributes, not paths).
 */
export function materialize(name, sheet, paths, ensure = []) {
    if (!sheet || Array.isArray(sheet.attribs))
        return sheet;
    const values = derivedValues(name, sheet);
    const want = (paths || Object.keys(values)).filter((p) => has(values[p]) && !has(getPath(sheet, p)));
    const parents = ensure.filter((p) => typeof p === 'string' && !p.startsWith('@') && p.includes('.') && getPath(sheet, p.split('.').slice(0, -1).join('.')) === undefined);
    if (!want.length && !parents.length)
        return sheet;
    const out = structuredClone(sheet);
    for (const p of want)
        setPath(out, p, values[p]);
    for (const p of parents) {
        const parent = p.split('.').slice(0, -1).join('.');
        if (getPath(out, parent) === undefined)
            setPath(out, parent, {});
    }
    return out;
}
