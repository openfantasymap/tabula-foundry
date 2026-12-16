// Vendored from openfantasymap/charsheet src/app/field-path.ts at eed44a0 (tools/vendor.mjs: types erased). GPL-3.0-or-later.
/**
 * Roll20 characters keep their values as `attribs: [{name, current, max}]`; a path `@name`
 * reads an attribute's current value and `@name.max` its maximum (or the `name_max` attribute).
 */
function getAttr(data, path) {
    const [name, field = 'current'] = path.slice(1).split('.');
    const attribs = Array.isArray(data?.attribs) ? data.attribs : [];
    const a = attribs.find((x) => x?.name === name);
    if (field === 'max') {
        if (a && a.max !== undefined && a.max !== '')
            return a.max;
        return attribs.find((x) => x?.name === `${name}_max`)?.current;
    }
    return a ? a.current : undefined;
}
function setAttr(data, path, value) {
    if (!data || !Array.isArray(data.attribs))
        return false;
    const [name, field = 'current'] = path.slice(1).split('.');
    if (field !== 'current' && field !== 'max')
        return false;
    let a = data.attribs.find((x) => x?.name === name);
    if (!a) {
        a = { name, current: '', max: '' };
        data.attribs.push(a);
    }
    a[field] = value === null || value === undefined ? '' : String(value);
    return true;
}
/**
 * Field paths used by sheet templates, e.g. `system.attributes.insight.value` or
 * `items.heritage.name`. A step that lands on an array selects the elements whose
 * `type` equals the step (Foundry stores owned items in one `items` array):
 * one match yields the element, several yield a list (or a name→item map).
 */
export function getPath(data, path, asList = true) {
    if (path.startsWith('@'))
        return getAttr(data, path);
    let ret = data;
    for (const step of path.split('.')) {
        if (ret === null || ret === undefined)
            return undefined;
        if (Array.isArray(ret) && /^\d+$/.test(step)) {
            ret = ret[parseInt(step, 10)];
        }
        else if (Array.isArray(ret)) {
            const matches = ret.filter((x) => x?.type === step);
            if (matches.length === 1)
                ret = matches[0];
            else
                ret = asList ? matches : Object.fromEntries(matches.map((x) => [x.name, x]));
        }
        else if (typeof ret === 'object') {
            ret = ret[step];
        }
        else {
            return undefined;
        }
    }
    return ret;
}
/**
 * Sets `value` at `path`, creating missing intermediate objects.
 * Returns false if the path is ambiguous (an array step matching zero or several items).
 */
export function setPath(data, path, value) {
    if (path.startsWith('@'))
        return setAttr(data, path, value);
    const steps = path.split('.');
    let cur = data;
    for (let i = 0; i < steps.length - 1; i++) {
        const step = steps[i];
        if (Array.isArray(cur) && /^\d+$/.test(step)) {
            cur = cur[parseInt(step, 10)];
            if (cur === null || typeof cur !== 'object')
                return false;
        }
        else if (Array.isArray(cur)) {
            const matches = cur.filter((x) => x?.type === step);
            if (matches.length !== 1)
                return false;
            cur = matches[0];
        }
        else {
            if (cur[step] === null || cur[step] === undefined || typeof cur[step] !== 'object') {
                cur[step] = {};
            }
            cur = cur[step];
        }
    }
    if (Array.isArray(cur) || cur === null || typeof cur !== 'object')
        return false;
    cur[steps[steps.length - 1]] = value;
    return true;
}
/**
 * Evaluates a target expression: field paths and numbers joined by ` + ` or ` - `
 * (spaces required, paths may contain hyphens), e.g.
 * `system.attributes.control.value + system.disciplines.command.value`.
 */
export function evalTarget(data, expr) {
    const tokens = expr.trim().split(/\s+([+-])\s+/);
    let total = 0;
    for (let i = 0; i < tokens.length; i += 2) {
        const sign = tokens[i - 1] === '-' ? -1 : 1;
        const term = tokens[i];
        const n = /^-?\d+(\.\d+)?$/.test(term) ? parseFloat(term) : parseFloat(getPath(data, term));
        total += sign * (isNaN(n) ? 0 : n);
    }
    return total;
}
const ESCAPES = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
export function escapeHtml(value) {
    return String(value ?? '').replace(/[&<>"']/g, (c) => ESCAPES[c]);
}
/** Replaces {{key}} placeholders with HTML-escaped values from `lookup`. */
export function fillTemplate(template, keys, lookup) {
    let out = template;
    for (const k of keys) {
        out = out.split('{{' + k + '}}').join(escapeHtml(lookup(k)));
    }
    return out;
}
/** Builds the full path for a widget inside a repeated group: context "talents.$" + index. */
export function contextField(context, field, index = 0) {
    if (!context)
        return field;
    return context.replace('$', String(index)) + (field ? '.' + field : '');
}
