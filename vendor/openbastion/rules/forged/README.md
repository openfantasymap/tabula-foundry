# Crew and Lair (Forged in the Dark)

A crew of scoundrels and its hideout, run between scores. Compatible with Blades in the Dark.
OpenBastion ships it as an alternative to its own rules: when founding a bastion, choose
**Rules › Crew and Lair (Forged in the Dark)** (or open `?rules=forged`).

> This work is based on Blades in the Dark (found at http://www.bladesinthedark.com/), product
> of One Seven Design, developed and authored by John Harper, and licensed for our use under the
> Creative Commons Attribution 3.0 Unported license (http://creativecommons.org/licenses/by/3.0/).

## What the SRD has, and what this package takes

We read the Blades in the Dark SRD from its official home (bladesinthedark.com, "Game Rules
(SRD)", and its licensing page) and the Markdown copy it links to
(github.com/amazingrando/blades-in-the-dark-srd-content). The licensing page says that only
what is in the SRD may be used, that the setting (Duskwall/Doskvol and the Shattered Isles), its
NPCs, artwork and maps are off limits, that "Blades in the Dark" must not be in a product's
title, and that the attribution above goes wherever our copyright notice does.

**Used, in our own words** (the mechanics are the SRD's; every sentence here is ours):

* the dice: a pool of d6, the highest counts (1-3 poor, 4/5 partial, 6 full, two 6s critical;
  no dice: two, keeping the lower); fortune rolls; result levels and coin after a downtime roll;
* the downtime phase: payoff (2 rep, ±1 per Tier of difference, none if kept quiet; 2 to 10+
  coin; a tithe of Tier + 1), heat (0/2/4/6, +1 high-profile, +1 hostile turf, +1 at war, +2
  killing), the heat track of 9 rolling into a wanted level (at most 4), entanglements;
* the six downtime activities (acquire an asset, a long-term project, recover, reduce heat,
  train, indulge a vice) with their dice and results, two each (one at war), more for a coin or
  a rep; overindulging and its four ways; vice's pull on a scoundrel with trauma;
* the faction game: Tier, hold, rep (12, less turf, at least 6), developing for the new Tier × 8
  coin, a weak hold firming up, status −3 to +3, war, faction clocks ticked by fortune rolls;
* coin, the lair's 4 coin (8 and 16 with a vault), a scoundrel's 4 coin and stash (2 stash for 1
  coin), crew xp and an advance (two upgrade boxes, Tier + 2 to each stash);
* crew upgrades: boat house, carriage house, hidden lair, quarters, secure lair, vault, workshop,
  training, quality, mastery; the crew-playbook examples composed and hardened; cohorts (gangs of
  the five SRD types and experts, scale and quality by Tier, harm and healing, a destroyed one
  restored for Tier + 2 coin);
* the SRD's sample claims (turf, vice den, fighting pits, infirmary, loyal fence, warehouses,
  cover operation, informants, tavern, training rooms, side business) and the shape of a claim
  map (claims round the lair, seized along its paths);
* the entanglement table (wanted level's dice, heat's column) and its twelve entanglements with
  their ways out; incarceration (wanted −1, heat cleared, a Tier roll for the time inside);
* stress (9), trauma (4) and the SRD's eight trauma conditions, harm levels and the healing clock.

**Not used** (not in the SRD, or the SRD's setting):

* the setting: no Doskvol/Duskwall, no district, faction, person or place of it. The SRD's text
  names a few in passing (a prison, a few factions in examples): none of them is here;
* the crew types and playbooks: their special abilities, items, starting upgrades, xp triggers
  and claim maps are the group's own. The SRD's generic examples of crew special abilities are
  not implemented either (they work at the table, not in downtime);
* artwork, maps, the logos (we use the words "Forged in the Dark", never the logo);
* gather information, engagement rolls, flashbacks, rituals, crafting: these happen at the
  table, not in the lair.

**Ours, invented for OpenBastion, to be replaced:** the layout of the claim map; a haunted
industrial port with no name, its five districts and six factions (each says "Ours: rename it");
the lair's rooms as a building; every number marked "ours" in `params.toml`.

## How it maps onto OpenBastion

| Forged in the Dark | OpenBastion |
|---|---|
| the crew's lair | one building (the default site): its rooms are drawn on a blueprint |
| lair upgrades (quarters, vault, workshop, training, hidden lair, secure lair, carriage and boat house) | lair rooms, built with **upgrade boxes** (`Crew.Upgrade`); the two-step ones (vault, secure lair, carriage and boat house) take a second box to enlarge, their room growing to 16 squares |
| claims run from home (vice den, fighting pits, infirmary, loyal fence) | rooms that house a claim: free, while the crew holds the claim; a show of force cannot take a claim run from home, but a raid can damage its room |
| other upgrades (quality, mastery, composed, hardened), cohorts | the Crew tab, bought with upgrade boxes |
| Tier, hold, rep, heat, wanted level, crew xp, coin | global stores (`Crew.Tier`, `Crew.Hold`, `Crew.Rep`, `Crew.Heat`, `Crew.Wanted`, `Crew.XP`, `Coin`), the names Tabula's `blades` model uses |
| a score | the Dungeon Master's **A score happened…**: payoff, heat, a claim seized, crew xp, an entanglement; downtime opens |
| downtime | the bastion's **turn**: activities in it, **End downtime** closes it (a turn is 7 of the bastion's days) |
| downtime activities | commands rolled with the bastion's seeded dice, shown with every die and part in the log |
| entanglements | questions in the Crew tab: the Dungeon Master picks one of two, then a way out; unanswered ones take their default when downtime ends |
| faction clocks | ticked each downtime by a fortune roll on the faction's Tier; a hostile one's raid clock ends in a raid |
| a raid on the lair | OpenBastion's attack, `attack_rule` method `fitd`: the raiders and the crew each make a fortune roll (below), the results compared |
| scoundrels | the bastion's characters: stress, trauma, harm, coin, stash, xp, vice, reported for their sheets |

**The raid** (our design, from the SRD's "two parties directly opposed: a fortune roll each, then
compare"): the raiders roll their Tier, +1 die if they outscale the crew's gangs; the crew rolls
its Tier (its quality), +1 die if a gang cohort can fight (+1 more if it outscales them), +1 or
+2 for locks and alarms, +1 for quarters (the crew is at home); a hidden entrance takes a die
from the raiders, a weak hold one from the crew. A better result beats them off; the same holds
at a cost (a cohort hurt, or a room damaged); one worse, they break in (a room damaged, a cohort
hurt, coin taken, half saved by a vault); two worse, the lair is overrun (two rooms, a claim or a
hold lost, more coin).

**In the countryside site** (if a group prefers it): the hex tiles are the blocks round the lair
and the cellars its rooms; every room may stand anywhere, and laying tiles is free.

## Presets and switches

* **By the book (SRD):** the SRD's numbers.
* **Gentler heat:** a heat track of 12, no heat for being at war, 1 heat for restricted goods.
* **No entanglements:** no entanglement after a score, no faction raids.
* **Solo crew:** three activities (two at war), six upgrade boxes to start.

Switches (menu › Presets and switches): entanglements, heat, raids on the lair, vice's pull,
war, costs (off: a sandbox), the Dungeon Master approves, party play. Every number in
`params.toml` can be changed there too.

## Your own variant

Menu › Rules › Your own rules › **Start from the Forged in the Dark template**
(`rules/templates/forged`): this package without our city, in the rules editor, private to your
group. Add your crew types' claims, your factions and districts, your book's own troubles; or
turn the rooms into a ship's systems.
