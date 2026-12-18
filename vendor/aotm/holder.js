// Vendored from openfantasymap/charsheet src/app/live/holder.ts at de44595 (tools/vendor.mjs: types erased). GPL-3.0-or-later.
const SHEET_OPS = ['adjust', 'set', 'item.add', 'item.remove', 'condition.add', 'condition.remove'];
/** The last entry of party `pid` that a saved sheet reflects (0: none). */
export function stampOf(sheet, pid) {
    const s = sheet?._tabula?.[pid]?.seq;
    return typeof s === 'number' && s >= 0 ? s : 0;
}
export function withStamp(sheet, pid, seq) {
    return { ...sheet, _tabula: { ...(sheet?._tabula || {}), [pid]: { seq } } };
}
/** The entry whose effects an entry carries: the proposal an accept takes, or itself. */
export function decided(e, byId) {
    if (e.type === 'accept')
        return byId.get(e.body?.ref) || null;
    return e.mode === 'commit' ? e : null;
}
/** The effects on character `cid` that an entry (committed, or accepted) makes. */
export function effectsOn(e, cid, byId) {
    const d = decided(e, byId);
    if (!d || d.redacted)
        return [];
    const b = d.body || {};
    switch (d.type) {
        case 'event.raise':
        case 'downtime.resolve':
            return (b.effects || []).filter((x) => SHEET_OPS.includes(x.op) && x.target?.character === cid);
        case 'resource.transfer': {
            const out = [];
            const sides = [[b.to, 1], [b.from, -1]];
            for (const [end, sign] of sides) {
                if (end?.character !== cid)
                    continue;
                for (const q of b.items || []) {
                    if (q.kind === 'currency')
                        out.push({ op: 'adjust', target: { character: cid }, field: `currencies.${q.id}`, delta: sign * q.qty });
                    else if (q.kind === 'item')
                        out.push({ op: sign > 0 ? 'item.add' : 'item.remove', target: { character: cid }, item: q });
                }
            }
            return out;
        }
        default:
            return [];
    }
}
/**
 * Applies to `sheet` every entry after its stamp that changes character `cid`, in log order.
 * `entries` are the log's sequenced entries (stubs allowed), `byId` every full entry by id.
 */
export function applyEntries(book, sheet, cid, pid, entries, byId) {
    let cur = sheet;
    let stamp = stampOf(sheet, pid);
    let changed = false;
    const applied = [];
    const refused = [];
    for (const e of entries) {
        if (typeof e.seq !== 'number' || e.seq <= stamp)
            continue;
        stamp = e.seq;
        if (e.redacted)
            continue;
        const fx = effectsOn(e, cid, byId);
        if (!fx.length)
            continue;
        const ids = e.type === 'accept' ? [e.id, e.body.ref] : [e.id];
        try {
            cur = book.apply(cur, fx, e.id).sheet;
            changed = true;
            applied.push(...ids);
        }
        catch (err) {
            refused.push(...ids.map((id) => ({ id, why: String(err?.message || err).slice(0, 300) })));
        }
    }
    if (changed)
        cur = withStamp(cur, pid, stamp);
    return { sheet: cur, changed, stamp, applied, refused };
}
