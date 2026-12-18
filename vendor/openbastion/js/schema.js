// A small JSON Schema validator: the part of draft 2020-12 that rules/schema/*.json uses (type,
// properties, required, additionalProperties, patternProperties, items, enum, const, minimum,
// maximum, exclusiveMinimum, minLength, maxLength, pattern, minItems, maxItems, uniqueItems,
// anyOf, oneOf, $ref to #/$defs/...). No dependencies, so the browser can check an imported
// rules package before it runs, and say where it is wrong in words a person can act on.

const typeOf = (v) => (v === null ? 'null' : Array.isArray(v) ? 'array' : Number.isInteger(v) ? 'integer' : typeof v);
const isType = (v, t) => (t === 'number' ? typeof v === 'number' && Number.isFinite(v) : t === 'integer' ? Number.isInteger(v) : typeOf(v) === t);
const show = (v) => (typeof v === 'string' ? JSON.stringify(v) : JSON.stringify(v)?.slice(0, 60));

/**
 * Validates `value` against `schema` (whose $defs `root` resolves). Returns a list of errors,
 * each { path, message }; `path` is like `facility[3].build.Coin`.
 */
export function validate(schema, value, root = schema, path = '') {
  const errors = [];
  const at = path || '(top)';
  const err = (message) => errors.push({ path: at, message });
  if (schema === true || schema === undefined) return errors;
  if (schema === false) { err('is not allowed here'); return errors; }
  if (schema.$ref) {
    const name = schema.$ref.replace(/^#\/\$defs\//, '');
    const target = root.$defs?.[name];
    if (!target) { err(`schema error: no $defs ${name}`); return errors; }
    return validate(target, value, root, path);
  }
  if (schema.anyOf || schema.oneOf) {
    const alts = schema.anyOf || schema.oneOf;
    const results = alts.map((s) => validate(s, value, root, path));
    const ok = results.filter((r) => !r.length).length;
    if (schema.anyOf ? ok === 0 : ok !== 1) {
      if (ok > 1) err('matches more than one of the allowed forms');
      else {
        // The alternative that went furthest says the most.
        const best = results.reduce((a, b) => (b.length < a.length ? b : a));
        if (schema.description && (best.length > 1 || schema.anyOf)) err(`must be ${schema.description}`);
        else errors.push(...best);
      }
    }
    return errors;
  }
  if (schema.type) {
    const types = Array.isArray(schema.type) ? schema.type : [schema.type];
    if (!types.some((t) => isType(value, t))) {
      err(`must be ${types.map((t) => (t === 'array' ? 'a list' : t === 'object' ? 'a table' : t === 'integer' ? 'a whole number' : `a ${t}`)).join(' or ')}, not ${show(value)}`);
      return errors;
    }
  }
  if ('const' in schema && value !== schema.const) err(`must be ${show(schema.const)}`);
  if (schema.enum && !schema.enum.includes(value)) err(`must be one of ${schema.enum.map(show).join(', ')}, not ${show(value)}`);
  if (typeof value === 'number') {
    if (schema.minimum !== undefined && value < schema.minimum) err(`must be at least ${schema.minimum}, not ${value}`);
    if (schema.exclusiveMinimum !== undefined && value <= schema.exclusiveMinimum) err(`must be more than ${schema.exclusiveMinimum}, not ${value}`);
    if (schema.maximum !== undefined && value > schema.maximum) err(`must be at most ${schema.maximum}, not ${value}`);
  }
  if (typeof value === 'string') {
    if (schema.minLength !== undefined && value.length < schema.minLength) err(schema.minLength === 1 ? 'must not be empty' : `must be at least ${schema.minLength} characters`);
    if (schema.maxLength !== undefined && value.length > schema.maxLength) err(`must be at most ${schema.maxLength} characters`);
    if (schema.pattern && !new RegExp(schema.pattern).test(value)) err(schema.patternText ? `must be ${schema.patternText}, not ${show(value)}` : `${show(value)} does not match ${schema.pattern}`);
  }
  if (Array.isArray(value)) {
    if (schema.minItems !== undefined && value.length < schema.minItems) err(`needs at least ${schema.minItems} item${schema.minItems === 1 ? '' : 's'}`);
    if (schema.maxItems !== undefined && value.length > schema.maxItems) err(`may have at most ${schema.maxItems} items`);
    if (schema.uniqueItems) {
      const seen = new Set();
      for (const x of value) { const k = JSON.stringify(x); if (seen.has(k)) err(`lists ${show(x)} twice`); seen.add(k); }
    }
    if (schema.items) value.forEach((x, i) => errors.push(...validate(schema.items, x, root, `${path}[${i}]`)));
  }
  if (typeOf(value) === 'object') {
    for (const k of schema.required || []) if (!(k in value)) err(`needs \`${k}\``);
    const props = schema.properties || {};
    for (const [k, v] of Object.entries(value)) {
      const sub = path ? `${path}.${k}` : k;
      if (props[k] !== undefined) { errors.push(...validate(props[k], v, root, sub)); continue; }
      const pat = Object.entries(schema.patternProperties || {}).find(([p]) => new RegExp(p).test(k));
      if (pat) { errors.push(...validate(pat[1], v, root, sub)); continue; }
      if (schema.additionalProperties === false) errors.push({ path: sub, message: `is not a known key here${Object.keys(props).length ? ` (known: ${Object.keys(props).join(', ')})` : ''}` });
      else if (typeof schema.additionalProperties === 'object') errors.push(...validate(schema.additionalProperties, v, root, sub));
    }
  }
  return errors;
}
