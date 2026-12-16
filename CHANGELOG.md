# Changelog

## 0.1.1

- The module's id is now `tabula-foundry`, the same as its package on foundryvtt.com (it was `tabula`). Its folder, settings, socket channel and flags follow the id: a world that used 0.1.0 enables the module again under the new name and links its party and actors again.

## 0.1.0 (first version)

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
