// Words for what the engine logs: one sentence per log line, in the current language. Shared by
// the game's log, its toasts and the printable sheet, so they always say the same thing.
import { t, tr, num, getLang } from './i18n.js';
import { crewLine } from './crewtext.js';

const L = (en, it) => (getLang() === 'it' ? it : en);

export const resName = (ctx, id) => (id === 'Coin' ? t('coin') : tr(ctx.cat.resources[id]) || id.replace(/^Bastion\.(Stock\.)?/, ''));
export const facName = (ctx, type) => tr(ctx.cat.facilities[type]) || type;
export const sizeName = (ctx, id) => tr(ctx.sys?.sizes.find((z) => z.id === id)) || id;
export const creatureName = (ctx, id) => tr(ctx.cat.creatures[id]) || id;
export const defenderName = (ctx, kind) => tr(ctx.cat.defenders[kind]) || creatureName(ctx, ctx.cat.defenders[kind]?.creature);
const amount = (ctx, res, n) => `${n > 0 ? '+' : ''}${num(n)} ${res === 'Coin' ? (ctx.crew ? L('coin', 'monete') : t('gp')) : resName(ctx, res).toLowerCase()}`;
const charName = (state, id) => (id === 'dm' ? t('dm') : state.characters.find((c) => c.id === id)?.name || id);

const KIND_EN = { room: 'room', tower: 'tower', yard: 'yard' };
const KIND_IT = { room: 'Stanza', tower: 'Torre', yard: 'Cortile' };
const OPEN_EN = { door: 'door', arch: 'arch', window: 'window', gate: 'gate' };
const OPEN_IT = { door: 'Porta', arch: 'Arco', window: 'Finestra', gate: 'Portone' };

/** A sentence for a log line. */
export function lineText(l, state, ctx) {
  switch (l.t) {
    case 'founded': return L(`${l.name} is founded.`, `Viene fondato ${l.name}.`);
    case 'laid': return L(`Land laid (${num(l.cost)} gp).`, `Terra posata (${num(l.cost)} mo).`);
    case 'dug': return L(`Dug below (${num(l.cost)} gp).`, `Scavato sottoterra (${num(l.cost)} mo).`);
    case 'build': if (l.fit) return `${lineText({ ...l, fit: undefined }, state, ctx)} ${L(`(Its room is small: it needs ${l.fit.need} squares and has ${l.fit.have}.)`, `(La sua stanza è piccola: servono ${l.fit.need} quadretti, ne ha ${l.fit.have}.)`)}`;
      return l.days ? L(`Building a ${facName(ctx, l.type)}: ${l.days} days.`, `Si costruisce: ${facName(ctx, l.type)}, ${l.days} giorni.`) : L(`${facName(ctx, l.type)} built.`, `${facName(ctx, l.type)}: costruita.`);
    case 'built': return L(`${facName(ctx, l.type)} finished.`, `${facName(ctx, l.type)}: finita.`);
    case 'enlarge': return l.size ? L(`Enlarging the ${facName(ctx, l.type)} to ${sizeName(ctx, l.size)}${l.days ? `: ${l.days} days` : ''}.`, `Si amplia: ${facName(ctx, l.type)}, a ${sizeName(ctx, l.size)}${l.days ? `, ${l.days} giorni` : ''}.`) : L(`Enlarging the ${facName(ctx, l.type)}.`, `Si amplia: ${facName(ctx, l.type)}.`);
    case 'enlarged': return l.size ? L(`${facName(ctx, l.type)} enlarged: ${sizeName(ctx, l.size)}.`, `${facName(ctx, l.type)} ampliata: ${sizeName(ctx, l.size)}.`) : L(`${facName(ctx, l.type)} enlarged (area ${l.area}).`, `${facName(ctx, l.type)} ampliata (area ${l.area}).`);
    case 'demolished': return L(`${facName(ctx, l.type)} pulled down.`, `${facName(ctx, l.type)} demolita.`);
    case 'order': {
      const o = ctx.cat.facilities[l.type]?.orders[l.order];
      const x = l.option && o?.outcomes?.find((y) => y.id === l.option);
      const more = x ? ` (${tr(x)}${l.days ? L(`, ${l.days} days`, `, ${l.days} giorni`) : ''})` : l.days ? L(` (${l.days} days)`, ` (${l.days} giorni)`) : '';
      return o ? `${facName(ctx, l.type)}: ${tr(o)}${more}.` : L(`${facName(ctx, l.type)} left idle.`, `${facName(ctx, l.type)} lasciata inattiva.`);
    }
    case 'orderDone': {
      const o = ctx.cat.facilities[l.type]?.orders[l.order];
      const got = Object.entries(l.got || {}).filter(([, n]) => n).map(([r, n]) => amount(ctx, r, n)).join(', ');
      const check = l.roll !== undefined ? L(` Check: ${l.roll} against ${l.dc}, ${l.ok ? 'made it' : 'missed'}.`, ` Prova: ${l.roll} contro ${l.dc}, ${l.ok ? 'riuscita' : 'fallita'}.`) : '';
      return `${L('Done', 'Fatto')}: ${facName(ctx, l.type)}, ${tr(o) || l.order}${l.label ? ` (${tr(l, 'label')})` : ''}.${check}${got ? ` ${got}.` : ''}`;
    }
    case 'orderStopped': return L(`${facName(ctx, l.type)} stops: the order cannot be paid again.`, `${facName(ctx, l.type)} si ferma: l’ordine non si può pagare di nuovo.`);
    case 'tableRoll': return `${tr(l, 'name')}: ${l.dice} → ${l.roll}${l.label ? `: ${tr(l, 'label')}` : L(': no row', ': nessuna riga')}.${l.text && tr(l, 'text') ? ` ${tr(l, 'text')}` : ''}`;
    case 'bookAttack': {
      const mods = (l.mods || []).map((m) => `${facName(ctx, m.facility)} ${m.dice > 0 ? '+' : ''}${m.dice}`).join(', ');
      return `${tr(l, 'label')}! ${L(`${l.n} d${l.sides}${mods ? ` (${mods})` : ''}: ${l.faces.join(', ') || 'none'}`, `${l.n} d${l.sides}${mods ? ` (${mods})` : ''}: ${l.faces.join(', ') || 'nessuno'}`)}. ${l.undefended ? L('No defenders: the attackers get in.', 'Nessun difensore: gli assalitori entrano.') : L(`${l.hits} show ${l.lose_on.join(' or ')}: ${l.lost} defender${l.lost === 1 ? '' : 's'} lost.`, `${l.hits} mostrano ${l.lose_on.join(' o ')}: ${l.lost} difensor${l.lost === 1 ? 'e perso' : 'i persi'}.`)}`;
    }
    case 'levelled': return L(`${charName(state, l.id)} is now level ${l.level}.`, `${charName(state, l.id)} ora è di livello ${l.level}.`);
    case 'hired': return L(`Hired a ${l.role === 'skilled' ? 'skilled' : 'untrained'} hireling at the ${facName(ctx, l.type)}.`, `Assunto un salariato ${l.role === 'skilled' ? 'qualificato' : 'non qualificato'}: ${facName(ctx, l.type)}.`);
    case 'assigned': return L('A hireling moved.', 'Un salariato si è spostato.');
    case 'dismissed': return L('A hireling dismissed.', 'Un salariato congedato.');
    case 'recruited': return L(`${defenderName(ctx, l.kind)} hired to defend the bastion.`, `${defenderName(ctx, l.kind)} assunto a difesa del bastione.`);
    case 'released': return L(`${defenderName(ctx, l.kind)} released.`, `${defenderName(ctx, l.kind)} congedato.`);
    case 'repair': return L(`Repairing the ${facName(ctx, l.type)}.`, `Si ripara: ${facName(ctx, l.type)}.`);
    case 'repaired': return L(`${facName(ctx, l.type)} repaired.`, `${facName(ctx, l.type)} riparata.`);
    case 'took': return L(`${charName(state, l.to)} takes ${l.qty} × ${tr(ctx.cat.items[l.item])} (${num(l.value)} gp).`, `${charName(state, l.to)} prende ${l.qty} × ${tr(ctx.cat.items[l.item])} (${num(l.value)} mo).`);
    case 'deposit': return L(`${charName(state, l.by)} pays ${num(l.n)} gp into the treasury.`, `${charName(state, l.by)} versa ${num(l.n)} mo nel tesoro.`);
    case 'advanced': return ctx.crew ? L('The Dungeon Master ends downtime.', 'Il Master chiude la pausa.') : L(`${l.days} days pass.`, `Passano ${l.days} giorni.`);
    case 'settings': return L('The rules’ settings changed.', 'Cambiate le impostazioni delle regole.');
    case 'adjusted': return L(`The DM: ${amount(ctx, l.res, l.n)}${l.note ? ` (${l.note})` : ''}.`, `Il Master: ${amount(ctx, l.res, l.n)}${l.note ? ` (${l.note})` : ''}.`);
    case 'joinedParty': return L(`${l.name} joins the party.`, `${l.name} si unisce al gruppo.`);
    case 'leftParty': return L('A character leaves the party.', 'Un personaggio lascia il gruppo.');
    case 'given': return L(`${facName(ctx, l.type)} now belongs to ${l.owner ? charName(state, l.owner) : t('nobody')}.`, `${facName(ctx, l.type)} ora è di ${l.owner ? charName(state, l.owner) : t('nobody')}.`);
    case 'renamed': return L(`The bastion is now called ${l.name}.`, `Il bastione ora si chiama ${l.name}.`);
    case 'located': return L(`Placed in the world: ${[l.place, l.world].filter(Boolean).join(', ') || '—'}.`, `Collocato nel mondo: ${[l.place, l.world].filter(Boolean).join(', ') || '—'}.`);
    case 'event': return `${tr(l, 'label')}. ${tr(l, 'text')}`.trim();
    case 'quiet': return t('quiet');
    case 'delta': return amount(ctx, l.res, l.n);
    case 'asked': return L('A choice waits (Time tab).', 'Una scelta attende (scheda Tempo).');
    case 'answered': return L(`${l.auto ? 'Nobody answered: ' : 'Chosen: '}${tr(l, 'label')}.`, `${l.auto ? 'Nessuno ha risposto: ' : 'Scelto: '}${tr(l, 'label')}.`);
    case 'attacksOff': return L(`(${tr(l, 'label')} would have come, but attacks are switched off.)`, `(${tr(l, 'label')} sarebbe arrivato, ma gli attacchi sono spenti.)`);
    case 'attack': return attackText(l, ctx);
    case 'attackFizzled': return L('The raiders never came.', 'I predoni non sono arrivati.');
    case 'damaged': return L(`${facName(ctx, l.type)} damaged: it stops until repaired.`, `${facName(ctx, l.type)} danneggiata: si ferma finché non è riparata.`);
    case 'left': return L(`A${l.role === 'untrained' ? 'n untrained' : ' skilled'} hireling walked out${l.why === 'unhappy' ? ' (unpaid, unfed or unhappy)' : ''}.`, `Un salariato ${l.role === 'untrained' ? 'non qualificato' : 'qualificato'} se n’è andato${l.why === 'unhappy' ? ' (non pagato, affamato o scontento)' : ''}.`);
    case 'joined': return L(`${l.n} ${l.role} hireling${l.n > 1 ? 's' : ''} join (give them a place to work).`, `Arrivano ${l.n} salariati (dai loro un posto di lavoro).`);
    case 'defendersLost': return L(`${l.n} defender${l.n > 1 ? 's' : ''} fell.`, `${l.n} difensor${l.n > 1 ? 'i caduti' : 'e caduto'}.`);
    case 'defendersJoined': return L(`${l.n} × ${defenderName(ctx, l.kind)} join the defenders${l.turnedAway ? ` (${l.turnedAway} turned away: no room)` : ''}.`, `${l.n} × ${defenderName(ctx, l.kind)} si uniscono ai difensori${l.turnedAway ? ` (${l.turnedAway} respinti: niente posto)` : ''}.`);
    case 'modifier': return L(`${l.facility ? facName(ctx, l.facility) : 'Everything'} works at ×${num(l.factor, 2)} for ${l.turns} turn${l.turns > 1 ? 's' : ''}.`, `${l.facility ? facName(ctx, l.facility) : 'Tutto'} lavora a ×${num(l.factor, 2)} per ${l.turns} turn${l.turns > 1 ? 'i' : 'o'}.`);
    case 'modifierEnds': return L('A bad spell is over.', 'Un brutto periodo è finito.');
    case 'plundered': return L(`Carried off: ${Object.entries(l.taken).map(([r, n]) => amount(ctx, r, -n)).join(', ') || 'nothing'}${l.vault ? ' (the vault kept most of the coin)' : ''}.`, `Portato via: ${Object.entries(l.taken).map(([r, n]) => amount(ctx, r, -n)).join(', ') || 'niente'}${l.vault ? ' (il caveau ha salvato quasi tutte le monete)' : ''}.`);
    case 'captives': return L(`${l.n} raider${l.n > 1 ? 's' : ''} taken to the prison.`, `${l.n} predon${l.n > 1 ? 'i portati' : 'e portato'} in prigione.`);
    case 'captivesFreed': return L(`${l.n} raider${l.n > 1 ? 's' : ''} taken and let go: there is no prison.`, `${l.n} predon${l.n > 1 ? 'i catturati e liberati' : 'e catturato e liberato'}: non c’è una prigione.`);
    case 'foretold': return L(`Foretold for next turn: ${tr(l, 'label')}.`, `Previsto per il prossimo turno: ${tr(l, 'label')}.`);
    case 'rumour': return L(`Rumour: ${tr(l, 'text')}`, `Voce: ${tr(l, 'text')}`);
    case 'note': return tr(l, 'text');
    case 'spoiled': return L(`${num(l.n)} ${resName(ctx, l.res).toLowerCase()} spoiled: the stores hold ${num(l.cap)} (build storerooms).`, `${num(l.n)} di ${resName(ctx, l.res).toLowerCase()} andati a male: i magazzini tengono ${num(l.cap)} (costruisci magazzini).`);
    case 'trained': return L('A Guard trained into a Scout.', 'Una Guardia è diventata Esploratore.');
    case 'turns': return '';
    // One building: the blueprint.
    case 'planned': return L(`A ${KIND_EN[l.kind] || 'room'} drawn on the plan (${l.n} squares).`, `${KIND_IT[l.kind] || 'Stanza'} disegnata sulla pianta (${l.n} quadretti).`);
    case 'reshaped': return L(`A room redrawn (${l.n} squares).`, `Una stanza ridisegnata (${l.n} quadretti).`);
    case 'unplanned': return L('A room taken off the plan.', 'Una stanza tolta dalla pianta.');
    case 'opening': return l.t2 ? L(`A ${OPEN_EN[l.t2] || l.t2} drawn on the plan.`, `${OPEN_IT[l.t2] || l.t2} disegnata sulla pianta.`) : L('An opening walled up.', 'Un’apertura murata.');
    case 'stairs': return l.on ? L('Stairs drawn on the plan.', 'Scale disegnate sulla pianta.') : L('Stairs taken off the plan.', 'Scale tolte dalla pianta.');
    case 'styled': {
      const en = { stone: 'stone keep', timber: 'timber hall', dwarven: 'dwarven hold', elven: 'elven spire', desert: 'desert fort' };
      const it = { stone: 'mastio di pietra', timber: 'sala di legno', dwarven: 'rocca nanica', elven: 'guglia elfica', desert: 'forte del deserto' };
      const room = l.rid && state.plan?.rooms[l.rid];
      const what = room ? L(`${room.name || `room ${room.id}`}’s wing`, `L’ala di ${room.name || `stanza ${room.id}`}`) : L('The building', 'L’edificio');
      const to = l.style ? L(en[l.style] || l.style, it[l.style] || l.style) : L('the building’s own', 'quello dell’edificio');
      return l.from ? L(`${what}: from ${en[l.from] || l.from} to ${to}.`, `${what}: da ${it[l.from] || l.from} a ${to}.`) : L(`${what}: now ${to}.`, `${what}: ora ${to}.`);
    }
    case 'imported': return L(`A plan imported (${l.rooms} rooms).`, `Pianta importata (${l.rooms} stanze).`);
    case 'pruned': return L(`${l.open + l.stairs} opening(s) or stairs no longer had a wall or room and went.`, `${l.open + l.stairs} aperture o scale non avevano più un muro o una stanza e sono sparite.`);
    case 'raise': return l.days ? L(`Raising a ${KIND_EN[l.kind] || 'room'} (${l.n} squares): ${l.days} days.`, `Si costruisce: ${(KIND_IT[l.kind] || 'stanza').toLowerCase()} (${l.n} quadretti), ${l.days} giorni.`) : L(`A ${KIND_EN[l.kind] || 'room'} built (${l.n} squares).`, `${KIND_IT[l.kind] || 'Stanza'} costruita (${l.n} quadretti).`);
    case 'raised': return L(`A ${KIND_EN[l.kind] || 'room'} finished.`, `${KIND_IT[l.kind] || 'Stanza'} finita.`);
  }
  // A crew's lines (js/crew.js).
  if (l.t.startsWith('crew')) return crewLine(l, state, ctx) ?? l.t;
  return l.t;
}

/** An attack, with its whole sum: foes, defence by part, the die, the ratio, the outcome. */
export function attackText(l, ctx) {
  const foes = l.foes.map((f) => `${f.n} × ${creatureName(ctx, f.creature)} (${num(f.threat)} ${L('each', 'l’uno')})`).join(', ');
  const parts = l.defense.parts.map((p) => {
    if (p.what === 'defenders') return `${p.count ? `${p.count} × ` : ''}${defenderName(ctx, p.kind)} = ${num(p.n)}`;
    if (p.what === 'facility') return `${facName(ctx, p.type)} ${num(p.n)}`;
    if (p.what === 'land') return L(`${p.tiles} village tiles ${num(p.n)}`, `${p.tiles} caselle di villaggio ${num(p.n)}`);
    return num(p.n);
  }).join(' + ');
  const fortuneNote = L('a d6 of fortune', 'un d6 di sorte');
  const factors = l.defense.factors.map((f) => `${L({ drilled: 'drilled', armed: 'armed', warned: 'warned' }[f.what], { drilled: 'addestrati', armed: 'armati', warned: 'avvisati' }[f.what])} ×${num(f.k, 2)}`).join(', ');
  const allies = l.allies.length ? `; ${t('allies', { n: l.allies.reduce((a, b) => a + b, 0) })}` : '';
  const scale = L('(1.5 or more: routed; 1: held; 0.6: breached; less: sacked)', '(1,5 o più: messi in fuga; 1: respinti; 0,6: breccia; meno: saccheggio)');
  return `${tr(l, 'label')}! ${t('attackSum', { n: num(l.A) })}: ${foes}. ${t('defenceSum', { n: num(l.defense.total) })}: ${parts || '0'}${factors ? ` (${factors})` : ''}${allies}; ${t('fortune', { d: l.die, s: 6, k: num(l.luck, 2) })} → ${num(l.D)}. ${t('ratioLine', { r: num(l.ratio, 2) })} ${scale}: ${tr(l, 'outcomeLabel')}. ${tr(l, 'outcomeText')}`;
}

export { charName, amount };
