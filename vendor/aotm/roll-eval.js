// Vendored from openfantasymap/charsheet src/app/roll-eval.ts at de44595 (tools/vendor.mjs: types erased). GPL-3.0-or-later.
export const DEGREES = ['critical-failure', 'failure', 'success', 'critical-success'];
/**
 * The degree of success of a d20 check (Pathfinder 2e): beat the DC by 10 for a critical
 * success, miss it by 10 for a critical failure; a natural 20 improves the degree by one step,
 * a natural 1 worsens it by one. `simple`: success when the total reaches the DC.
 */
export function degreeOf(total, natural, dc, degrees = 'pf2e') {
    if (degrees !== 'pf2e')
        return total >= dc ? 'success' : 'failure';
    let d = total >= dc + 10 ? 3 : total >= dc ? 2 : total <= dc - 10 ? 0 : 1;
    if (natural === 20)
        d = Math.min(3, d + 1);
    if (natural === 1)
        d = Math.max(0, d - 1);
    return DEGREES[d];
}
/** A d10 tens die's face as tens: 1..9 → 10..90, 10 → 0 (CoC's "00"). */
const tensOf = (face) => (face % 10) * 10;
/**
 * A d100 roll with bonus (`bonus` > 0) or penalty (< 0) dice: the units of the d100 with each
 * tens value (the d100's own and the extra d10s); 00 with 0 reads 100. Bonus: the lowest counts;
 * penalty: the highest.
 */
export function percentileWith(d100, extraTens, bonus) {
    const units = d100 % 10;
    const tens = [Math.floor((d100 % 100) / 10) * 10, ...extraTens.map(tensOf)];
    const values = tens.map((t) => (t + units === 0 ? 100 : t + units));
    return bonus >= 0 ? Math.min(...values) : Math.max(...values);
}
/** The level of a d100 roll-under: critical, extreme, hard, success, failure, fumble. */
export function percentileLevel(r, value, levels = true) {
    const fumble = r === 100 || (value < 50 && r >= 96);
    if (r === 1)
        return 'critical';
    if (fumble)
        return 'fumble';
    if (levels && r <= Math.floor(value / 5))
        return 'extreme';
    if (levels && r <= Math.floor(value / 2))
        return 'hard';
    if (r <= value)
        return 'success';
    return 'failure';
}
const FITD_BANDS = [
    { min: 6, label: 'success' },
    { min: 4, label: 'partial' },
    { min: 1, label: 'failure' },
];
function faces(roll) {
    return (roll?.rolls ?? []).map((r) => Number(r.value));
}
/** Dice notation for a roll of `count` dice of type `die` ("d6", "d10"). */
export function diceNotation(rule, count, die) {
    const d = die.replace(/^\d+/, '');
    if ((!count || count <= 0) && rule.mode === 'highest')
        return '2' + d;
    return Math.max(count || 0, 1) + d;
}
export function evaluate(rule, roll, value) {
    const dice = faces(roll);
    const results = {};
    for (const name of rule.notable ?? []) {
        const face = rule[name]?.value;
        results[name] = 0;
        if (face === undefined)
            continue;
        (roll.rolls ?? []).forEach((r) => {
            if (Number(r.value) === face) {
                results[name] += 1;
                r.notable = name;
            }
        });
    }
    switch (rule.mode) {
        case 'separate': {
            results.success = 0;
            results.insuccess = 0;
            (roll.rolls ?? []).forEach((r) => {
                const ok = rule.criteria === 'higher' ? r.value >= value : r.value <= value;
                r.result = ok ? 'success' : 'insuccess';
                results[ok ? 'success' : 'insuccess'] += 1;
            });
            break;
        }
        case 'highest': {
            const zero = !value || value <= 0;
            const top = dice.length ? (zero ? Math.min(...dice) : Math.max(...dice)) : 0;
            const critFace = rule.critical?.value ?? 6;
            const critCount = rule.critical?.count ?? 2;
            results.highest = top;
            results.critical = !zero && dice.filter((d) => d === critFace).length >= critCount;
            const bands = rule.bands ?? FITD_BANDS;
            results.outcome = results.critical ? 'critical' : (bands.find((b) => top >= b.min)?.label ?? 'failure');
            break;
        }
        case 'pool': {
            const threshold = rule.threshold ?? 6;
            let successes = dice.filter((d) => d >= threshold).length;
            if (rule.criticalFace) {
                const pairs = Math.floor(dice.filter((d) => d === rule.criticalFace).length / 2);
                successes += pairs * 2;
                results.critical = pairs > 0;
            }
            results.successes = successes;
            results.outcome = successes > 0 ? (results.critical ? 'critical' : 'success') : 'failure';
            break;
        }
        case 'percentile': {
            const bonus = Number(roll?.bonus) || 0;
            let r = dice.length === 1 ? dice[0] : Number(roll.value);
            if (bonus && dice.length > 1) {
                r = percentileWith(dice[0], dice.slice(1), bonus);
                results.bonus = bonus;
            }
            results.roll = r;
            results.outcome = percentileLevel(r, value, rule.levels !== false);
            break;
        }
        case 'd20': {
            const natural = dice[0] ?? 0;
            results.natural = natural;
            results.total = natural + (Number(value) || 0);
            results.critical = natural === 20;
            if (roll?.dc !== undefined && roll?.dc !== null && roll?.dc !== '') {
                results.dc = Number(roll.dc);
                results.outcome = degreeOf(results.total, natural, results.dc, rule.degrees === 'pf2e' ? 'pf2e' : 'simple');
            }
            break;
        }
        default:
            results.total = Number(roll.value ?? dice.reduce((a, b) => a + b, 0));
    }
    return results;
}
export function describe(rule, roll) {
    const dice = faces(roll);
    const res = roll.results ?? {};
    switch (rule.mode) {
        case 'separate':
            return 'Rolled: ' + (roll.rolls ?? []).map((x) => `${x.value}${x.result === 'success' ? '✅' : '🟥'}`).join(', ')
                + ` — ${res.success ?? 0} success(es)`;
        case 'highest':
            return `Rolled ${dice.join(', ')} → ${res.highest}: ${res.outcome}`;
        case 'pool':
            return `Rolled ${dice.join(', ')} → ${res.successes} success(es)${res.critical ? ' (critical)' : ''}`;
        case 'percentile':
            return `Rolled ${res.roll}${res.bonus ? ` (${dice.join(', ')}; ${res.bonus > 0 ? `bonus ${res.bonus}` : `penalty ${-res.bonus}`})` : ''}: ${res.outcome}`;
        case 'd20': {
            const mod = res.total - res.natural;
            const sum = `${res.natural} ${mod >= 0 ? '+' : '−'} ${Math.abs(mod)} = ${res.total}`;
            return `Rolled ${sum}${res.natural === 20 ? ' (natural 20)' : res.natural === 1 ? ' (natural 1)' : ''}${res.outcome ? ` vs DC ${res.dc}: ${res.outcome}` : ''}`;
        }
        default:
            return `Rolled ${roll.value} (${dice.join(', ')})`;
    }
}
