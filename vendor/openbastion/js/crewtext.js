// Words for a crew's log lines (js/crew.js), in English and Italian: one sentence each, with the
// dice and every part of a sum, so the log says where each number came from. Shared by the log,
// the toasts and the printed sheet.
import { tr, num, getLang } from './i18n.js';

const L = (en, it) => (getLang() === 'it' ? it : en);
const w = (x) => (x ? (getLang() === 'it' ? x.it || x.en : x.en) || '' : '');
const who = (state, id) => (id === 'dm' ? L('the Dungeon Master', 'il Master') : state.characters.find((c) => c.id === id)?.name || id);
const faces = (l) => (l.faces?.length ? `[${l.faces.join(', ')}]${l.dice === 0 ? L(' (no dice: the lowest of two)', ' (nessun dado: il più basso di due)') : ''}` : '');
const sign = (n) => (n > 0 ? `+${num(n)}` : num(n));
const coins = (n) => `${num(n)} ${L(Math.abs(n) === 1 ? 'coin' : 'coin', Math.abs(n) === 1 ? 'moneta' : 'monete')}`;

export const LEVEL_EN = { poor: '1-3, a bad result', partial: '4/5, a mixed result', full: '6, a good result', critical: 'a critical' };
export const LEVEL_IT = { poor: '1-3, un risultato cattivo', partial: '4/5, un risultato misto', full: '6, un buon risultato', critical: 'un critico' };
export const levelText = (lv) => L(LEVEL_EN[lv] || lv, LEVEL_IT[lv] || lv);
export const TRACK_WORDS = { insight: ['insight', 'intuito'], prowess: ['prowess', 'prestanza'], resolve: ['resolve', 'risolutezza'], playbook: ['playbook', 'libretto'] };
export const trackName = (k) => L(...(TRACK_WORDS[k] || [k, k]));
export const TRAUMA_WORDS = { cold: ['Cold', 'Freddo'], haunted: ['Haunted', 'Tormentato'], obsessed: ['Obsessed', 'Ossessionato'], paranoid: ['Paranoid', 'Paranoico'], reckless: ['Reckless', 'Avventato'], soft: ['Soft', 'Tenero'], unstable: ['Unstable', 'Instabile'], vicious: ['Vicious', 'Crudele'] };
export const traumaName = (k) => L(...(TRAUMA_WORDS[k] || [k, k]));
export const HARM_WORDS = ['', ['lesser', 'lieve'], ['moderate', 'moderato'], ['severe', 'grave'], ['fatal', 'fatale']];
export const harmName = (n) => L(...(HARM_WORDS[n] || ['?', '?']));
export const COHORT_HARM = ['', ['weakened', 'indebolita'], ['impaired', 'menomata'], ['broken', 'a pezzi'], ['dead', 'distrutta']];
export const cohortHarm = (n) => (n ? L(...COHORT_HARM[n]) : L('fit', 'in forma'));
export const OVER_WORDS = { trouble: ['Attract trouble: another entanglement', 'Attirare guai: un altro intralcio'], brag: ['Brag about it: +2 heat', 'Vantarsene: +2 calore'], lost: ['Lost: gone until after the next score (comes back healed)', 'Perso: sparisce fino a dopo il prossimo colpo (torna guarito)'], tapped: ['Tapped: the purveyor cuts them off (find another)', 'Tagliato fuori: chi procura il vizio chiude (trovatene un altro)'] };
export const overName = (k) => L(...(OVER_WORDS[k] || [k, k]));
const PART_EN = { score: 'a score', target: 'the target’s Tier', quiet: 'kept quiet: no rep', claim: '', take: 'the take', tithe: 'a tithe', exposure: 'exposure', profile: 'a high-profile target', turf: 'hostile turf', war: 'at war', killing: 'killing', extra: 'more', tier: 'Tier', action: 'action', quality: 'quality', lowest: 'lowest attribute', help: 'a friend helps', push: 'pushed (2 stress)', room: '', again: 'the same asset again', tough: 'toughing it out', scale: 'scale', gang: 'a gang', secure: '', quarters: '', hidden: '', weak: 'a weak hold' };
const PART_IT = { score: 'un colpo', target: 'il Rango del bersaglio', quiet: 'in silenzio: niente reputazione', claim: '', take: 'il bottino', tithe: 'una decima', exposure: 'esposizione', profile: 'un bersaglio di spicco', turf: 'territorio ostile', war: 'in guerra', killing: 'uccisioni', extra: 'altro', tier: 'Rango', action: 'azione', quality: 'qualità', lowest: 'attributo più basso', help: 'aiuta un amico', push: 'sforzo (2 stress)', room: '', again: 'la stessa risorsa di nuovo', tough: 'stringere i denti', scale: 'scala', gang: 'una gang', secure: '', quarters: '', hidden: '', weak: 'presa debole' };

/** A part of a sum: what it is and its number. */
export function partText(p, ctx) {
  let what = L(PART_EN[p.why] ?? p.why, PART_IT[p.why] ?? p.why);
  if (p.why === 'claim') what = tr(ctx.crew?.claims.find((c) => c.id === p.id)) || p.id;
  if (['room', 'secure', 'quarters', 'hidden'].includes(p.why)) what = tr(ctx.cat.facilities[p.id]) || p.id;
  return `${what} ${sign(p.n)}`;
}
const sum = (parts, ctx) => (parts || []).map((p) => partText(p, ctx)).join(', ');

/** A crew's log line, or null if it is not one. */
export function crewLine(l, state, ctx) {
  const pc = l.pc ? who(state, l.pc) : '';
  switch (l.t) {
    case 'crewScore': {
      const head = l.outcome === 'none' ? L('Downtime begins with no score.', 'Inizia una pausa senza un colpo.') : l.outcome === 'failure' ? L(`Score ${l.n} failed: no payoff.`, `Colpo ${l.n} fallito: niente bottino.`) : L(`Score ${l.n}: ${sign(l.rep)} rep (${sum(l.parts.rep, ctx)}), ${sign(l.coin)} coin (${sum(l.parts.coin, ctx)}).`, `Colpo ${l.n}: ${sign(l.rep)} reputazione (${sum(l.parts.rep, ctx)}), ${sign(l.coin)} monete (${sum(l.parts.coin, ctx)}).`);
      return `${head}${l.repFull ? L(' The rep track is full: develop the crew (Crew tab) to earn more.', ' La traccia della reputazione è piena: fate crescere la banda (scheda Banda) per guadagnarne ancora.') : ''}`;
    }
    case 'crewHeat': return L(`Heat ${sign(l.n)} (${sum(l.parts, ctx) || '0'}): now ${num(l.heat)}.`, `Calore ${sign(l.n)} (${sum(l.parts, ctx) || '0'}): ora ${num(l.heat)}.`);
    case 'crewWanted': return L(`The heat track is full: wanted level ${l.wanted}, heat back to ${num(l.heat)}.`, `La traccia del calore è piena: livello di ricercati ${l.wanted}, calore di nuovo a ${num(l.heat)}.`);
    case 'crewHold': return l.hold ? L('The rep track filled: the crew’s hold is strong again (rep back to 0).', 'La traccia della reputazione si è riempita: la presa della banda torna salda (reputazione a 0).') : L('The crew’s hold is weak now.', 'Ora la presa della banda è debole.');
    case 'crewTier': return L(`The crew grows to Tier ${l.tier} (${coins(l.coin)}): rep back to 0, hold weak.`, `La banda sale al Rango ${l.tier} (${coins(l.coin)}): reputazione a 0, presa debole.`);
    case 'crewTierLost': return L(`With a weak hold lost, the crew drops to Tier ${l.tier}.`, `Persa una presa già debole, la banda scende al Rango ${l.tier}.`);
    case 'crewLairThreat': return L('Tier 0 with a weak hold, and it slips again: the lair is under threat.', 'Rango 0 con una presa debole, e scivola ancora: il covo è minacciato.');
    case 'crewAdvance': return L(`The crew advances: ${l.boxes} upgrade boxes to spend, and ${coins(l.stash)} into each scoundrel’s stash (the profits).`, `La banda avanza: ${l.boxes} caselle di miglioria da spendere, e ${coins(l.stash)} nella riserva di ogni canaglia (i profitti).`);
    case 'crewXp': return L(`Crew xp ${sign(l.n)}: ${num(l.xp)}.`, `PE della banda ${sign(l.n)}: ${num(l.xp)}.`);
    case 'crewVault': {
      const got = Object.entries(l.got || {}).map(([id, n]) => `${who(state, id)} ${n}`).join(', ');
      return L(`The lair keeps ${coins(l.cap)}: ${coins(l.n)} more ${got ? `go to the scoundrels (${got})` : 'are spent'}.`, `Il covo tiene ${coins(l.cap)}: altre ${coins(l.n)} ${got ? `vanno alle canaglie (${got})` : 'vengono spese'}.`);
    }
    case 'crewStash': return L(`${pc} puts ${coins(l.n)} in their stash (more than they can carry).`, `${pc} mette ${coins(l.n)} nella riserva (più di quante ne possa portare).`);
    case 'crewTrauma': return L(`${pc} marks the last stress box: trauma ${l.trauma} (choose a condition). Stress back to 0.`, `${pc} segna l’ultima casella di stress: trauma ${l.trauma} (scegliete una condizione). Stress di nuovo a 0.`);
    case 'crewRetire': return L(`${pc} has too much trauma to go on: retire them, or send them to take the fall.`, `${pc} ha troppi traumi per andare avanti: ritiratela, o mandatela a prendersi la colpa.`);
    case 'crewPhase': return l.phase === 'downtime' ? L(`Downtime after score ${l.n}: each scoundrel has their activities.`, `Pausa dopo il colpo ${l.n}: ogni canaglia ha le sue attività.`) : L('Downtime is over: back to free play.', 'La pausa è finita: si torna al gioco libero.');
    case 'crewEntangle': {
      const opts = (l.options || []).map((o) => w(o.name)).join(L(' or ', ' o '));
      const why = l.why === 'vice' ? L('Trouble follows a scoundrel’s vice. ', 'I guai seguono il vizio di una canaglia. ') : l.why === 'again' ? L('Another entanglement. ', 'Un altro intralcio. ') : '';
      return `${why}${L(`Entanglement: ${l.dice} ${l.dice === 1 ? 'die' : 'dice'} for the wanted level ${faces(l)} → ${l.result}, heat ${num(l.heat)}: ${opts || 'nothing'}.`, `Intralcio: ${l.dice} dad${l.dice === 1 ? 'o' : 'i'} per il livello di ricercati ${faces(l)} → ${l.result}, calore ${num(l.heat)}: ${opts || 'niente'}.`)}${(l.options || []).length > 1 ? L(' The Dungeon Master picks one (Crew tab).', ' Il Master ne sceglie uno (scheda Banda).') : ''}`;
    }
    case 'crewPicked': return L(`The Dungeon Master picks ${w(l.name)}.`, `Il Master sceglie ${w(l.name)}.`);
    case 'crewTrouble': return L(`${w(l.name)}${l.factionName ? ` (${w(l.factionName)})` : ''}: a choice waits (Crew tab).`, `${w(l.name)}${l.factionName ? ` (${w(l.factionName)})` : ''}: una scelta attende (scheda Banda).`);
    case 'crewAvoid': return L(`${w(l.name)}: no faction fits, so the crew avoids it.`, `${w(l.name)}: nessuna fazione corrisponde, e la banda lo evita.`);
    case 'crewChoice': return `${w(l.name)}: ${l.auto ? L('nobody chose, so ', 'nessuno ha scelto, quindi ') : ''}${w(l.label)}${l.faces ? L(`; fortune roll ${faces(l)}: ${levelText(l.level)}`, `; tiro di fortuna ${faces(l)}: ${levelText(l.level)}`) : ''}.`;
    case 'crewEffects': {
      const out = [];
      if (l.coin) out.push(L(`${sign(l.coin)} coin`, `${sign(l.coin)} monete`));
      if (l.rep) out.push(L(`${sign(l.rep)} rep`, `${sign(l.rep)} reputazione`));
      if (l.heat) out.push(L(`${sign(l.heat)} heat`, `${sign(l.heat)} calore`));
      if (l.wanted) out.push(L(`${sign(l.wanted)} wanted level`, `${sign(l.wanted)} livello di ricercati`));
      if (l.status) out.push(L(`${sign(l.status)} status with ${factionWords(state, ctx, l.faction)}`, `${sign(l.status)} rapporto con ${factionWords(state, ctx, l.faction)}`));
      if (l.war) out.push(L(`war with ${factionWords(state, ctx, l.war)}`, `guerra con ${factionWords(state, ctx, l.war)}`));
      if (l.stress) out.push(L(`${who(state, l.pc)} ${sign(l.stress)} stress`, `${who(state, l.pc)} ${sign(l.stress)} stress`));
      if (l.harm) out.push(L(`${who(state, l.pc)} takes ${harmName(l.harm)} harm (level ${l.harm})`, `${who(state, l.pc)} subisce un danno ${harmName(l.harm)} (livello ${l.harm})`));
      if (l.cohort) out.push(L('a cohort is hurt', 'una coorte è ferita'));
      return out.join('; ') + '.';
    }
    case 'crewIncome': return L(`${w(l.name)}: ${l.dice} ${l.dice === 1 ? 'die' : 'dice'} for the Tier ${faces(l)} → ${l.result}, less ${num(l.heat)} heat: ${coins(l.coin)}.`, `${w(l.name)}: ${l.dice} dad${l.dice === 1 ? 'o' : 'i'} per il Rango ${faces(l)} → ${l.result}, meno ${num(l.heat)} di calore: ${coins(l.coin)}.`);
    case 'crewCohortHeal': return L(`A cohort${l.name ? ` (${l.name})` : ''} recovers: ${cohortHarm(l.harm)}.`, `Una coorte${l.name ? ` (${l.name})` : ''} si riprende: ${cohortHarm(l.harm)}.`);
    case 'crewClock': return L(`${w(l.name)} works on “${l.goal || 'its plans'}”: ${faces(l)} → ${l.ticks} tick${l.ticks === 1 ? '' : 's'}, ${l.at}/${l.of}${l.full ? ' — done!' : ''}.`, `${w(l.name)} lavora a “${l.goal || 'ai suoi piani'}”: ${faces(l)} → ${l.ticks} spicch${l.ticks === 1 ? 'io' : 'i'}, ${l.at}/${l.of}${l.full ? ' — fatto!' : ''}.`);
    case 'crewGoal': return L(`${w(l.name)} achieves “${l.goal}”: the Dungeon Master says what changes.`, `${w(l.name)} ottiene “${l.goal}”: il Master dice cosa cambia.`);
    case 'crewFactionTier': return L(`${w(l.name)} grows to Tier ${l.tier}.`, `${w(l.name)} sale al Rango ${l.tier}.`);
    case 'crewClaim': return l.held ? L(`The crew seizes a claim: ${w(l.name)}${l.off ? ' (off the map’s paths)' : ''}.`, `La banda prende una rivendicazione: ${w(l.name)}${l.off ? ' (fuori dai sentieri della mappa)' : ''}.`) : L(`The crew loses a claim: ${w(l.name)}${l.by ? ` to ${factionWords(state, ctx, l.by)}` : ''}.`, `La banda perde una rivendicazione: ${w(l.name)}${l.by ? ` a favore di ${factionWords(state, ctx, l.by)}` : ''}.`);
    case 'crewUpgrade': return L(`Upgrade: ${w(l.name)} (${l.boxes} box${l.boxes === 1 ? '' : 'es'}).`, `Miglioria: ${w(l.name)} (${l.boxes} casell${l.boxes === 1 ? 'a' : 'e'}).`);
    case 'crewCohort': {
      const name = l.name || L(l.kind === 'expert' ? 'an expert' : 'a gang', l.kind === 'expert' ? 'un esperto' : 'una gang');
      if (l.op === 'add') return L(`A new cohort: ${name}${l.type ? ` (${l.type})` : ''}.`, `Una nuova coorte: ${name}${l.type ? ` (${l.type})` : ''}.`);
      if (l.op === 'replace') return L(`${name} is restored (${coins(l.coin)}).`, `${name} viene ricostituita (${coins(l.coin)}).`);
      if (l.op === 'harm') return L(`${name}: ${cohortHarm(l.harm)}.`, `${name}: ${cohortHarm(l.harm)}.`);
      return L(`${name} leaves the crew.`, `${name} lascia la banda.`);
    }
    case 'crewActivity': return activityText(l, state, ctx);
    case 'crewImprove': {
      const more = l.kind === 'asset' ? L(`quality ${l.quality}`, `qualità ${l.quality}`) : l.kind === 'heat' ? L(`heat −${num(l.cleared)}`, `calore −${num(l.cleared)}`) : l.kind === 'project' ? L(`${l.projectName} ${l.at}/${l.of}`, `${l.projectName} ${l.at}/${l.of}`) : L(`healing clock ${l.healing}${l.healed ? `, harm eased` : ''}`, `orologio di guarigione ${l.healing}${l.healed ? ', danni alleviati' : ''}`);
      return L(`${pc} spends ${coins(l.coin)}: ${w(l.name).toLowerCase()} now ${levelText(l.level)} (${more}).`, `${pc} spende ${coins(l.coin)}: ${w(l.name).toLowerCase()} ora ${levelText(l.level)} (${more}).`);
    }
    case 'crewOverindulge': return L(`${pc} overindulges${l.auto ? ' (nobody chose)' : ''}: ${overName(l.choice)}.`, `${pc} eccede${l.auto ? ' (nessuno ha scelto)' : ''}: ${overName(l.choice)}.`);
    case 'crewWithdrawal': return L(`${pc} did not indulge their vice: +${l.n} stress (their trauma).`, `${pc} non ha sfogato il vizio: +${l.n} stress (i suoi traumi).`);
    case 'crewBack': return L(`${pc} is back from their bender, healed.`, `${pc} torna dai suoi eccessi, guarita.`);
    case 'crewPc': {
      const out = [];
      if (l.stress) out.push(`${sign(l.stress)} stress`);
      if (l.harm) out.push(L(`${harmName(l.harm)} harm`, `danno ${harmName(l.harm)}`));
      if (l.healed) out.push(L('a harm healed', 'un danno guarito'));
      if (l.condition) out.push(L(`trauma: ${traumaName(l.condition)}`, `trauma: ${traumaName(l.condition)}`));
      if (l.stash) out.push(l.stash > 0 ? L(`${coins(l.stash)} into the stash`, `${coins(l.stash)} nella riserva`) : L(`${coins(-l.stash)} out of the stash (for twice as much)`, `${coins(-l.stash)} dalla riserva (al doppio)`));
      if (l.give) out.push(L(`${coins(l.give)} to the crew`, `${coins(l.give)} alla banda`));
      return `${pc}: ${out.join(', ')}.`;
    }
    case 'crewFaction': {
      if (l.op === 'add') return L(`A faction appears: ${w(l.name)}.`, `Compare una fazione: ${w(l.name)}.`);
      if (l.op === 'remove') return L(`${w(l.name)} is gone from the map.`, `${w(l.name)} non c’è più.`);
      return l.war ? L(`At war with ${w(l.name)} (status −3).`, `In guerra con ${w(l.name)} (rapporto −3).`) : L(`${w(l.name)}: status ${sign(l.status)}, Tier ${l.tier}.`, `${w(l.name)}: rapporto ${sign(l.status)}, Rango ${l.tier}.`);
    }
    case 'crewPrison': {
      const p = l.pc ? who(state, l.pc) : l.who || L('Someone', 'Qualcuno');
      const res = { critical: L('makes a name inside: +3 rep and a prison claim', 'si fa un nome dentro: +3 reputazione e una rivendicazione in prigione'), full: L('does the time well: a prison claim', 'sconta bene la pena: una rivendicazione in prigione'), partial: L('keeps their head down', 'tiene la testa bassa'), poor: L(`it is horrific${l.trauma ? ': a trauma' : ''}`, `è orribile${l.trauma ? ': un trauma' : ''}`) }[l.level];
      return L(`${p} goes to prison for the crew: wanted level −1, heat cleared. Tier roll ${faces(l)}: ${res}.`, `${p} va in prigione per la banda: livello di ricercati −1, calore azzerato. Tiro del Rango ${faces(l)}: ${res}.`);
    }
    case 'crewAttack': return attackLine(l, ctx);
  }
  return null;
}

const factionWords = (state, ctx, id) => {
  const f = state.crew?.factions.find((x) => x.id === id);
  const d = ctx.crew?.factions.find((x) => x.id === id);
  return (f?.name ? f.name : tr(d)) || id || L('a faction', 'una fazione');
};

function activityText(l, state, ctx) {
  const pc = who(state, l.pc);
  const paid = l.paid ? L(` (an extra activity, for 1 ${l.paid})`, ` (un’attività in più, per 1 ${l.paid === 'rep' ? 'reputazione' : 'moneta'})`) : '';
  const roll = l.faces ? `: ${l.dice} ${L(l.dice === 1 ? 'die' : 'dice', l.dice === 1 ? 'dado' : 'dadi')} (${sum(l.parts, ctx)}) ${faces(l)} → ${levelText(l.level)}` : '';
  const name = w(l.name);
  let what = '';
  switch (l.kind) {
    case 'asset': what = l.got ? L(`${l.asset || 'an asset'}, quality ${l.quality}${l.restricted ? ` (restricted: +${l.restricted} heat)` : ''}`, `${l.asset || 'una risorsa'}, qualità ${l.quality}${l.restricted ? ` (proibita: +${l.restricted} calore)` : ''}`) : L(`quality ${l.quality}, short of the ${l.min} needed: not found`, `qualità ${l.quality}, meno della ${l.min} che serve: non trovata`); break;
    case 'project': what = L(`${l.projectName}: +${l.amount}, ${l.at}/${l.of}${l.done ? ' — finished!' : ''}`, `${l.projectName}: +${l.amount}, ${l.at}/${l.of}${l.done ? ' — finito!' : ''}`); break;
    case 'recover': what = L(`healing clock +${l.amount} (${l.healing}/${ctx.crew.n.healing_clock})${l.healed ? `, every harm eased ${l.healed > 1 ? `${l.healed} levels` : 'a level'}` : ''}`, `orologio di guarigione +${l.amount} (${l.healing}/${ctx.crew.n.healing_clock})${l.healed ? `, ogni danno alleviato di ${l.healed > 1 ? `${l.healed} livelli` : 'un livello'}` : ''}`); break;
    case 'heat': what = L(`heat −${num(l.cleared)}`, `calore −${num(l.cleared)}`); break;
    case 'train': what = L(`+${l.amount} ${trackName(l.track)} xp${l.room ? ` (${tr(ctx.cat.facilities[l.room])})` : ''}`, `+${l.amount} PE di ${trackName(l.track)}${l.room ? ` (${tr(ctx.cat.facilities[l.room])})` : ''}`); break;
    case 'vice': what = l.over ? (l.had ? L(`clears all ${l.had} stress, and more: they overindulge (choose how, Crew tab)`, `toglie tutti i ${l.had} di stress, e oltre: eccede (scegliete come, scheda Banda)`) : L('had no stress to clear: they overindulge (choose how, Crew tab)', 'non aveva stress da togliere: eccede (scegliete come, scheda Banda)')) : L(`clears ${l.amount} stress`, `toglie ${l.amount} stress`); break;
    case 'cohort': what = L(`${l.cohortName || 'a cohort'} heals: ${cohortHarm(l.harm)}`, `${l.cohortName || 'una coorte'} guarisce: ${cohortHarm(l.harm)}`); break;
  }
  return `${pc}: ${name}${paid}${roll}. ${what}${l.pushed ? L(' (+2 stress for the push)', ' (+2 stress per lo sforzo)') : ''}.`;
}

function attackLine(l, ctx) {
  const out = { routed: L('the raiders are beaten off', 'i predoni vengono respinti'), held: L('the crew holds, at a cost', 'la banda tiene, a caro prezzo'), breached: L('they break in', 'entrano'), sacked: L('the lair is overrun', 'il covo viene travolto') }[l.outcome];
  const loss = [];
  if (l.losses.damaged) loss.push(L(`damaged: ${l.losses.damaged.map((x) => tr(ctx.cat.facilities[x]) || x).join(', ')}`, `danneggiate: ${l.losses.damaged.map((x) => tr(ctx.cat.facilities[x]) || x).join(', ')}`));
  if (l.losses.cohort) loss.push(L(`a cohort is ${cohortHarm(l.losses.cohortHarm)}`, `una coorte è ${cohortHarm(l.losses.cohortHarm)}`));
  if (l.losses.coin) loss.push(L(`${coins(l.losses.coin)} carried off${l.losses.vault ? ' (the vault kept half)' : ''}`, `${coins(l.losses.coin)} portate via${l.losses.vault ? ' (il caveau ne ha salvate metà)' : ''}`));
  const name = w(l.name);
  return L(`${name} raid the lair! They roll ${l.ra.dice} (${sum(l.att, ctx)}) ${faces(l.ra)}: ${levelText(l.ra.level)}. The crew rolls ${l.rd.dice} (${sum(l.def, ctx)}) ${faces(l.rd)}: ${levelText(l.rd.level)}. So ${out}${loss.length ? `: ${loss.join('; ')}` : ''}.`,
    `${name} assaltano il covo! Tirano ${l.ra.dice} (${sum(l.att, ctx)}) ${faces(l.ra)}: ${levelText(l.ra.level)}. La banda tira ${l.rd.dice} (${sum(l.def, ctx)}) ${faces(l.rd)}: ${levelText(l.rd.level)}. Quindi ${out}${loss.length ? `: ${loss.join('; ')}` : ''}.`);
}

/** The ledger's names for a crew's changes ("Where it came from"). */
export function crewLedgerLabel(key, ctx) {
  const [, what, id] = key.split(':');
  const names = {
    payoff: L('Payoff', 'Bottino'), heat: L('Heat from the score', 'Calore del colpo'), develop: L('Developing the crew', 'Crescita della banda'), vault: L('Beyond the vault', 'Oltre il caveau'),
    upgrade: L('Upgrades', 'Migliorie'), cohort: L('Cohorts', 'Coorti'), extra: L('Extra activities', 'Attività in più'), improve: L('Coin after a roll', 'Monete dopo un tiro'), reduce: L('Reduce heat', 'Ridurre il calore'),
    restricted: L('Restricted goods', 'Merce proibita'), xp: L('Crew xp', 'PE della banda'), give: L('Scoundrels’ coin', 'Monete delle canaglie'), prison: L('Prison', 'Prigione'), raid: L('A raid', 'Un’incursione'), hold: L('Hold', 'Presa'), brag: L('Bragging', 'Vanterie'),
  };
  if (what === 'claim') return tr(ctx.crew?.claims.find((c) => c.id === id)) || id;
  if (what === 'trouble') return `${L('Entanglement', 'Intralcio')}: ${tr(ctx.crew?.troubles[id]) || id}`;
  return names[what] || key;
}
