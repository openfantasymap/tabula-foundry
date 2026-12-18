// One storey of a one-building bastion's blueprint as a black-and-white plan (SVG), for the printed
// sheet (js/sheet.js, through js/plan.js) and for other readers of a bastion: it stands alone (it
// needs only the words of js/i18n.js), so Tabula for Foundry VTT vendors this file to draw the
// floor plans of a bastion at a table. A pure function of the bastion's `plan` and `facilities`.
import { tr } from './i18n.js';

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const f2 = (x) => Math.round(x * 100) / 100;


const STOREY_EN = { '-1': 'Cellar', 0: 'Ground floor', 1: 'First floor', 2: 'Second floor', 3: 'Third floor' };
const STOREY_IT = { '-1': 'Cantina', 0: 'Pianterreno', 1: 'Primo piano', 2: 'Secondo piano', 3: 'Terzo piano' };
/** A storey's name. */
export const storeyName = (s, lang = 'en') => (lang === 'it' ? STOREY_IT : STOREY_EN)[s] ?? `${s}`;

/** The extent of every room of a blueprint, in squares. */
export function planBounds(plan) {
  let x0 = Infinity; let y0 = Infinity; let x1 = -Infinity; let y1 = -Infinity;
  for (const r of Object.values(plan.rooms)) for (const [x, y, w, h] of r.rects) { x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x + w); y1 = Math.max(y1, y + h); }
  return Number.isFinite(x0) ? { x0, y0, x1, y1 } : null;
}

/** The storeys a blueprint has rooms on, lowest first. */
export const storeysOf = (plan) => [...new Set(Object.values(plan.rooms).map((r) => r.s))].sort((a, b) => a - b);

/**
 * One storey of a building's blueprint in black and white: rooms outlined by their walls (a
 * facility's room hatched, a yard dotted, a room only planned dashed), every door as a gap with
 * its swing, windows as a double line, a gate as a wide gap between posts, stairs as treads with
 * "up" or "down", and each room named (its facility, else its own name). `nameOf(room)` names it.
 */
export function storeyPlan(state, ctx, s, { width = 400, height = 260, nameOf = null, bounds = null } = {}) {
  const plan = state.plan;
  const rooms = Object.values(plan.rooms).filter((r) => r.s === s).sort((a, b) => a.id - b.id);
  const below = Object.values(plan.rooms).filter((r) => r.s === s - 1 && r.kind !== 'yard');
  const cells = new Map();
  const cellsOfRoom = (r) => {
    const out = [];
    for (const [x0, y0, w, h] of r.rects) for (let y = y0; y < y0 + h; y++) for (let x = x0; x < x0 + w; x++) out.push([x, y]);
    return out;
  };
  for (const r of rooms) for (const [x, y] of cellsOfRoom(r)) cells.set(`${x},${y}`, r);
  let x0 = Infinity; let y0 = Infinity; let x1 = -Infinity; let y1 = -Infinity;
  for (const r of [...rooms, ...below]) for (const [x, y] of cellsOfRoom(r)) { x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x + 1); y1 = Math.max(y1, y + 1); }
  if (!Number.isFinite(x0)) { x0 = 0; y0 = 0; x1 = 4; y1 = 4; }
  // Every storey at one scale: the whole building's extent, when given.
  if (bounds) ({ x0, y0, x1, y1 } = bounds);
  const fac = new Map();
  for (const f of Object.values(state.facilities)) if (f.at[0].startsWith('r:')) fac.set(Number(f.at[0].slice(2)), f);
  const out = [];
  const labels = [];
  // The storey below, faintly, so an upper floor reads over what carries it.
  for (const r of below) for (const [x, y] of cellsOfRoom(r)) if (!cells.has(`${x},${y}`)) out.push(`<rect x="${x}" y="${y}" width="1.02" height="1.02" fill="#eee"/>`);
  const open = new Map(plan.open.filter((o) => o.s === s).map((o) => [`${o.x},${o.y},${o.d}`, o]));
  for (const r of rooms) {
    const f = fac.get(r.id);
    const fill = r.kind === 'yard' ? `url(#bYard${s + 1})` : f ? `url(#bRoom${s + 1})` : '#fff';
    const planned = !r.built && !f;
    for (const [x, y] of cellsOfRoom(r)) out.push(`<rect x="${x}" y="${y}" width="1" height="1" fill="${fill}"/>`);
    // Walls: a side whose neighbour is not this room. Thick outside, thinner between rooms.
    for (const [x, y] of cellsOfRoom(r)) {
      for (const [dx, dy, d, ex, ey] of [[1, 0, 'e', x, y], [0, 1, 's', x, y], [-1, 0, 'e', x - 1, y], [0, -1, 's', x, y - 1]]) {
        const n = cells.get(`${x + dx},${y + dy}`);
        if (n === r) continue;
        // Draw a shared wall once (from the room with the lower id), an outer one always.
        if (n && n.id < r.id) continue;
        const o = open.get(`${ex},${ey},${d}`);
        const outer = !n;
        const yardSide = r.kind === 'yard' && (!n || n.kind === 'yard');
        const w = outer ? (r.kind === 'yard' ? 0.3 : 0.22) : 0.12;
        const [ax, ay, bx, by] = d === 'e' ? [ex + 1, ey, ex + 1, ey + 1] : [ex, ey + 1, ex + 1, ey + 1];
        const dash = planned ? ' stroke-dasharray="0.18 0.12"' : '';
        if (!o) { out.push(`<line x1="${ax}" y1="${ay}" x2="${bx}" y2="${by}" stroke="#000" stroke-width="${w}" stroke-linecap="square"${dash}/>`); continue; }
        const hor = d === 's';
        const seg = (p, q) => (hor ? `<line x1="${f2(ax + p)}" y1="${ay}" x2="${f2(ax + q)}" y2="${by}" stroke="#000" stroke-width="${w}"${dash}/>` : `<line x1="${ax}" y1="${f2(ay + p)}" x2="${bx}" y2="${f2(ay + q)}" stroke="#000" stroke-width="${w}"${dash}/>`);
        if (o.t === 'window') {
          out.push(seg(0, 0.2), seg(0.8, 1));
          const off = 0.06;
          out.push(hor ? `<line x1="${ax + 0.2}" y1="${f2(ay - off)}" x2="${ax + 0.8}" y2="${f2(ay - off)}" stroke="#000" stroke-width="0.03"/><line x1="${ax + 0.2}" y1="${f2(ay + off)}" x2="${ax + 0.8}" y2="${f2(ay + off)}" stroke="#000" stroke-width="0.03"/>`
            : `<line x1="${f2(ax - off)}" y1="${ay + 0.2}" x2="${f2(ax - off)}" y2="${ay + 0.8}" stroke="#000" stroke-width="0.03"/><line x1="${f2(ax + off)}" y1="${ay + 0.2}" x2="${f2(ax + off)}" y2="${ay + 0.8}" stroke="#000" stroke-width="0.03"/>`);
        } else if (o.t === 'gate') {
          out.push(seg(0, 0.08), seg(0.92, 1));
          out.push(hor ? `<rect x="${f2(ax - 0.08)}" y="${f2(ay - 0.15)}" width="0.2" height="0.3" fill="#000"/><rect x="${f2(ax + 0.88)}" y="${f2(ay - 0.15)}" width="0.2" height="0.3" fill="#000"/>`
            : `<rect x="${f2(ax - 0.15)}" y="${f2(ay - 0.08)}" width="0.3" height="0.2" fill="#000"/><rect x="${f2(ax - 0.15)}" y="${f2(ay + 0.88)}" width="0.3" height="0.2" fill="#000"/>`);
        } else {
          out.push(seg(0, 0.15), seg(0.85, 1));
          if (o.t === 'door') {
            // The leaf, swung open into the cell on the lower side.
            out.push(hor ? `<path d="M${f2(ax + 0.15)} ${ay} l0 -0.7 a0.7 0.7 0 0 1 0.7 0.7" fill="none" stroke="#000" stroke-width="0.03"/>`
              : `<path d="M${ax} ${f2(ay + 0.15)} l-0.7 0 a0.7 0.7 0 0 0 0.7 0.7" fill="none" stroke="#000" stroke-width="0.03"/>`);
          }
        }
        void yardSide;
      }
    }
    const cs = cellsOfRoom(r);
    const cx = cs.reduce((a, c) => a + c[0] + 0.5, 0) / cs.length;
    const cy = cs.reduce((a, c) => a + c[1] + 0.5, 0) / cs.length;
    const name = nameOf ? nameOf(r, f) : (f ? tr(ctx.cat.facilities[f.type]) : r.name || '');
    const status = f ? (f.status === 'damaged' ? ' ✖' : f.status === 'building' ? ' …' : '') : '';
    if (name) labels.push(`<text x="${f2(cx)}" y="${f2(cy + 0.15)}" font-size="0.62" text-anchor="middle" font-family="Georgia, serif" font-weight="bold" paint-order="stroke" stroke="#fff" stroke-width="0.2">${esc(name + status)}</text>`);
    labels.push(`<text x="${f2(cx)}" y="${f2(cy + 0.7)}" font-size="0.42" text-anchor="middle" font-family="Georgia, serif" paint-order="stroke" stroke="#fff" stroke-width="0.14">${cs.length} sq</text>`);
  }
  // Stairs: treads, and which way they go from here.
  for (const st of plan.stairs) {
    const up = st.s === s;
    const down = st.s + 1 === s;
    if (!up && !down) continue;
    for (let i = 1; i < 5; i++) out.push(`<line x1="${st.x + 0.12}" y1="${f2(st.y + i * 0.2)}" x2="${st.x + 0.88}" y2="${f2(st.y + i * 0.2)}" stroke="#000" stroke-width="0.04"/>`);
    out.push(`<rect x="${st.x + 0.08}" y="${st.y + 0.08}" width="0.84" height="0.84" fill="none" stroke="#000" stroke-width="0.04"/>`);
    labels.push(`<text x="${st.x + 0.5}" y="${f2(st.y + (up ? -0.12 : 1.38))}" font-size="0.34" text-anchor="middle" font-family="Georgia, serif" paint-order="stroke" stroke="#fff" stroke-width="0.12">${up ? '▲ up' : '▼ down'}</text>`);
  }
  const pad = 1.2;
  const vb = `${f2(x0 - pad)} ${f2(y0 - pad)} ${f2(x1 - x0 + 2 * pad)} ${f2(y1 - y0 + 2 * pad)}`;
  const defs = `<defs><pattern id="bRoom${s + 1}" width="0.4" height="0.4" patternUnits="userSpaceOnUse" patternTransform="rotate(45)"><path d="M0 0.2h0.4" stroke="#000" stroke-width="0.03"/></pattern><pattern id="bYard${s + 1}" width="0.5" height="0.5" patternUnits="userSpaceOnUse"><circle cx="0.25" cy="0.25" r="0.035" fill="#000"/></pattern></defs>`;
  // Five feet a square: a scale bar of four squares.
  const bar = `<g><line x1="${f2(x0)}" y1="${f2(y1 + 0.7)}" x2="${f2(x0 + 4)}" y2="${f2(y1 + 0.7)}" stroke="#000" stroke-width="0.06"/>${[0, 1, 2, 3, 4].map((i) => `<line x1="${f2(x0 + i)}" y1="${f2(y1 + 0.55)}" x2="${f2(x0 + i)}" y2="${f2(y1 + 0.85)}" stroke="#000" stroke-width="0.04"/>`).join('')}<text x="${f2(x0 + 4.2)}" y="${f2(y1 + 0.82)}" font-size="0.36" font-family="Georgia, serif">20 ft</text></g>`;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${vb}" width="${width}" height="${height}" preserveAspectRatio="xMidYMid meet" role="img">${defs}<rect x="${f2(x0 - pad)}" y="${f2(y0 - pad)}" width="${f2(x1 - x0 + 2 * pad)}" height="${f2(y1 - y0 + 2 * pad)}" fill="#fff"/>${out.join('')}${labels.join('')}${bar}</svg>`;
}
