# Tabula for Foundry VTT

Makes a Foundry VTT world a client of [Tabula](https://github.com/openfantasymap/table-protocol),
the shared table protocol. A Lilienstern server keeps the party's log. Players in Foundry and
players on AOTM's phone sheets then sit at the same table and share the same log:

- **Characters.** Changes to characters go both ways, each in its own sheet format.
- **Rolls.** Roll requests and their results appear in Foundry's chat and on the phones.
- **Handouts.** A handout reaches everyone, or is sealed for one player.
- **The table.** The calendar, the party's holdings and the players' requests are in the new
  **Table** tab of Foundry's sidebar.
- **Bastions.** The party's [OpenBastion](https://www.fantasymaps.org/openbastion/) holdings appear
  in Foundry. Each one shows its facilities, orders, hirelings and stores, floor plans for a
  bastion of one building, and Tier, heat and coin for a crew's lair. The GM gives orders and
  lets time pass; players propose orders for their own facilities.
- **The scribe.** The GM starts the [scribe](https://github.com/openfantasymap/scribe) from the
  Table tab: a phone in the middle of the table (the TTT app) scans its QR code, and the table's
  talk becomes a live transcript that knows who speaks, kept in the party log and, if the GM
  wants, in a journal entry or chat cards.

It runs on Foundry **12** and **13**, in English and Italian. Version 0.2 was tested live on
Foundry 12 only; for 13 see "Foundry 13" below.

<p>
<img src="docs/screenshots/table-tab.png" alt="The Table tab of a connected world: the party's seats, the calendar, pending requests, handouts and the history with receipts" height="560">
<img src="docs/screenshots/roll-request.png" alt="A roll request in Foundry's chat, with each seat's answer and a Roll button for the player" height="560">
</p>

![Linking actors to seats, with where each sheet is kept](docs/screenshots/link-actors.png)

![A bastion in Foundry: its facilities with their orders and hirelings, its stores, and OpenBastion's report after a week, which this world's replay agrees with](docs/screenshots/bastion.png)

![A crew's lair at a Blades in the Dark table: the floor plan of its storey, drawn by OpenBastion's own renderer, and the report of a downtime](docs/screenshots/bastion-lair.png)

## Install

In Foundry's setup screen, go to *Add-on Modules › Install Module*. Paste this manifest URL:

```
https://github.com/openfantasymap/tabula-foundry/releases/latest/download/module.json
```

Then turn on **Tabula for Foundry VTT** in the world (*Game Settings › Manage Modules*).

## Use

Only the GM does the setup. Players have nothing to install or configure.

1. **Sign in.** Open the **Table** tab (the group icon in the sidebar) and press **Sign in**.
   Sign in with the AOTM account that is the party's master. There are three ways:
   - **Sign in with a code.** Open the link it shows on any device, sign in, and type the code.
     This works whatever the address of your Foundry server. It needs the AOTM application at
     the identity provider to allow the *device code* grant (see "For administrators").
   - **Sign-in window.** A pop-up window. This works only when the identity provider lists
     `https://<your Foundry>/modules/tabula-foundry/oidc-callback.html` among the application's
     redirect addresses.
   - **Paste a token.** Paste a sign-in token copied from AOTM. The dialog's "How do I get my
     token?" says how: sign in to AOTM in the same browser, open its console, and run the line
     it shows. AOTM will have a "Copy my Tabula token" link for this.

   The sign-in is kept in your browser only, never in the world. If the identity provider
   refuses sign-in with a code for this application, the module says so before showing any
   code, and offers the other ways. When a refresh token is kept, the module refreshes the
   sign-in before it ends. Otherwise it warns the GM 15 minutes ahead.
2. **Link a party.** Press **Link a party**. Then do one of these:
   - pick one of **your parties**. The list shows the parties you master, and the ones you play
     in, which only their master can link. With an older Lilienstern, without
     `GET /tabula/parties`, it shows the parties you linked before from this browser;
   - type the party's id (AOTM shows it on the party's page);
   - **Create** a new party.
3. **Link actors.** Press **Link actors** and pick the Foundry actor of each seat. Then choose
   where its sheet is kept:
   - **Foundry** (the default): the table's changes are applied to the actor, and Foundry
     answers for it with receipts.
   - **AOTM**: the actor mirrors the player's AOTM sheet. When a Foundry player changes a value
     the GM decides (coin, experience…), the change waits in the GM's **Pending** list for
     **Accept** or **Refuse**.

   **Make an invitation** gives you a one-time code for a new player, who takes the seat with
   it from AOTM.

From then on:

| In Foundry | At the table (log) |
|---|---|
| the GM changes a linked actor: hit points, conditions, experience, money, items | `event.raise` with the canonical effects |
| an item or money passes from one linked actor to another | `resource.transfer` |
| a roll on a linked actor (from its sheet, or the **Roll** button of a request) | `roll.result`, answering an open request |
| **Ask a roll** (Table tab, or `/tabula ask` in chat) | `roll.request` to the seats chosen |
| a journal entry shown to players (or **Send a handout**) | `handout.send`: public to the whole table only when shown to **All Players** (or sent to **Everyone**); otherwise sealed for the seats of the players it is shown or sent to |
| **Advance time** | `time.advance` in the model's units (days, scores, missions…) |
| the GM's chat (off by default) | `chat.message` |

| At the table | In Foundry |
|---|---|
| changes to a linked character (the GM's, or an accepted request) | the actor's source values, written once (each actor keeps a stamp of the last entry it reflects) |
| an AOTM player's roll | a chat card |
| a roll request | a chat card with a **Roll** button for the player of each seat asked |
| a player's request | **Pending** in the Table tab: **Accept** or **Refuse** |
| a handout, also one sent from Foundry | a journal entry in the *Tabula* folder, visible only to the players it is for when sealed, and listed in the Table tab |
| a holding's report (OpenBastion…), time passing | the Table tab, and a short chat notice |
| an OpenBastion holding (`openbastion/1`) | the **Bastions** section and window, replayed with OpenBastion's own engine |

**Bastions.** Each OpenBastion holding of the party gets a card in the Table tab. Its window
(**Open**) shows:

- the facilities, with their state, current order and hirelings;
- the stores, the day and the turn;
- the last report, and whether this world's replay of the bastion agrees with it;
- for a bastion of one building, a floor plan of each storey;
- for a crew's lair (Crew and Lair rules at a Blades in the Dark table): Tier, hold, rep, heat,
  wanted level, coin and crew xp.

The module replays each bastion from the party log with OpenBastion's own engine and rules,
copied into `vendor/openbastion`. Nothing about bastions has to be set up.

- **The GM:**
  - **Give an order** to any facility (a `holding.order`);
  - **Advance time** (a `time.advance`: the bastion runs its days, or for a crew's lair, a
    downtime phase is a turn);
  - for a crew, **A score happened…** (a `score` order, with a preview of the payoff and heat).
- **A player** proposes an order for a facility of their own character. It waits in the GM's
  **Pending** list, and once accepted it goes to the table as that character's order.
- **OpenBastion does the work.** The master's OpenBastion carries out the orders and reports
  after each advance, and the report shows here. **Open in OpenBastion** opens the party's table
  in OpenBastion. Its address is a module setting.

**Who sees a shown journal entry.** Showing an entry or a page to chosen players (Foundry's
*Show Players* dialog with players ticked, or `Journal.show` with `users`) seals it for the
seats those players play, even when they are all of the world's Foundry players. Players who
sit only on AOTM never get it. Only **All Players** makes it public to the whole table,
AOTM seats included: the GM chose everyone. Without `force` or `users`, `Journal.show` goes to
the players who may see the entry, sealed for their seats.

**Switches.** Each direction can be turned off in the module settings:

- actors to the table;
- the table to actors;
- rolls;
- handouts;
- GM chat.

**One GM talks to the table.** When several GMs are connected, one of them is elected: a
signed-in GM first, then the lowest user id. Players' clients reach that GM through Foundry
itself.

**The scribe.** The **Scribe** section of the Table tab (the GM's) transcribes the table and works
out who spoke (Tabula's
[integrations/ttt.md](https://github.com/openfantasymap/table-protocol/blob/main/integrations/ttt.md)):

1. Pick the languages spoken at the table, whether the transcript is kept in the party log, and
   where it goes in Foundry: nowhere, a chat card per line (whispered to the GMs and the speaker's
   players), or a journal entry per session (GMs only). Then **Start the scribe**.
2. Scan the QR code with the TTT app on a phone in the middle of the table (or copy its link to
   that phone). It is the microphone.
3. Players with their AOTM sheet open get "Listen for my voice" there: their phone tells the
   scribe when they speak (only how loud, never sound or words). Anyone else can be sent their
   own listen link from the list of seats, which shows whose device is listening.
4. Lines appear a few seconds after they are said, with the speaker's name; "?" marks a speaker
   the scribe is not sure of. Click a name to say who really spoke.
5. **Stop the scribe** ends the session and revokes the scribe's access to the party.

The module makes the scribe an app token for this party only (it may append transcripts and read
the roster), so the scribe never holds the GM's own sign-in. The session is kept in the GM's
browser, so a reload picks it up again. The GM client that talks to the table runs it. Foundry
players' own clients don't listen for their voices yet (they can use the listen links), and
Foundry's own audio and video streams are not used as sources yet (a possible later step: one
stream per user would need no attribution at all).

**No GM connected?** Players see "No GM connected". Their rolls on request cards are kept in
the chat and sent when a GM comes.

**The server can't be reached?** The tab says "Offline, retrying…". Changes made meanwhile are
kept in the GM's browser and sent when the server is back.

**Systems.** Changes to characters follow the slot tables of AOTM's character sheet:

- D&D 5e (`dnd5e`);
- Blades in the Dark (`blades-in-the-dark`);
- Star Trek Adventures (`sta`);
- Pathfinder 1e (`pf1`);
- Pathfinder 2e (`pf2e`);
- Call of Cthulhu 7e (`CoC7`);
- Scum and Villainy;
- Mothership (`mosh`).

Other systems still get rolls, roll requests, chat, handouts and the calendar.

## For administrators

**Lilienstern.** The server must take pages from any origin on Tabula's routes, with
`LIL_TABULA_ANY_ORIGIN=on`. Foundry servers live at addresses nobody can list in advance.
See `docs/TABULA.md` in sirmmo/lilienstern.

**Sign-in with a code.** AOTM's application (`336784454796257311`) already answers device
authorization requests, but its token endpoint refuses the grant. To turn it on, do one of
these:

- In Zitadel, tick **Device Code** among that application's grant types.
- Make a native application for Tabula for Foundry VTT with the device code grant. Add its
  client id to Lilienstern's `LIL_TABULA_AUDIENCES`, and set it in the module's settings
  (*Sign-in application*).

**Secrets in Foundry: the limit.** A sealed handout is encrypted for the GM's devices and for
every device its players have published keys from (AOTM's apps, OpenBastion, another Foundry
world). On the table's server and in the log it is ciphertext only.

A player who plays only in Foundry has no device keys: the GM's Foundry is the only device they
use. Their handout is still addressed to their seat (the log says it was for them), but no
sealed copy exists for them. The GM's browser opens it and writes it into a journal entry that
only they (and the GMs) may observe. The Send a handout dialog shows which seats have keys, and
the GM is told after sending.

Inside Foundry, that permission hides the entry from other players' screens, like any
GM-secret journal entry. **It is not encryption.** Foundry's server sends every world document
to every connected client, so another player with the browser's developer tools could read it.
Use AOTM for a secret that must stay secret from the other players at the same Foundry world.

**The scribe.** The setting *Scribe* is its address (`https://scribe.fantasymaps.org`; empty hides
the section). The scribe must list the table's server among those it writes to
(`SCRIBE_LILIENSTERN`). The QR code is drawn by node-qrcode's encoder, bundled in `lib/qrcode/`
(MIT).

**https.** Sealed handouts and the sign-in window need a secure page: https, or localhost.
Over plain http, handouts go public only. Use the code, or paste a token, to sign in.

## Foundry 13

The code was reviewed for Foundry 13:

- the Table tab is an `AbstractSidebarTab` added to `Sidebar.TABS`;
- the dialogs and the Bastion window are `ApplicationV2`;
- the chat cards use `renderChatMessageHTML`;
- the settings window is found where v13 keeps it;
- `loadTemplates` is used from `foundry.applications.handlebars`;
- there are no global classes that v13 removed.

The fake-Foundry tests build the tab on both sidebars. Version 0.1 was played end to end on
Foundry 13 (Blades). Version 0.2 was tested live on Foundry 12.343 only: the Bastion window, the
new dialogs and the party picker have not run on a real Foundry 13.

## Develop

- `node --test test/*.test.mjs` runs the unit tests (Node 22), with a minimal fake Foundry.
- `node tools/vendor.mjs` refreshes `vendor/` from its sources. `vendor/VENDOR.md` lists them:
  - Tabula's reference library and models;
  - AOTM's slot tables and helpers;
  - OpenBastion's engine, its replay, its storey renderer and its rules packages.
- The design is in Tabula's
  [integrations/foundry.md](https://github.com/openfantasymap/table-protocol/blob/main/integrations/foundry.md).

**Releasing.** Set `version` in `module.json` and push a tag `vX.Y.Z`. The *Release* workflow
then runs the tests and builds `module.zip`. It publishes `module.zip` and a versioned
`module.json` on the GitHub release. If the `FOUNDRY_RELEASE_TOKEN` secret is set, it also
announces the release on foundryvtt.com.

## Licence

GPL-3.0-or-later (see `LICENSE`). Tabula's models and AOTM's slot tables carry field names and
structure, not rules text. Game names are used only to say which systems the module works
with.
