// Vendored from openfantasymap/charsheet src/app/live/slots.ts at eed44a0 (tools/vendor.mjs: types erased). GPL-3.0-or-later.
/**
 * Slot tables (Tabula SPEC §13.3): the named things of a system's sheets — stress, coin, hit
 * points, xp, conditions, inventory, rollable skills and saves — and where each lives in a
 * Foundry, Roll20 or AOTM sheet. Each system's rules.json carries its table (`slots`, `tabula`;
 * scripts/gen-slots.mjs makes the first version). Pure logic: no Angular here.
 */
import { effectFor, formatOf, lowerOnSheet, modelForSlots, originOf, readPath, readSlot, groupOf, } from '../tabula/index.js';
import { derivedValues, materialize } from './derive.js';
import { degreeOf, percentileLevel, percentileWith } from './roll-eval.js';
export class SlotBook {
    table;
    model;
    /** Sheets with their derived values filled in (Foundry exports of PF, CoC), per sheet object. */
    derived = new WeakMap();
    constructor(table, base = null) {
        this.table = table;
        this.model = modelForSlots(table, base);
    }
    /** The slot table of a rules.json, with the model it names (or none). */
    static fromRules(ruleset, rules, base = null) {
        return new SlotBook({
            ruleset, label: rules?.name || ruleset, tabula: rules?.tabula || {}, slots: rules?.slots || [],
            ...(rules?.derive ? { derive: rules.derive } : {}),
            ...(rules?.rules?.roll?.default ? { roll: rules.rules.roll.default } : {}),
        }, base);
    }
    /** How this system's slot rolls are judged (PF2e degrees). */
    get rollOptions() {
        return this.table.roll?.degrees ? { degrees: this.table.roll.degrees } : {};
    }
    /** The sheet with the values its system derives where it stores none (read only: not saved). */
    full(sheet) {
        if (!this.table.derive || !sheet || typeof sheet !== 'object' || originOf(sheet) === 'roll20')
            return sheet;
        let x = this.derived.get(sheet);
        if (!x) {
            x = materialize(this.table.derive, sheet);
            this.derived.set(sheet, x);
        }
        return x;
    }
    get slots() { return this.table.slots; }
    slot(id) { return this.table.slots.find((s) => s.id === id); }
    /** Slots the master changes by a number (counters, tracks, money, xp). */
    get numeric() { return this.slots.filter((s) => s.kind === 'counter' || s.kind === 'track'); }
    get flags() { return this.slots.filter((s) => s.kind === 'flag'); }
    get rollables() { return this.slots.filter((s) => s.kind === 'rollable'); }
    get experience() { return this.slots.filter((s) => groupOf(s.id) === 'experience'); }
    get inventory() { return this.slots.find((s) => s.kind === 'list' && s.id === 'inventory'); }
    /** The money slots (coin, gp): what "give coin" adds to. */
    get money() { return this.slots.filter((s) => groupOf(s.id) === 'currencies'); }
    /** The sheet's origin (foundry, roll20, aotm) and its format in this table's model. */
    originOf(sheet) { return originOf(sheet); }
    formatOf(sheet) { return formatOf(this.model, sheet); }
    /** The Tabula format id a seat states for this sheet. */
    formatIdOf(sheet) { return this.formatOf(sheet) || `${originOf(sheet)}:${this.table.ruleset}`; }
    /** A slot's value in a sheet (see reference/slots.js readSlot). */
    read(sheet, slot) {
        try {
            return readSlot(this.model, this.table, this.full(sheet), slot);
        }
        catch {
            return undefined;
        }
    }
    /** A slot's value as the master's grid and the cards show it. */
    display(sheet, slot) {
        const v = this.read(sheet, slot);
        if (v === undefined || v === null || v === '')
            return '—';
        if (slot.kind === 'flag')
            return v ? '✓' : '·';
        if (Array.isArray(v))
            return v.map((i) => (i.qty && i.qty !== 1 ? `${i.name} ×${i.qty}` : i.name)).join(', ') || '—';
        if (typeof v === 'object')
            return v.max !== undefined && v.max !== null ? `${v.value ?? 0}/${v.max}` : String(v.value ?? '—');
        return String(v);
    }
    /** A numeric slot's current number (a track's value). */
    number(sheet, slot) {
        const v = this.read(sheet, slot);
        const n = typeof v === 'object' && v !== null ? Number(v.value) : Number(v);
        return Number.isFinite(n) ? n : 0;
    }
    /** Whether this sheet's format can write the slot (a Roll20 sheet may lack a path). */
    canWrite(sheet, slot) {
        if (slot.kind === 'rollable')
            return false;
        const fmt = this.formatOf(sheet);
        const f = this.model.formats.find((x) => x.id === fmt);
        if (!f)
            return false;
        const w = f.write || {};
        if (slot.kind === 'list')
            return !!w['inventory.add'];
        if (slot.kind === 'flag')
            return !!(w[slot.id] || w['conditions.add']);
        const [group] = slot.id.split('.');
        return !!(w[slot.id] || w[group]);
    }
    /** The canonical effect of an action on a slot of character `cid`. */
    effect(slot, action, cid) {
        return effectFor(slot, action, cid);
    }
    /** Lowers effects on a sheet: the new sheet, or an error (not enough coin, no such path...). */
    apply(sheet, effects, seed = '') {
        const r = lowerOnSheet(this.model, this.prepare(sheet, effects), effects, seed);
        return { sheet: r.sheet, ops: r.ops };
    }
    /**
     * Before writing: the values the effects change, where the sheet only derives them (a Foundry
     * PF1 actor's current hit points), are written in first; the objects their paths need exist.
     */
    prepare(sheet, effects) {
        if (!this.table.derive || originOf(sheet) === 'roll20')
            return sheet;
        const o = originOf(sheet);
        const paths = [];
        let list;
        for (const e of effects || []) {
            const slot = e?.field ? this.slot(e.field) : e?.condition ? this.slot(`conditions.${e.condition}`) : /^item\./.test(e?.op || '') ? this.inventory : undefined;
            for (const p of [slot?.at?.[o], slot?.maxAt?.[o]])
                if (typeof p === 'string')
                    paths.push(p);
            if (slot?.kind === 'list' && typeof slot.at?.[o]?.array === 'string')
                list = slot.at[o].array;
        }
        let out = paths.length ? materialize(this.table.derive, sheet, paths, paths) : sheet;
        // A sheet begun blank has no item list yet: the first item given starts it.
        if (list && !list.includes('.') && out[list] === undefined)
            out = { ...out, [list]: [] };
        return out;
    }
    /** The slot a sheet widget's field path writes, if any (`system.stress.value`, `@stress`). */
    slotForField(sheet, field) {
        const o = originOf(sheet);
        return this.slots.find((s) => typeof s.at?.[o] === 'string' && s.at[o] === field);
    }
    /** A rollable's number in a sheet: its rating, its bonus, or its ability's modifier. */
    rollNumber(sheet, slot) {
        const p = slot.at?.[originOf(sheet)];
        let raw = typeof p === 'string' ? readPath(sheet, p) : undefined;
        if ((raw === undefined || raw === null || raw === '') && typeof p === 'string' && this.table.derive && originOf(sheet) !== 'roll20')
            raw = derivedValues(this.table.derive, sheet)[p];
        let n = Number(raw);
        if (!Number.isFinite(n))
            n = 0;
        if (slot.bonus === 'ability' && originOf(sheet) !== 'roll20')
            n = Math.floor((n - 10) / 2);
        if (slot.bonus === 'ability' && originOf(sheet) === 'roll20') {
            const mod = Number(readPath(sheet, `${p}_mod`));
            n = Number.isFinite(mod) && readPath(sheet, `${p}_mod`) !== undefined ? mod : Math.floor((n - 10) / 2);
        }
        return n;
    }
}
/** Random integers 1..n from WebCrypto (the player's own dice: `declared` in the log). */
export function cryptoDie(n) {
    const a = new Uint32Array(1);
    globalThis.crypto.getRandomValues(a);
    return 1 + (a[0] % n);
}
/**
 * Rolls a slot as its table says (`dice`): `pool:d6` (as many dice as the rating, Forged in the
 * Dark: the highest; none is two keeping the lowest), `1d20+` (a d20 plus the number; with
 * `degrees: 'pf2e'`, PF2e's four degrees against the DC), `2d20<=` (successes at or under the
 * number), `1d100<=` (roll under: critical, extreme, hard, success, failure, fumble; bonus or
 * penalty dice in `opts.bonus`), or plain notation. `dc` judges it.
 */
export function rollSlot(number, dice, dc, die = cryptoDie, opts = {}) {
    const d = dice || '1d20+';
    let m;
    if ((m = /^pool:d(\d+)$/.exec(d))) {
        const sides = Number(m[1]);
        const zero = number <= 0;
        const n = zero ? 2 : Math.min(number, 12);
        const results = Array.from({ length: n }, () => die(sides));
        const value = zero ? Math.min(...results) : Math.max(...results);
        const sixes = results.filter((x) => x === sides).length;
        const critical = !zero && sixes >= 2;
        const outcome = critical ? 'critical' : value === sides ? 'success' : value >= sides - 2 ? 'partial' : 'failure';
        return { dice: `${n}d${sides}`, results, value, total: value, read: 'fitd', critical, outcome };
    }
    if ((m = /^(\d+)d(\d+)\+$/.exec(d))) {
        const [n, sides] = [Number(m[1]), Number(m[2])];
        const results = Array.from({ length: n }, () => die(sides));
        const value = results.reduce((a, b) => a + b, 0);
        const total = value + number;
        const critical = sides === 20 && n === 1 && results[0] === 20;
        const outcome = dc === undefined || dc === null ? (critical ? 'critical' : 'rolled')
            : opts.degrees === 'pf2e' && sides === 20 && n === 1 ? degreeOf(total, results[0], dc, 'pf2e')
                : total >= dc ? 'success' : 'failure';
        return { dice: `${n}d${sides}${number >= 0 ? '+' : '-'}${Math.abs(number)}`.replace(/[+-]0$/, ''), results, value, total, read: 'sum', critical, outcome };
    }
    if ((m = /^(\d+)d(\d+)<=$/.exec(d))) {
        const [n, sides] = [Number(m[1]), Number(m[2])];
        const results = Array.from({ length: n }, () => die(sides));
        if (n === 1) {
            let v = results[0];
            const bonus = sides === 100 ? Math.max(-2, Math.min(2, Math.trunc(opts.bonus || 0))) : 0;
            if (bonus) {
                const tens = Array.from({ length: Math.abs(bonus) }, () => die(10));
                results.push(...tens);
                v = percentileWith(v, tens, bonus);
            }
            const outcome = sides === 100 ? percentileLevel(v, number)
                : v <= Math.floor(number / 5) ? 'extreme' : v <= Math.floor(number / 2) ? 'hard' : v <= number ? 'success' : 'failure';
            return { dice: bonus ? `1d${sides}+${Math.abs(bonus)}d10` : `1d${sides}`, results, value: v, total: v, read: 'lowest', target: number, ...(sides === 100 ? { critical: v === 1 } : {}), outcome };
        }
        const successes = results.filter((x) => x <= number).length + results.filter((x) => x === 1).length;
        const need = dc ?? 1;
        return { dice: `${n}d${sides}`, results, value: successes, total: successes, read: 'successes', target: number, outcome: successes >= need ? 'success' : 'failure' };
    }
    const p = /^(\d{1,2})d(\d{1,3})$/.exec(d) || ['', '1', '20'];
    const results = Array.from({ length: Number(p[1]) }, () => die(Number(p[2])));
    const value = results.reduce((a, b) => a + b, 0);
    return { dice: `${p[1]}d${p[2]}`, results, value, total: value, read: 'sum', outcome: dc === undefined ? 'rolled' : value >= dc ? 'success' : 'failure' };
}
