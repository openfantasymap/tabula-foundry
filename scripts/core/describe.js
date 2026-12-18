// Log entries in words, for the Table tab's history and the chat cards. Pure logic: the words
// come from `t(key, data)` (Foundry's i18n in the module, a stub in the tests).

const signed = (n) => (n > 0 ? `+${n}` : `${n}`);
const seatsOf = (e) => (e.to || []).filter((x) => x.startsWith('seat:')).map((x) => x.slice(5));

/**
 * `names`: { seat(s) → "Isra (ana)", character(cid) → "Isra", slot(id) → "Stress", master → "the GM" }.
 */
export function effectText(x, names, t) {
  switch (x.op) {
    case 'adjust': return `${names.slot(x.field)} ${signed(x.delta)}`;
    case 'set': return `${names.slot(x.field)} = ${x.value}`;
    case 'item.add': return `+${x.item.qty > 1 ? `${x.item.qty} ` : ''}${x.item.name || x.item.id}`;
    case 'item.remove': return `−${x.item.qty > 1 ? `${x.item.qty} ` : ''}${x.item.name || x.item.id}`;
    case 'condition.add': return t('Msg.CondOn', { name: names.slot(`conditions.${x.condition}`) });
    case 'condition.remove': return t('Msg.CondOff', { name: names.slot(`conditions.${x.condition}`) });
    case 'track': return `${x.track} ${signed(x.delta)}`;
    case 'clock': return `${x.label || x.clock} ${signed(x.ticks)}`;
    case 'note': return x.text || '';
    default: return x.op;
  }
}

export function quantities(items) {
  return (items || []).map((q) => (q.kind === 'currency' ? `${q.qty} ${q.name || q.id}` : `${q.qty > 1 ? `${q.qty} ` : ''}${q.name || q.id}`)).join(', ');
}

/** Who sent an entry, in words. */
export function whoOf(e, names, t) {
  if (e.from?.role === 'master') return names.master;
  if (e.from?.seat) return names.seat(e.from.seat);
  if (e.from?.role === 'aotm') return t('Msg.TheTable');
  if (e.from?.role === 'app') return e.from.app || t('Msg.AnApp');
  return e.from?.user || '';
}

/**
 * An entry as a line: { icon (Font Awesome), who, text, detail? }, or null for what the history
 * does not show (keys, receipts, stubs).
 */
export function describeEntry(e, names, t, byId = null) {
  if (!e || e.redacted) return null;
  const b = e.body || {};
  const who = whoOf(e, names, t);
  const to = (cid) => (cid ? ` → ${names.character(cid)}` : '');
  const line = (icon, text, detail) => ({ icon, who, text, ...(detail ? { detail } : {}) });
  switch (e.type) {
    case 'event.raise': {
      const text = (b.effects || []).map((x) => effectText(x, names, t)).join(', ') || Object.entries(b.tracks || {}).map(([k, d]) => `${k} ${signed(d)}`).join(', ') || b.event;
      if (e.mode === 'propose') return line('fa-solid fa-circle-question', t('Msg.Asks', { what: text }), b.text);
      return line('fa-solid fa-sliders', `${text}${to(b.target?.character)}`, b.text);
    }
    case 'resource.transfer': {
      const ends = (x) => (x?.character ? names.character(x.character) : x?.holding ? x.holding : x?.party ? t('Msg.TheParty') : '?');
      return line('fa-solid fa-right-left', t('Msg.Transfer', { what: quantities(b.items), from: ends(b.from), to: ends(b.to) }), b.reason);
    }
    case 'roll.request': {
      const whom = b.seats?.length ? b.seats.map((s) => names.seat(s)).join(', ') : t('Msg.Everyone');
      const dc = b.dc !== undefined ? ` (${t('Msg.Dc', { n: b.dc })})` : b.difficulty !== undefined ? ` (${t('Msg.Difficulty', { n: b.difficulty })})` : '';
      return line('fa-solid fa-dice-d20', `${t('Msg.RollOf', { name: b.check?.label || names.slot(b.check?.slot) })}${dc} → ${whom}`, b.text);
    }
    case 'roll.result': {
      const r = b.roll || {};
      const l = line('fa-solid fa-dice', `${b.check?.label || names.slot(b.check?.slot)}: ${b.total ?? r.value ?? ''}${b.outcome ? ` (${b.outcome})` : ''}`, `${r.dice || ''} [${(r.results || []).join(', ')}]`);
      return { ...l, who: b.seat ? names.seat(b.seat) : who };
    }
    case 'handout.send':
      return line(b.sealed ? 'fa-solid fa-envelope' : 'fa-solid fa-scroll', t(b.sealed ? 'Msg.HandoutSealed' : 'Msg.Handout', { name: b.title || '', to: seatsOf(e).map((s) => names.seat(s)).join(', ') }));
    case 'handout.reveal': return line('fa-solid fa-envelope-open', t('Msg.Revealed'));
    case 'chat.message': return line(b.re ? 'fa-solid fa-flag' : 'fa-solid fa-comment', b.text);
    case 'accept': {
      const p = byId?.get(b.ref);
      const what = p ? describeEntry(p, names, t)?.text?.replace(/^.*?: /, '') : '';
      return line('fa-solid fa-circle-check', p?.from?.seat ? t('Msg.AcceptedOf', { name: names.seat(p.from.seat), what }) : t('Msg.Accepted', { what }));
    }
    case 'reject': {
      const p = byId?.get(b.ref);
      if (b.code === 'withdrawn') return line('fa-solid fa-rotate-left', t('Msg.Withdrew'));
      return line('fa-solid fa-circle-xmark', p?.from?.seat ? t('Msg.RefusedOf', { name: names.seat(p.from.seat) }) : t('Msg.Refused'), b.why);
    }
    case 'party.sync':
      return { ...line('fa-solid fa-people-group', ''), who: '', text: t('Msg.AtTable', { names: (b.seats || []).map((s) => s.character?.name || s.user).join(', ') || t('Msg.NobodyYet') }) };
    case 'character.patch': return line('fa-solid fa-pen', t('Msg.SheetUpdated') + to(b.character), b.reason);
    case 'time.advance':
      return line('fa-solid fa-hourglass-half', t('Msg.TimePasses', { what: (b.by || []).map((x) => `${x.n} ${x.unit}`).join(', ') }), b.reason);
    case 'holding.report': return line('fa-solid fa-chess-rook', t('Msg.HoldingReport', { name: names.holding ? names.holding(b.holding) : b.holding, tick: b.tick }), (b.notes || []).slice(-3).join(' · '));
    case 'holding.order': {
      const what = `${names.holding ? names.holding(b.holding) : b.holding}: ${names.order ? names.order(b) : b.order?.op}`;
      return line('fa-solid fa-chess-rook', e.mode === 'propose' ? t('Msg.Asks', { what }) : t('Msg.HoldingOrder', { what }));
    }
    case 'holding.attach': return line('fa-solid fa-chess-rook', t('Msg.HoldingAttached', { name: b.holding?.name || b.holding?.id }));
    case 'downtime.declare': return line('fa-solid fa-mug-hot', t(e.mode === 'propose' ? 'Msg.DeclareAsk' : 'Msg.Declare', { what: b.label || b.activity }), b.text);
    case 'downtime.resolve': return line('fa-solid fa-mug-hot', t('Msg.Resolved', { what: b.outcome || '' }), b.text);
    case 'session.start': return line('fa-solid fa-play', t('Msg.SessionStart', { n: b.number }));
    case 'session.end': return line('fa-solid fa-stop', t('Msg.SessionEnd', { n: b.number }), b.summary);
    default: return null;
  }
}

/** The state of a committed entry for one seat (or the master's own receipts): sent, seen, applied, refused, disputed. */
export function receiptState(receipts, id, by) {
  return receipts.get(id)?.get(by) || null;
}
