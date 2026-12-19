# Changelog

## 0.3.0

**The scribe.** The Table tab has a **Scribe** section for the GM. The
[scribe](https://github.com/openfantasymap/scribe) transcribes the table and works out who spoke
(Tabula's integrations/ttt.md):

- **Start and stop.** The GM picks the table's languages, whether the transcript is kept in the
  party log, and where it goes in Foundry. The module makes the scribe an app token for this
  party only, opens the session and announces it in the log (`session.start`, no secrets in it).
  Stop ends the session and revokes the token.
- **The microphone.** A QR code for the TTT app on the phone in the middle of the table, and its
  link to copy.
- **The seats.** Each seat's listen link to copy, and whether its device is listening.
- **The live transcript.** Lines a few seconds after they are said, each speaker in their colour,
  "?" where the scribe is not sure. Click a name to say who really spoke: the scribe relabels
  the line (and the rest of an unknown voice's lines) and logs the correction.
- **In Foundry.** A journal entry per session for the GMs (the default), or a chat card per line
  for the GMs and the speaker's players, or nothing (the setting *Scribe: the transcript in
  Foundry*).
- **Errors in words.** The scribe down or busy, no party, an expired sign-in, a session that ended
  on the scribe.

The session is kept in the GM's browser, so a reload picks it up. New settings: *Scribe* (its
address; empty hides the section) and *Scribe: the transcript in Foundry*. The QR code is drawn
with node-qrcode's encoder (MIT), bundled in `lib/qrcode/`.

Not yet: Foundry players' clients listening for their own voices (they can use their listen
links), and Foundry's own audio and video streams as the scribe's sources.

## 0.2.0

**Bastions (OpenBastion holdings).** The Table tab has a **Bastions** section, and each bastion
opens in its own window. For every OpenBastion holding of the party it shows:

- its name, its rules, and its site (countryside, or one building);
- its facilities, with their state, order and hirelings;
- its stores, and the day and turn;
- the last report, and whether this world's replay agrees with it.

The module replays each bastion from the party log with OpenBastion's own engine and rules. They
are vendored from openfantasymap/openbastion (`vendor/openbastion`, `tools/vendor.mjs`), so the
bastion here is the same as the master's in OpenBastion.

- **The GM** can **Advance time** and **Give an order** to any facility. Both are table entries
  (`time.advance`, `holding.order`), and the holding runs them.
- **A player** can **Propose an order** for a facility of their own character. It waits in the
  GM's **Pending** list; once accepted, it is committed as that character's order.
- **One building:** a floor plan of each storey, drawn by OpenBastion's own storey renderer (the
  black-and-white plans of its printed sheet).
- **A crew's lair** (the Crew and Lair rules, at a Blades in the Dark table) shows Tier, hold,
  rep, heat, wanted level, coin and crew xp. The GM has **A score happened…**: a `score` order,
  with a preview of the payoff and heat, and optionally a score on the table's calendar.
- **Open in OpenBastion** opens the party's table there (`?party=`), set in the module settings.

**Linking a party.** "Link a party" lists your parties from the server: the ones you master, and
the ones you play in, which cannot be picked. This needs Lilienstern's new
`GET /tabula/parties?mine=1`. On an older server, the dialog offers the parties linked before in
this browser, as in 0.1.

**Signing in.**

- **Sign in with a code** first asks the identity provider whether this application allows it.
  When it does not (today, Zitadel answers `unauthorized_client` for AOTM's application), a
  dialog says so at once and shows no code that could never work. It says what an administrator
  turns on, and offers the other ways.
- **Paste a token** has a short "How do I get my token?" with the steps.
- **Before the sign-in ends:** the token is refreshed shortly before it ends, if a refresh token
  is kept. Otherwise the GM is warned 15 minutes ahead, and the Table tab says when it ends.

**Rolls.** Roll buttons now work on request cards that Foundry draws while it loads: a player who
joins after the request used to get a "Roll" button that did nothing.

**Sealed handouts.** The Send a handout dialog says, for each seat, whether its player has device
keys: on AOTM's apps the handout is sealed for every one of their devices. After sending, the GM
is told which seats have no keys and read it in Foundry only. The security limit is now spelled
out in the README and in Tabula's integrations/foundry.md.

**Fixes.**

- A sign-in application id saved as a number, which lost its last digits
  (`336784454796257300`), is read as AOTM's id again.
- Dialogs are wide enough for all their buttons.

**Elsewhere** (each in its own repository, released separately):

- **Lilienstern:** `GET /tabula/parties`.
- **AOTM** (charsheet, `bureau`):
  - the master's view counts a roll for the seat named in its body, so a Foundry player's roll,
    sent from the GM's client, shows as "rolled";
  - a master's receipt that names a character counts for that character's seat.
- **OpenBastion:**
  - the replay shared with other readers (`js/replay.js`);
  - a crew's lair at a Blades table;
  - a standalone storey renderer (`js/storeyplan.js`);
  - `?party=` links.

**Foundry 13.** The code was reviewed for v13 (ApplicationV2, the sidebar's tabs, the chat hook,
the settings window, `foundry.utils`). The fake-Foundry tests cover both sidebars. This release
was tested live on Foundry 12 only (see the README).

## 0.1.2

- **Send a handout** to a seat played in Foundry now reaches that player. The module used to
  skip handouts from its own world, so the player got no journal entry. Now each one becomes a
  journal entry in the *Tabula* folder, just as a handout from AOTM does. Sealed handouts are
  visible only to the players they are for. The GM's Handouts list shows them, and a reload
  makes nothing twice.
- A journal entry or page shown to chosen players is now sealed for their seats. Before, if those
  players were all of the world's Foundry players, it went public to the whole table, AOTM
  players included. Only **All Players** makes it public, AOTM seats included.

## 0.1.1 (first version)

- The Table tab in the sidebar (Foundry 12 and 13). It shows:
  - the connection;
  - the party and its seats;
  - the calendar, with Advance time;
  - holdings;
  - pending requests (Accept, Refuse);
  - handouts;
  - the history.
- Sign-in with an AOTM account: by a code (device flow), by a sign-in window, or by pasting a
  token. The sign-in is kept in the GM's browser only.
- The GM links the world to a party: by its id, one linked before, or a new one. The GM also
  links actors to seats, choosing where each sheet is kept (Foundry or AOTM), and makes
  invitations.
- Actors and the table:
  - changes go both ways, through the slot tables of D&D 5e, Blades, STA, PF1e, PF2e, CoC7,
    Scum and Villainy and Mothership;
  - transfers between characters;
  - no echoes, and nothing is applied twice across reloads.
- Rolls:
  - linked actors' rolls go to the table;
  - roll requests come with a Roll button;
  - AOTM players' rolls appear as chat cards.
- Handouts: shown journal entries go to the table, sealed when shown to some players. The
  table's handouts become journal entries, visible only to the players they are for.
- Receipts (applied, refused, seen) for sheets Foundry holds.
- One writer among the GMs. Players see a clear state when no GM is connected, and an
  "offline, retrying…" state while the server can't be reached; changes made meanwhile are
  kept and sent later.
- English and Italian.
