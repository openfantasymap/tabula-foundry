# Changelog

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
