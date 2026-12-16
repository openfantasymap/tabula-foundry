// The module's words (languages/en.json, it.json), under TABULA.
export const L = (key, data) => (data ? game.i18n.format(`TABULA.${key}`, data) : game.i18n.localize(`TABULA.${key}`));

/** Escapes text for HTML. */
export const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
