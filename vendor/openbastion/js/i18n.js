// English and Italian. `t(key, vars)` looks a string up in the current language (English when a
// key has no Italian), and fills {name} from `vars`. Rules packages carry their own words
// (`name` / `name_it`, `label` / `label.it`): `tr(obj, field)` picks them.

const EN = {
  title: 'OpenBastion',
  tagline: 'Your party’s stronghold, between adventures',
  // Top bar and numbers
  day: 'Day {n}', turn: 'Turn {n}', nextTurn: 'next turn on day {n}', season_spring: 'spring', season_summer: 'summer', season_autumn: 'autumn', season_winter: 'winter',
  coin: 'Coin', gp: 'gp', defence: 'Defence', renown: 'Renown', staff: 'Hirelings', defenders: 'Defenders', recruits: 'Recruits', recruitsChip: 'Recruits (to hire)',
  above: 'Above ground', below: 'Below ground', goBelow: 'Go below', goAbove: 'Go above', views: 'Views',
  // Tabs
  tabBuild: 'Build', tabFacilities: 'Facilities', tabTime: 'Time', tabLog: 'Log', tabParty: 'Party',
  // Guide
  guide: 'Next step', goal: 'Goal: keep your bastion fed, paid and defended between your adventures, and grow its Renown.',
  layingHint: 'Click a glowing spot to lay it there. R or right click turns it.', layingHintTouch: 'Tap a glowing spot, then tap it again (or Place) to lay it. ⟲ ⟳ turn it.', pickHint: 'Pick a tile below to lay it next to your land, or tap a tile you laid to build on it.', pickHintBelow: 'Pick a corridor or room below to dig it, or tap a room you dug to build in it.',
  digCost: 'dig: {n} gp', thenBuild: 'then build: {what}', placeHint: 'tap a glowing spot first', notEnoughOf: 'Not enough {what}: {need} needed, {have} in store',
  notHere: 'It does not fit there: tap a glowing spot, or Done to stop.', legend: '● working · ○ idle (no order) · ⚒ being built · ✖ damaged. Tap one to open it.', guideDone: 'Done', guideHide: 'Hide the guide', guideShow: 'Show the guide',
  phase1: '1. Lay the land', phase1Text: 'Lay tiles around your keep: fields, a forest, a village. Each costs coin.',
  phase2: '2. Raise facilities', phase2Text: 'Tap a tile you laid and build on it: a farm beside fields, a lumber camp beside a forest.',
  phase3: '3. Dig the cellars', phase3Text: 'Go below (the stairs under the keep). Dig a corridor and a room, then build in the room: a storeroom or a vault.',
  phase4: '4. Staff and orders', phase4Text: 'Open a facility: hire hirelings (each needs a recruit) and give it an order.',
  phase5: '5. Let time pass', phase5Text: 'The Dungeon Master advances the days. Every turn the bastion works, pays its people, and something may happen.',
  phase6: 'Run your bastion', phase6Text: 'Keep it fed, paid and defended between adventures. Renown is the measure of how well it does.',
  steps: { lay1: 'Lay land (or dig a room) to build on', order1: 'Give a facility an order', lay3: 'Lay 3 tiles next to the keep', build1: 'Build a facility above ground', dig2: 'Dig 2 pieces below ground', buildBelow: 'Build a facility below ground', hire: 'Hire someone and give an order', advance: 'Let a turn pass (Time tab)' },
  // Welcome
  welcomeTitle: 'Welcome to OpenBastion',
  welcome1: 'Build a stronghold for your D&D party, and run it between adventures. Above ground you lay hex tiles and raise facilities; below ground you dig cellars, vaults and forges. They are one bastion: the keep’s tile holds the stairs down.',
  welcome2: 'When the Dungeon Master says that days pass, the bastion works: hirelings gather, craft and trade, wages and upkeep are paid, and visitors, opportunities, trouble and raids come. Your goal: keep it fed, paid and defended, and grow its renown.',
  welcome3: 'The rules shipped with the game are original, written for OpenBastion as GlassBox rules; prices, pay and creatures come from the D&D SRD 5.2. A group can load its own rules instead (menu › Rules).',
  newBastion: 'Found a bastion', bastionName: 'Bastion name', defaultName: 'Greywatch', characters: 'Characters (one a line, optional)', preset: 'How dangerous?', start: 'Start', continueSaved: 'Continue {name}', close: 'Close', cancel: 'Cancel', back: 'Back', ok: 'OK',
  // Build
  palette: 'Choose what to lay', laying: 'Tap a glowing spot to lay it', costEach: '{n} gp each', rotate: 'Turn', place: 'Place', stone: 'Stone', cave: 'Cave',
  landGroup: 'Land', roadGroup: 'Roads', riverGroup: 'Rivers', seaGroup: 'Sea', corridors: 'Corridors', rooms: 'Rooms', special: 'Special rooms',
  tapTile: 'Tap a tile to build on it', tapRoom: 'Tap a room to build in it',
  // Facility card
  facility: 'Facility', buildHere: 'Build here', nothingFits: 'No facility can stand here. Try a village, grass or meadow tile (above) or a room (below).',
  cost: 'Cost', days: '{n} days', size: 'Size', area: 'area {n}', status: 'Status', status_building: 'building ({n} days left)', status_ready: 'working', status_damaged: 'damaged', status_repairing: 'repairing ({n} days left)',
  order: 'Order', noOrder: 'No order (idle)', setOrder: 'Set order', hire: 'Hire', hireSkilled: 'Hire skilled', hireUntrained: 'Hire untrained', skilled: 'skilled', untrained: 'untrained', dismiss: 'Dismiss', enlarge: 'Enlarge', enlargeHint: 'Tap a glowing tile or room next to it', repair: 'Repair', demolish: 'Demolish', owner: 'Owner', nobody: 'the bastion',
  needs: 'Needs {map} here', needsOk: '{map} round here: {v} ✓ (it works from 0.2)', needsLow: '{map} round here: {v} (it needs 0.2: it will not work here)',
  staffLine: '{have} of {room} {role}', houses: 'Houses {n} defenders', defenseLine: 'Defence +{n}', requires: 'Needs a {what} first', unique: 'Only one', why_taken: 'Already built on', why_seat: 'Cannot stand on this', why_where: 'Builds on the other level', why_requires: 'Needs a {what} first', why_unique: 'There can be only one',
  stairs: 'Stairs down to the cellars', stairsUp: 'Stairs up to the keep',
  // Time
  advance: 'Let days pass', advanceN: '+{n} days', advanceTurn: 'To the next turn', customDays: 'Days', dmOnly: 'Only the Dungeon Master lets time pass.', pending: 'Questions', answerAs: 'Choose', foretold: 'Foretold: {what}',
  stageEvent: 'Roll an event now', stageAttack: 'Stage an attack',
  // Log
  log: 'Turn log', turnN: 'Turn {n}', dayN: 'day {n}', quiet: 'A quiet turn.', made: 'Made and spent', ledger: 'Where it came from', actions: 'What was done', noLog: 'Nothing yet: let a turn pass.',
  // Defence
  defenceTitle: 'Defence', defenceSum: 'Defence {n}', attackSum: 'Attack {n}', fortune: 'fortune {d} on a d{s}: ×{k}', allies: 'allies called in: +{n}', ratioLine: 'Defence ÷ attack = {r}',
  // Defenders
  recruit: 'Hire a defender', release: 'Release', housing: 'Housing {n}/{m}',
  // Menu
  menu: 'Menu', save: 'Save', exportSave: 'Export save (file)', importSave: 'Import save', printSheet: 'Print the bastion sheet', settings: 'Presets and switches', rules: 'Rules', importRules: 'Import your own rules', resetRules: 'Use the original rules', language: 'Language', help: 'How to play', achievements: 'Achievements', about: 'About and credits', newGame: 'New bastion', location: 'Location in the world',
  rulesNote: 'The rules shipped with OpenBastion are original: written for this game as GlassBox packages, not taken from any book. Rules you import are your group’s own responsibility.',
  rulesLoaded: 'Rules: {name}', rulesErrors: 'These rules cannot be used:', rulesOk: 'Rules loaded: {name}. They are now this bastion’s rules.', importHint: 'Choose a package folder (package.toml and its files), its files, or a bundle .json.',
  // Party
  party: 'Party', openRoom: 'Open an online room (I am the DM)', joinRoom: 'Join a room', roomCode: 'Room code', playAs: 'Play as', you: 'you', dm: 'Dungeon Master', online: 'Online: room {code}', offline: 'Not online', cannotReach: 'Could not reach the game server. You can still play on this device and share saves.', waitingDM: 'Waiting for the Dungeon Master…', approve: 'Accept', refuse: 'Refuse', held: 'Waiting for approval', offerCopy: 'Offer my copy to the DM', adopt: 'Use this copy', invite: 'Copy the invite link', leave: 'Leave the room',
  // Messages
  notEnough: 'Not enough {what}', done: 'Done', saved: 'Saved', copied: 'Copied',
  attribution: 'SRD attribution',
};

const IT = {
  tagline: 'La roccaforte del tuo gruppo, tra un’avventura e l’altra',
  day: 'Giorno {n}', turn: 'Turno {n}', nextTurn: 'prossimo turno il giorno {n}', season_spring: 'primavera', season_summer: 'estate', season_autumn: 'autunno', season_winter: 'inverno',
  coin: 'Monete', gp: 'mo', defence: 'Difesa', renown: 'Fama', staff: 'Salariati', defenders: 'Difensori', recruits: 'Reclute', recruitsChip: 'Reclute (da assumere)',
  above: 'In superficie', below: 'Sottoterra', goBelow: 'Scendi', goAbove: 'Sali', views: 'Viste',
  tabBuild: 'Costruisci', tabFacilities: 'Strutture', tabTime: 'Tempo', tabLog: 'Registro', tabParty: 'Gruppo',
  guide: 'Prossimo passo', goal: 'Scopo: tenere il bastione sfamato, pagato e difeso tra un’avventura e l’altra, e farne crescere la Fama.',
  layingHint: 'Clicca un punto luminoso per posarlo lì. R o il tasto destro lo ruotano.', layingHintTouch: 'Tocca un punto luminoso, poi toccalo di nuovo (o Posa) per posarlo. ⟲ ⟳ lo ruotano.', pickHint: 'Scegli qui sotto una casella da posare accanto alle tue terre, o tocca una casella posata per costruirci.', pickHintBelow: 'Scegli qui sotto un corridoio o una stanza da scavare, o tocca una stanza scavata per costruirci.',
  digCost: 'scavo: {n} mo', thenBuild: 'poi costruisci: {what}', placeHint: 'tocca prima un punto luminoso', notEnoughOf: 'Non basta: {what}, servono {need}, in magazzino {have}',
  notHere: 'Lì non sta: tocca un punto luminoso, o Fatto per smettere.', legend: '● al lavoro · ○ inattiva (senza ordine) · ⚒ in costruzione · ✖ danneggiata. Toccane una per aprirla.', guideDone: 'Fatto', guideHide: 'Nascondi la guida', guideShow: 'Mostra la guida',
  phase1: '1. Disponi le terre', phase1Text: 'Posa caselle intorno al mastio: campi, un bosco, un villaggio. Ognuna costa monete.',
  phase2: '2. Erigi le strutture', phase2Text: 'Tocca una casella posata e costruiscici sopra: una fattoria accanto ai campi, una segheria accanto a un bosco.',
  phase3: '3. Scava i sotterranei', phase3Text: 'Scendi (le scale sotto il mastio). Scava un corridoio e una stanza, poi costruisci nella stanza: un magazzino o un caveau.',
  phase4: '4. Personale e ordini', phase4Text: 'Apri una struttura: assumi salariati (ognuno richiede una recluta) e dalle un ordine.',
  phase5: '5. Lascia passare il tempo', phase5Text: 'Il Master fa avanzare i giorni. A ogni turno il bastione lavora, paga la sua gente, e può succedere qualcosa.',
  phase6: 'Governa il bastione', phase6Text: 'Tienilo sfamato, pagato e difeso tra un’avventura e l’altra. La fama misura quanto va bene.',
  steps: { lay1: 'Posa una terra (o scava una stanza) su cui costruire', order1: 'Dai un ordine a una struttura', lay3: 'Posa 3 caselle accanto al mastio', build1: 'Costruisci una struttura in superficie', dig2: 'Scava 2 pezzi sottoterra', buildBelow: 'Costruisci una struttura sottoterra', hire: 'Assumi qualcuno e dai un ordine', advance: 'Lascia passare un turno (scheda Tempo)' },
  welcomeTitle: 'Benvenuti in OpenBastion',
  welcome1: 'Costruisci una roccaforte per il tuo gruppo di D&D e governala tra un’avventura e l’altra. In superficie posi caselle esagonali ed erigi strutture; sottoterra scavi cantine, caveau e fucine. Sono un solo bastione: dalla casella del mastio partono le scale.',
  welcome2: 'Quando il Master dice che passano dei giorni, il bastione lavora: i salariati raccolgono, fabbricano e commerciano, si pagano paghe e manutenzione, e arrivano visitatori, occasioni, guai e incursioni. Il tuo scopo: tenerlo sfamato, pagato e difeso, e farne crescere la fama.',
  welcome3: 'Le regole incluse sono originali, scritte per OpenBastion come regole GlassBox; prezzi, paghe e creature vengono dall’SRD 5.2 di D&D. Un gruppo può caricare le proprie regole (menu › Regole).',
  newBastion: 'Fonda un bastione', bastionName: 'Nome del bastione', defaultName: 'Grigiaguardia', characters: 'Personaggi (uno per riga, facoltativo)', preset: 'Quanto pericoloso?', start: 'Inizia', continueSaved: 'Continua {name}', close: 'Chiudi', cancel: 'Annulla', back: 'Indietro', ok: 'OK',
  palette: 'Scegli cosa posare', laying: 'Tocca un punto luminoso per posarlo', costEach: '{n} mo l’una', rotate: 'Ruota', place: 'Posa', stone: 'Pietra', cave: 'Grotta',
  landGroup: 'Terre', roadGroup: 'Strade', riverGroup: 'Fiumi', seaGroup: 'Mare', corridors: 'Corridoi', rooms: 'Stanze', special: 'Stanze speciali',
  tapTile: 'Tocca una casella per costruirci', tapRoom: 'Tocca una stanza per costruirci',
  facility: 'Struttura', buildHere: 'Costruisci qui', nothingFits: 'Nessuna struttura può stare qui. Prova una casella di villaggio, erba o prato (sopra) o una stanza (sotto).',
  cost: 'Costo', days: '{n} giorni', size: 'Dimensione', area: 'area {n}', status: 'Stato', status_building: 'in costruzione (mancano {n} giorni)', status_ready: 'al lavoro', status_damaged: 'danneggiata', status_repairing: 'in riparazione (mancano {n} giorni)',
  order: 'Ordine', noOrder: 'Nessun ordine (inattiva)', setOrder: 'Dai l’ordine', hire: 'Assumi', hireSkilled: 'Assumi qualificato', hireUntrained: 'Assumi non qualificato', skilled: 'qualificati', untrained: 'non qualificati', dismiss: 'Congeda', enlarge: 'Amplia', enlargeHint: 'Tocca una casella o stanza luminosa accanto', repair: 'Ripara', demolish: 'Demolisci', owner: 'Proprietario', nobody: 'il bastione',
  needs: 'Serve {map} qui', needsOk: '{map} qui intorno: {v} ✓ (lavora da 0,2)', needsLow: '{map} qui intorno: {v} (serve 0,2: qui non lavorerà)',
  staffLine: '{have} di {room} {role}', houses: 'Ospita {n} difensori', defenseLine: 'Difesa +{n}', requires: 'Serve prima: {what}', unique: 'Una sola', why_taken: 'Già occupata', why_seat: 'Non può stare qui', why_where: 'Si costruisce all’altro livello', why_requires: 'Serve prima: {what}', why_unique: 'Ne può esistere una sola',
  stairs: 'Scale per i sotterranei', stairsUp: 'Scale per il mastio',
  advance: 'Lascia passare i giorni', advanceN: '+{n} giorni', advanceTurn: 'Al prossimo turno', customDays: 'Giorni', dmOnly: 'Solo il Master fa passare il tempo.', pending: 'Domande', answerAs: 'Scegli', foretold: 'Previsto: {what}',
  stageEvent: 'Tira un evento ora', stageAttack: 'Organizza un attacco',
  log: 'Registro dei turni', turnN: 'Turno {n}', dayN: 'giorno {n}', quiet: 'Un turno tranquillo.', made: 'Prodotto e speso', ledger: 'Da dove viene', actions: 'Cosa è stato fatto', noLog: 'Ancora niente: lascia passare un turno.',
  defenceTitle: 'Difesa', defenceSum: 'Difesa {n}', attackSum: 'Attacco {n}', fortune: 'sorte {d} su d{s}: ×{k}', allies: 'alleati chiamati: +{n}', ratioLine: 'Difesa ÷ attacco = {r}',
  recruit: 'Assumi un difensore', release: 'Congeda', housing: 'Alloggi {n}/{m}',
  menu: 'Menu', save: 'Salva', exportSave: 'Esporta il salvataggio (file)', importSave: 'Importa un salvataggio', printSheet: 'Stampa la scheda del bastione', settings: 'Preimpostazioni e interruttori', rules: 'Regole', importRules: 'Importa le tue regole', resetRules: 'Usa le regole originali', language: 'Lingua', help: 'Come si gioca', achievements: 'Obiettivi', about: 'Informazioni e crediti', newGame: 'Nuovo bastione', location: 'Posizione nel mondo',
  rulesNote: 'Le regole incluse in OpenBastion sono originali: scritte per questo gioco come pacchetti GlassBox, non prese da alcun libro. Le regole che importate sono responsabilità del vostro gruppo.',
  rulesLoaded: 'Regole: {name}', rulesErrors: 'Queste regole non si possono usare:', rulesOk: 'Regole caricate: {name}. Ora sono le regole di questo bastione.', importHint: 'Scegli la cartella di un pacchetto (package.toml e i suoi file), i suoi file, o un .json che li raccoglie.',
  party: 'Gruppo', openRoom: 'Apri una stanza online (sono il Master)', joinRoom: 'Entra in una stanza', roomCode: 'Codice', playAs: 'Gioca come', you: 'tu', dm: 'Master', online: 'Online: stanza {code}', offline: 'Non online', cannotReach: 'Impossibile raggiungere il server di gioco. Si può comunque giocare su questo dispositivo e scambiarsi i salvataggi.', waitingDM: 'In attesa del Master…', approve: 'Accetta', refuse: 'Rifiuta', held: 'In attesa di approvazione', offerCopy: 'Offri la mia copia al Master', adopt: 'Usa questa copia', invite: 'Copia il link d’invito', leave: 'Esci dalla stanza',
  notEnough: 'Non basta: {what}', done: 'Fatto', saved: 'Salvato', copied: 'Copiato',
  attribution: 'Attribuzione SRD',
};

const DICTS = { en: EN, it: IT };

/** Adds words (a module's own, such as the rules editor's) to both languages. */
export function addStrings(en, it) { Object.assign(EN, en); Object.assign(IT, it); }
let lang = 'en';
export const LANGS = ['en', 'it'];
export function setLang(l) { lang = DICTS[l] ? l : 'en'; }
export const getLang = () => lang;

const fill = (s, vars) => String(s).replace(/\{(\w+)\}/g, (_, k) => (vars && k in vars ? vars[k] : `{${k}}`));

export function t(key, vars) {
  const path = key.split('.');
  let v = DICTS[lang];
  let e = EN;
  for (const p of path) { v = v?.[p]; e = e?.[p]; }
  return fill(v ?? e ?? key, vars);
}

/** A package's own words: `obj.name_it` or `obj.label.it` in Italian, else the English. */
export function tr(obj, field = 'name') {
  if (!obj) return '';
  const v = obj[field];
  if (v && typeof v === 'object') return v[lang] || v.en || '';
  return (lang !== 'en' && obj[`${field}_${lang}`]) || v || '';
}

/** Numbers as people read them: 1 decimal at most, the language's separator. */
export function num(x, digits = 1) {
  const r = Math.round((x || 0) * 10 ** digits) / 10 ** digits;
  return r.toLocaleString(lang === 'it' ? 'it-IT' : 'en-GB', { maximumFractionDigits: digits });
}
