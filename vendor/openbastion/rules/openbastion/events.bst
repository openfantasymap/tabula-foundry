# OpenBastion's events, choices, attacks and rumours: bastion scripts, in the family of
# Lilienstern's .lil and OpenCurator's .cur (blocks from a keyword to `end`, a statement a line).
# All of it is original to OpenBastion. The language is in RULES-FORMAT.md; in short:
#
#   event <id>         table <t>, label, text, weight, once, cooldown, if <condition>, chance p,
#                      do <effect>
#   decision <id>      a choice an event offers (`do ask <kind>`): for <kind>, label, text,
#                      if, do, weight (for a bot), default (when nobody answers)
#   attack <id>        raiders: label, text, from, foe <creature> <count>
#   outcome <id>       how an attack ends, by the ratio of defence to attack: ratio <cmp> n, do
#   rumour <id>        a line for the Dungeon Master: text, if, weight
#
# Amounts may be dice: 2d6, 1d4+1, 3d6*10. `label.it` and `text.it` are the Italian.
# Conditions read maps at the gate (the keep's tile) unless they say `at max` or `at mean`.

# =============================================================================================
# Visitors

event tinker
    table visitors
    label A travelling tinker
    label.it Un calderaio ambulante
    text A tinker with a cart of pots and patched tools asks to stay a few days. He mends what is broken and leaves a little richer.
    text.it Un calderaio con un carretto di pentole e attrezzi rattoppati chiede di fermarsi qualche giorno. Aggiusta ciò che è rotto e riparte un po' più ricco.
    weight 3
    do global Coin add -5
    do repair 1
end

event minstrel
    table visitors
    label A minstrel at the gate
    label.it Un menestrello alla porta
    text A minstrel sings for her supper and carries a song about the bastion down the road.
    text.it Una menestrella canta per la cena e porta lungo la strada una canzone sul bastione.
    weight 3
    do global Bastion.Food add -2
    do global Bastion.Renown add 1d3
    do map World.Renown add 5 radius 2
end

event pilgrims
    table visitors
    label Pilgrims on the road
    label.it Pellegrini in cammino
    text A band of pilgrims asks for shelter on their way to a distant shrine.
    text.it Un gruppo di pellegrini chiede riparo sulla via per un santuario lontano.
    weight 2
    do ask pilgrims
end

decision pilgrims-welcome
    for pilgrims
    label Give them shelter
    label.it Dai loro riparo
    text They eat 2d6 rations; the faithful remember it.
    text.it Mangiano 2d6 razioni; i fedeli se ne ricordano.
    do global Bastion.Food add -2d6
    do global Bastion.Favour add 1
    do global Bastion.Renown add 1
    weight 2
    weight global Bastion.Food 0.01
end

decision pilgrims-away
    for pilgrims
    label Send them on
    label.it Mandali via
    text Nothing given, nothing gained.
    text.it Nulla dato, nulla guadagnato.
    default
    weight 1
end

event tax-collector
    table visitors
    label The tax collector
    label.it L'esattore
    text An officer of the crown arrives with a ledger and an escort, and wants the lord's due.
    text.it Un funzionario della corona arriva con un registro e una scorta, e vuole quanto spetta al signore.
    weight 2
    if global Coin greater 100
    do ask tax
end

decision tax-pay
    for tax
    label Pay the due
    label.it Paga il dovuto
    text A tenth of the coin, rounded down to 10 gp at least.
    text.it Un decimo delle monete, almeno 10 mo.
    do global Coin mul 0.9
    do global Coin add -10
    default
    weight 2
end

decision tax-haggle
    for tax
    label Haggle (with lore)
    label.it Discuti (col sapere)
    text Old charters in the library prove an exemption: 5 lore, nothing paid.
    text.it Vecchie carte della biblioteca provano un'esenzione: 5 di sapere, nulla da pagare.
    if global Bastion.Lore atLeast 5
    do global Bastion.Lore add -5
    weight 3
end

decision tax-refuse
    for tax
    label Refuse
    label.it Rifiuta
    text The officer leaves angry. The crown's goodwill is lost (1 favour), and the roads grow less safe.
    text.it Il funzionario se ne va infuriato. Si perde il favore della corona (1 alleato), e le strade si fanno meno sicure.
    do global Bastion.Favour add -1
    do map World.Danger add 10 at gate radius 2
    weight 0
end

event envoy
    table visitors
    label A neighbour's envoy
    label.it L'inviato di un vicino
    text A neighbouring lord sends an envoy to propose a pact of mutual help.
    text.it Un signore vicino manda un inviato a proporre un patto di aiuto reciproco.
    weight 2
    if global Bastion.Renown atLeast 5
    do ask pact
end

decision pact-accept
    for pact
    label Seal the pact
    label.it Sigilla il patto
    text A feast to seal it (20 gp): 2 favours.
    text.it Un banchetto per sigillarlo (20 mo): 2 alleati.
    do global Coin add -20
    do global Bastion.Favour add 2
    weight 3
end

decision pact-decline
    for pact
    label Decline politely
    label.it Declina con garbo
    default
    weight 1
end

event wounded-knight
    table visitors
    label A wounded knight
    label.it Un cavaliere ferito
    text A knight rides in bleeding from a fight on the road. Tended, she offers her sword for a season.
    text.it Una cavaliera arriva sanguinante da uno scontro sulla strada. Curata, offre la sua spada per una stagione.
    weight 1
    once
    if facilities atLeast 3
    do ask knight
end

decision knight-tend
    for knight
    label Tend her wounds
    label.it Cura le sue ferite
    text 10 gp of care. She rides on in a tenday, but her order owes you: 1 favour and renown.
    text.it 10 mo di cure. Riparte dopo una decade, ma il suo ordine ti è debitore: 1 alleato e fama.
    do global Coin add -10
    do global Bastion.Favour add 1
    do global Bastion.Renown add 2
    weight 3
end

decision knight-send
    for knight
    label Point her to the nearest town
    label.it Indicale la città più vicina
    default
    weight 1
end

event scholar
    table visitors
    label A wandering scholar
    label.it Uno studioso errante
    text A scholar asks to read in the bastion for a while, and leaves notes behind.
    text.it Uno studioso chiede di leggere nel bastione per un po', e lascia i suoi appunti.
    weight 2
    do global Bastion.Lore add 2d4
end

event job-seekers
    table visitors
    label People looking for work
    label.it Gente in cerca di lavoro
    text Word has spread that the bastion pays. A few come to the gate asking for work.
    text.it Si è sparsa la voce che il bastione paga. Alcuni vengono alla porta a chiedere lavoro.
    weight 3
    do global Bastion.Recruits add 1d3
end

event merchant
    table visitors
    label A merchant caravan
    label.it Una carovana di mercanti
    text Merchants stop on their way to the coast and offer a good price for whatever the bastion has too much of.
    text.it Dei mercanti si fermano diretti alla costa e offrono un buon prezzo per ciò che il bastione ha in eccesso.
    weight 2
    do ask caravan
end

decision caravan-timber
    for caravan
    label Sell them 15 timber for 25 gp
    label.it Vendi 15 di legname per 25 mo
    if global Bastion.Timber atLeast 15
    do global Bastion.Timber add -15
    do global Coin add 25
    weight 2
    weight global Bastion.Timber 0.02
end

decision caravan-food
    for caravan
    label Sell them 30 food for 20 gp
    label.it Vendi 30 razioni per 20 mo
    if global Bastion.Food atLeast 70
    do global Bastion.Food add -30
    do global Coin add 20
    weight 2
end

decision caravan-buy
    for caravan
    label Buy 8 iron for 20 gp
    label.it Compra 8 ferro per 20 mo
    if global Coin atLeast 40
    do global Coin add -20
    do global Bastion.Iron add 8
    weight 1
end

decision caravan-none
    for caravan
    label Nothing today
    label.it Niente oggi
    default
    weight 0.5
end

# =============================================================================================
# Opportunities

event bumper-harvest
    table opportunity
    label A bumper harvest
    label.it Un raccolto abbondante
    text The weather has been kind; the barns are full.
    text.it Il tempo è stato clemente; i granai sono pieni.
    weight 3
    if facility farm
    if season is summer
    do global Bastion.Food add 4d10
end

event new-seam
    table opportunity
    label A new seam
    label.it Una nuova vena
    text The miners strike a rich seam.
    text.it I minatori trovano una vena ricca.
    weight 2
    if facility mine
    do global Bastion.Iron add 2d6
    do global Bastion.Gems add 3d6*2
end

event new-seam-above
    table opportunity
    label Ore near the surface
    label.it Minerale in superficie
    text A rockfall on the mountainside lays bare a vein of ore.
    text.it Una frana sul fianco del monte scopre una vena di minerale.
    weight 2
    if facility minehead
    do global Bastion.Iron add 2d6
end

event old-map
    table opportunity
    label An old map
    label.it Una vecchia mappa
    text Among relics from the dig is a map of something buried nearby. The Dungeon Master decides what.
    text.it Tra i reperti dello scavo c'è la mappa di qualcosa sepolto qui vicino. Il Master decide cosa.
    weight 2
    if facility digsite
    do global Bastion.Relics add 2d10
    do rumour
end

event windfall
    table opportunity
    label A forgotten debt
    label.it Un debito dimenticato
    text A merchant who owed the former lord of this land pays up, late and with apologies.
    text.it Un mercante che doveva denaro al vecchio signore di queste terre paga, in ritardo e con le scuse.
    weight 2
    do global Coin add 3d6*5
end

event timber-drift
    table opportunity
    label Logs downriver
    label.it Tronchi lungo il fiume
    text A storm upriver has sent a raft of logs into the bastion's waters.
    text.it Un temporale a monte ha spinto una zattera di tronchi nelle acque del bastione.
    weight 1
    if map Bastion.land.Water greater 0 at max
    do global Bastion.Timber add 3d6
end

event fair
    table opportunity
    label A fair
    label.it Una fiera
    text A fair comes to the village: buyers for everything.
    text.it Al villaggio arriva una fiera: compratori per tutto.
    weight 2
    if facility market
    do map World.Demand add 30 at gate radius 3
    do global Bastion.Renown add 1
end

event mercenaries
    table opportunity
    label Mercenaries between wars
    label.it Mercenari tra una guerra e l'altra
    text A company of soldiers out of work offers two of its veterans, cheap for a season.
    text.it Una compagnia di soldati senza ingaggio offre due veterani, a buon prezzo per una stagione.
    weight 1
    if facility barracks
    do ask mercenaries
end

decision mercenaries-hire
    for mercenaries
    label Hire two Warrior Veterans (40 gp now, then 10 gp a day each)
    label.it Assumi due Guerrieri veterani (40 mo subito, poi 10 mo al giorno ciascuno)
    if global Coin atLeast 40
    do global Coin add -40
    do defenders join veteran 2
    weight 0.5
    weight global Coin 0.001
end

decision mercenaries-no
    for mercenaries
    label No, thank you
    label.it No, grazie
    default
    weight 1
end

event favour-returned
    table opportunity
    label A favour returned
    label.it Un favore ricambiato
    text An old ally sends a gift: a wagon of supplies.
    text.it Un vecchio alleato manda un dono: un carro di provviste.
    weight 2
    if global Bastion.Favour atLeast 1
    do global Bastion.Food add 20
    do global Bastion.Timber add 10
    do global Bastion.Stone add 10
end

# =============================================================================================
# Trouble

event rats
    table trouble
    label Rats in the stores
    label.it Topi nelle dispense
    text Rats have got into the food.
    text.it I topi sono entrati nelle dispense.
    weight 3
    if nofacility kitchen
    do global Bastion.Food mul 0.8
end

event rats-kitchen
    table trouble
    label Rats in the stores
    label.it Topi nelle dispense
    text Rats got into the food, but the cook's cats caught most of them.
    text.it I topi sono entrati nelle dispense, ma i gatti della cuoca li hanno presi quasi tutti.
    weight 3
    if facility kitchen
    do global Bastion.Food mul 0.95
end

event fire
    table trouble
    label Fire!
    label.it Al fuoco!
    text A fire breaks out in a workshop.
    text.it Scoppia un incendio in una bottega.
    weight 2
    if nofacility well
    do damage any 1
end

event fire-well
    table trouble
    label Fire!
    label.it Al fuoco!
    text A fire breaks out in a workshop, but the chain of buckets from the well puts it out. Some stores are lost.
    text.it Scoppia un incendio in una bottega, ma la catena di secchi dal pozzo lo spegne. Si perde qualche provvista.
    weight 2
    if facility well
    do global Bastion.Timber mul 0.9
end

event blight
    table trouble
    label Blight on the fields
    label.it La ruggine sui campi
    text A grey blight spreads through the crops. The farms give half for two turns.
    text.it Una ruggine grigia si diffonde sui raccolti. Le fattorie rendono la metà per due turni.
    weight 2
    if facility farm
    do modifier blight 2 0.5 farm
end

event fever
    table trouble
    label Marsh fever
    label.it Febbre di palude
    text A fever goes through the hirelings. Some leave to recover at home.
    text.it Una febbre colpisce i salariati. Alcuni tornano a casa a guarire.
    weight 2
    if staff atLeast 4
    do staff leave 1d2
end

event pay-dispute
    table trouble
    label A dispute over pay
    label.it Una lite sulle paghe
    text The hirelings say their wages are too low for the work.
    text.it I salariati dicono che le paghe sono troppo basse per il lavoro.
    weight 2
    if staff atLeast 3
    do ask wages
end

decision wages-raise
    for wages
    label Give them a bonus (2 gp each)
    label.it Dai un premio (2 mo a testa)
    do global Coin add -12
    do map Bastion.Calm add 10 at gate radius 4
    weight 2
end

decision wages-refuse
    for wages
    label Refuse
    label.it Rifiuta
    text One of them walks out.
    text.it Uno di loro se ne va.
    do staff leave 1
    default
    weight 1
end

event thief
    table trouble
    label A thief among the hirelings
    label.it Un ladro tra i salariati
    text Coin goes missing from the strongbox.
    text.it Spariscono monete dalla cassaforte.
    weight 2
    if nofacility vault
    if global Coin greater 50
    do global Coin add -2d6*5
end

event collapse
    table trouble
    label A tunnel gives way
    label.it Cede una galleria
    text A badly propped passage below ground collapses into a room.
    text.it Un passaggio mal puntellato nei sotterranei crolla su una stanza.
    weight 1
    if facilities atLeast 4
    do damage below 1
end

event storm
    table trouble
    label A great storm
    label.it Una grande tempesta
    text Wind and hail strip roofs and flatten fences.
    text.it Vento e grandine scoperchiano i tetti e abbattono i recinti.
    weight 2
    do global Bastion.Timber add -1d6
    do global Coin add -1d6*3
end

event restless-dead
    table trouble
    label The restless dead
    label.it I morti inquieti
    text Something walks the cellars at night. The hirelings are afraid.
    text.it Qualcosa si aggira nei sotterranei di notte. I salariati hanno paura.
    weight 1
    if nofacility chapel
    if facility crypt
    do attack crypt-dead
end

# =============================================================================================
# Raids (only with the Attacks switch on)

event bandit-raid
    table raid
    label Bandits!
    label.it Banditi!
    weight 4
    weight map World.Danger 0.2
    do attack bandits
end

event goblin-raid
    table raid
    label Goblins in the night
    label.it Goblin nella notte
    weight 3
    weight map World.Danger 0.2
    do attack goblins
end

event wolves
    table raid
    label Wolves at the folds
    label.it Lupi agli ovili
    weight 2
    if facility woolshed
    do attack wolves
end

event gnoll-raid
    table raid
    label A gnoll war band
    label.it Una banda di gnoll
    weight 2
    if turn atLeast 6
    weight map World.Danger 0.3
    do attack gnolls
end

event hobgoblin-raid
    table raid
    label A hobgoblin company
    label.it Una compagnia di hobgoblin
    weight 2
    if turn atLeast 10
    if global Bastion.Renown atLeast 15
    do attack hobgoblins
end

event ogre
    table raid
    label An ogre comes down the valley
    label.it Un ogre scende dalla valle
    weight 1
    if turn atLeast 8
    do attack ogre
end

event from-below
    table raid
    label Something from below
    label.it Qualcosa dal profondo
    weight 2
    if facilities atLeast 3
    do attack from-below
end

event pirates
    table raid
    label Pirates!
    label.it Pirati!
    weight 3
    if facility harbour
    do attack pirates
end

event troll
    table raid
    label A troll
    label.it Un troll
    weight 1
    if turn atLeast 15
    if global Bastion.Renown atLeast 30
    do attack troll
end

event dragon
    table raid
    label A dragon over the hills
    label.it Un drago sulle colline
    weight 1
    once
    if turn atLeast 30
    if global Bastion.Renown atLeast 60
    do attack dragon
end

attack bandits
    label Bandit raid
    label.it Incursione di banditi
    text Bandits come out of the woods for whatever they can carry.
    text.it Dei banditi escono dai boschi per prendere quel che possono.
    from wilds
    foe bandit 2d4+2
    foe bandit-captain 1d2-1
end

attack goblins
    label Goblin raid
    label.it Incursione di goblin
    text Goblins creep up in the dark.
    text.it Dei goblin si avvicinano strisciando nel buio.
    from wilds
    foe goblin-warrior 2d4+1
    foe goblin-boss 1d2-1
end

attack wolves
    label Wolves
    label.it Lupi
    text A hungry pack comes for the flocks.
    text.it Un branco affamato viene per le greggi.
    from wilds
    foe wolf 1d4+2
    foe dire-wolf 1d2-1
end

attack gnolls
    label Gnoll war band
    label.it Banda di gnoll
    text Gnolls, laughing, out of the hills.
    text.it Gnoll che ridono, giù dalle colline.
    from wilds
    foe gnoll-warrior 1d4+2
end

attack hobgoblins
    label Hobgoblin company
    label.it Compagnia di hobgoblin
    text Hobgoblins in good order, come to take the bastion.
    text.it Hobgoblin in buon ordine, venuti a prendere il bastione.
    from wilds
    foe hobgoblin-warrior 2d4
    foe hobgoblin-captain 1
end

attack ogre
    label Ogre
    label.it Ogre
    from wilds
    foe ogre 1
    foe goblin-warrior 1d4
end

attack from-below
    label From below
    label.it Dal profondo
    text Giant spiders, or worse, break into the cellars.
    text.it Ragni giganti, o peggio, irrompono nei sotterranei.
    from deep
    foe giant-spider 1d3
    foe swarm-of-rats 1d4
end

attack crypt-dead
    label The restless dead
    label.it I morti inquieti
    from deep
    foe skeleton 1d4+1
    foe zombie 1d3
end

attack pirates
    label Pirate landing
    label.it Sbarco di pirati
    from sea
    foe pirate 1d4+1
    foe bandit 1d4
end

attack troll
    label Troll
    label.it Troll
    from wilds
    foe troll 1
end

attack dragon
    label Young red dragon
    label.it Giovane drago rosso
    text It wants the gold, and it is not in a hurry.
    text.it Vuole l'oro, e non ha fretta.
    from wilds
    foe young-red-dragon 1
end

# How a fight ends: the first outcome whose ratio (defence / attack) holds.

outcome routed
    label Routed
    label.it Messi in fuga
    text The raiders break and run, leaving some behind.
    text.it I predoni si sbandano e fuggono, lasciandone alcuni indietro.
    ratio atLeast 1.5
    do global Bastion.Renown add 2
    do captives 1d2
    do map World.Danger add -20 at gate radius 3
end

outcome held
    label Held
    label.it Respinti
    text The walls hold and the raiders give up. Tending the wounded costs a little.
    text.it Le mura reggono e i predoni rinunciano. Curare i feriti costa qualcosa.
    ratio atLeast 1
    do global Bastion.Renown add 1
    do global Coin add -1d6*2
end

outcome breached
    label Breached
    label.it Breccia
    text They get in before they are driven out. A facility burns, some stores are carried off, and defenders fall.
    text.it Entrano prima di essere ricacciati. Una struttura brucia, parte delle scorte è portata via e cadono dei difensori.
    ratio atLeast 0.6
    do defenders lose 1d2
    do damage target 1
    do plunder 0.1
end

outcome sacked
    label Sacked
    label.it Saccheggiato
    text The bastion falls for a night. The raiders take what they want and burn what they do not.
    text.it Il bastione cade per una notte. I predoni prendono ciò che vogliono e bruciano il resto.
    ratio atLeast 0
    do defenders lose half
    do damage target 2
    do plunder 0.3
    do global Bastion.Renown add -3
end

# =============================================================================================
# Omens

event comet
    table omen
    label A comet
    label.it Una cometa
    text A comet hangs over the keep for three nights. Something is coming: the next turn's event is foretold.
    text.it Una cometa resta sul mastio per tre notti. Qualcosa sta arrivando: l'evento del prossimo turno è svelato.
    weight 2
    do foretell
end

event ravens
    table omen
    label Ravens on the walls
    label.it Corvi sulle mura
    text Ravens gather on the walls. The defenders sleep badly and watch well.
    text.it I corvi si radunano sulle mura. I difensori dormono male e vegliano bene.
    weight 2
    do map World.Danger add 10 at gate radius 2
    do global Bastion.Intel add 2
end

event white-stag
    table omen
    label A white stag
    label.it Un cervo bianco
    text A white stag is seen at the edge of the woods. It is taken as a blessing.
    text.it Un cervo bianco si vede al limitare del bosco. Lo si prende per una benedizione.
    weight 2
    do map Bastion.Calm add 10 at gate radius 6
    do global Bastion.Renown add 1
end

event dream
    table omen
    label A shared dream
    label.it Un sogno comune
    text Several hirelings dream the same dream of a door under the hill. The Dungeon Master has a rumour.
    text.it Diversi salariati fanno lo stesso sogno di una porta sotto la collina. Il Master ha una voce.
    weight 2
    do rumour
    do global Bastion.Lore add 1
end

event eclipse
    table omen
    label An eclipse
    label.it Un'eclissi
    text The sun goes dark at noon. The superstitious leave.
    text.it Il sole si oscura a mezzogiorno. I superstiziosi se ne vanno.
    weight 1
    if staff atLeast 3
    if map Bastion.Calm less 2 at mean
    do staff leave 1
end

# =============================================================================================
# Rumours: lines for the Dungeon Master to turn into adventures, drawn by `do rumour` and every
# 5 intelligence.

rumour rumour-tower
    text Shepherds say a light burns at night in the ruined tower on the ridge, where nobody has lived for fifty years.
    text.it I pastori dicono che di notte una luce brilla nella torre in rovina sul crinale, dove nessuno vive da cinquant'anni.
end

rumour rumour-ferry
    text The ferryman downriver has not been seen for a week, but his boat still crosses.
    text.it Il traghettatore a valle non si vede da una settimana, ma la sua barca continua ad attraversare.
end

rumour rumour-heir
    text A young woman in the village claims to be the true heir of the last lord of these lands, and carries his ring.
    text.it Una giovane del villaggio dice di essere l'erede legittima dell'ultimo signore di queste terre, e porta il suo anello.
end

rumour rumour-wolves
    text The wolves in the high woods have stopped howling. The woodcutters do not like it.
    text.it I lupi dei boschi alti hanno smesso di ululare. Ai taglialegna la cosa non piace.
end

rumour rumour-coins
    text Coins of a king nobody remembers turn up in the plough furrows after rain.
    text.it Dopo la pioggia, nei solchi dell'aratro spuntano monete di un re che nessuno ricorda.
end

rumour rumour-bandit
    text The bandits' chief was once a captain of this very bastion, and still knows a way in.
    text.it Il capo dei banditi era un tempo capitano di questo stesso bastione, e conosce ancora una via d'ingresso.
end

rumour rumour-well
    text Drop a coin in the old well at midsummer and it answers one question, truthfully and unkindly.
    text.it Getta una moneta nel vecchio pozzo a mezza estate e risponde a una domanda, con verità e senza gentilezza.
end

rumour rumour-merchant
    text A merchant's guild in the city wants a new road through the bastion's lands, and will pay, or push.
    text.it Una gilda di mercanti in città vuole una nuova strada attraverso le terre del bastione, e pagherà, o spingerà.
end

rumour rumour-miners
    text Miners swear they hear digging on the other side of the rock, keeping time with their own.
    text.it I minatori giurano di sentire scavare dall'altra parte della roccia, allo stesso ritmo dei loro colpi.
end

rumour rumour-bells
    text The bells of a drowned chapel ring under the lake on still nights.
    text.it Nelle notti calme, sotto il lago suonano le campane di una cappella sommersa.
end

rumour rumour-hag
    text An old woman in the marsh sells cures that work too well, and asks for strange payments.
    text.it Una vecchia nella palude vende cure che funzionano fin troppo bene, e chiede strani pagamenti.
end

rumour rumour-army
    text Soldiers in grey are buying up horses in every market for three days' ride.
    text.it Soldati in grigio stanno comprando cavalli in ogni mercato a tre giorni di cavallo da qui.
end
