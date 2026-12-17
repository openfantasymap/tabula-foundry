# Tabula for Foundry VTT

Makes a Foundry VTT world a client of [Tabula](https://github.com/openfantasymap/table-protocol),
the shared table protocol. A Lilienstern server keeps the party's log. Players in Foundry and
players on AOTM's phone sheets then sit at the same table and share the same log:

- **Characters.** Changes to characters go both ways, each in its own sheet format.
- **Rolls.** Roll requests and their results appear in Foundry's chat and on the phones.
- **Handouts.** A handout reaches everyone, or is sealed for one player.
- **The table.** The calendar, the party's holdings and the players' requests are in the new
  **Table** tab of Foundry's sidebar.

It runs on Foundry **13**, and on **12**. It is in English and Italian.

<p>
<img src="docs/screenshots/table-tab.png" alt="The Table tab of a connected world: the party's seats, the calendar, pending requests, handouts and the history with receipts" height="560">
<img src="docs/screenshots/roll-request.png" alt="A roll request in Foundry's chat, with each seat's answer and a Roll button for the player" height="560">
</p>

![Linking actors to seats, with where each sheet is kept](docs/screenshots/link-actors.png)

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
   - **Paste a token.** Paste a sign-in token copied from AOTM.

   The sign-in is kept in your browser only, never in the world.
2. **Link a party.** Press **Link a party**. Then do one of these:
   - type the party's id (AOTM shows it on the party's page);
   - pick a party you linked before;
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

**Secrets in Foundry.** A sealed handout is sealed on the table's server and on the players'
other devices. Inside Foundry, its journal entry is limited to the players it is for, as any
GM-secret journal entry is. Foundry still sends world documents to every client.

**https.** Sealed handouts and the sign-in window need a secure page: https, or localhost.
Over plain http, handouts go public only. Use the code, or paste a token, to sign in.

## Develop

- `node --test test/*.test.mjs` runs the unit tests (Node 22), with a minimal fake Foundry.
- `node tools/vendor.mjs` refreshes `vendor/` from its sources. `vendor/VENDOR.md` lists
  them: Tabula's reference library and models, and AOTM's slot tables and helpers.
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
