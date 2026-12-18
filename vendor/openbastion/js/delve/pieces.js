// Copied from OpenDelve (https://github.com/sirmmo/opendelve, js/pieces.js, GPL-3.0-or-later) at 8874658, unchanged but for this line.
// Piece catalogue.
//
// The board is a square grid. A piece covers w x h cells; x grows east (+x in 3D) and y grows
// south (+z in 3D). Directions: 0 east, 1 south, 2 west, 3 north. A door is an opening on one
// side of one of the piece's cells: [x, y, dir] in the piece's own (unturned) layout.
//
// Sizes and doors were measured from the Kenney meshes (tools/ports.py): one cell is 4 model
// units, corridors are 1x1 and rooms open in the middle of each open side.

export const E = 0, S = 1, W = 2, N = 3;

// The cells of a w x h rectangle without its north-east corner (nw x nh cells): an L.
function notched(w, h, nw, nh) {
  const out = [];
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (!(x >= w - nw && y < nh)) out.push([x, y]);
  return out;
}

export const PIECES = {
  corridor: { model: 'corridor', w: 1, h: 1, doors: [[0, 0, E], [0, 0, W]], room: null },
  corner: { model: 'corridor-corner', w: 1, h: 1, doors: [[0, 0, W], [0, 0, N]], room: null },
  junction: { model: 'corridor-junction', w: 1, h: 1, doors: [[0, 0, E], [0, 0, W], [0, 0, N]], room: null },
  crossing: { model: 'corridor-intersection', w: 1, h: 1, doors: [[0, 0, E], [0, 0, S], [0, 0, W], [0, 0, N]], room: null },
  deadend: { model: 'corridor-end', w: 1, h: 1, doors: [[0, 0, E]], room: null },

  small: { model: 'room-small', w: 3, h: 3, doors: [[2, 1, E], [1, 2, S], [0, 1, W], [1, 0, N]], room: 'storeroom' },
  small_b: { model: 'room-small-variation', w: 3, h: 3, doors: [[2, 1, E], [1, 2, S], [0, 1, W], [1, 0, N]], room: 'storeroom' },
  cornerroom: { model: 'room-corner', w: 3, h: 3, doors: [[0, 1, W], [1, 0, N]], room: 'guardroom' },
  wide: { model: 'room-wide', w: 5, h: 3, doors: [[4, 1, E], [2, 2, S], [0, 1, W], [2, 0, N]], room: 'armoury' },
  wide_b: { model: 'room-wide-variation', w: 5, h: 3, doors: [[4, 1, E], [0, 1, W]], room: 'crypt' },
  large: { model: 'room-large', w: 5, h: 5, doors: [[4, 2, E], [2, 4, S], [0, 2, W], [2, 0, N]], room: 'hall' },
  large_b: { model: 'room-large-variation', w: 5, h: 5, doors: [[4, 2, E], [2, 4, S], [0, 2, W], [2, 0, N]], room: 'hall' },

  // Ancient rooms: the same Kenney rooms, standing in the ruins of an older people
  // (js/ruins.js dresses them with Quaternius' ruins).
  library: { model: 'room-wide-variation', w: 5, h: 3, doors: [[4, 1, E], [0, 1, W]], room: 'library' },
  shrine: { model: 'room-corner', w: 3, h: 3, doors: [[0, 1, W], [1, 0, N]], room: 'shrine' },
  gallery: { model: 'room-wide', w: 5, h: 3, doors: [[4, 1, E], [2, 2, S], [0, 1, W], [2, 0, N]], room: 'gallery' },

  // Monster homes: rooms that monsters move into once what they need is near (HOMES below).
  // Each keeps to one style: the dead to dressed stone, orcs and their mushrooms to caves.
  ossuary: { model: 'room-small-variation', w: 3, h: 3, doors: [[2, 1, E], [1, 2, S], [0, 1, W], [1, 0, N]], room: 'ossuary', style: 'dungeon' },
  pit: { model: 'room-corner', w: 3, h: 3, doors: [[0, 1, W], [1, 0, N]], room: 'pit', style: 'cave' },
  coffins: { model: 'room-wide-variation', w: 5, h: 3, doors: [[4, 1, E], [0, 1, W]], room: 'coffins', style: 'dungeon' },
  warren: { model: 'room-large-variation', w: 5, h: 5, doors: [[4, 2, E], [2, 4, S], [0, 2, W], [2, 0, N]], room: 'warren', style: 'cave' },
  grove: { model: 'room-small', w: 3, h: 3, doors: [[2, 1, E], [1, 2, S], [0, 1, W], [1, 0, N]], room: 'grove', style: 'cave' },

  // Furnished rooms of the rest of the dungeon. Some use the kits' rooms; the others (`built`)
  // have shapes the kits don't: js/view.js builds them from the kit's template floors, wall
  // panels, rounded corners and pillars, cell by cell, as the kits' own rooms are made. `cells`
  // lists the cells of a piece that isn't a whole rectangle (in its unturned layout); `gaps` are
  // cells with no floor.
  kitchen: { model: 'built-kitchen', built: true, w: 5, h: 5, cells: notched(5, 5, 2, 2), doors: [[4, 3, E], [2, 4, S], [1, 0, N]], room: 'kitchen', shape: 'L-shaped' },
  feast: { model: 'built-feast', built: true, w: 7, h: 5, doors: [[6, 2, E], [3, 4, S], [0, 2, W], [3, 0, N]], room: 'feast' },
  barracks: { model: 'built-barracks', built: true, w: 7, h: 3, doors: [[6, 1, E], [0, 1, W]], room: 'barracks' },
  forge: { model: 'room-small', w: 3, h: 3, doors: [[2, 1, E], [1, 2, S], [0, 1, W], [1, 0, N]], room: 'forge' },
  prison: { model: 'room-wide-variation', w: 5, h: 3, doors: [[4, 1, E], [0, 1, W]], room: 'prison', style: 'dungeon' },
  vault: { model: 'built-vault', built: true, w: 3, h: 3, doors: [[1, 2, S]], room: 'vault', style: 'dungeon' },
  chapel: { model: 'built-chapel', built: true, w: 5, h: 3, doors: [[0, 1, W], [1, 2, S]], room: 'chapel', style: 'dungeon' },
  lake: { model: 'built-lake', built: true, w: 5, h: 5, doors: [[4, 2, E], [2, 4, S], [0, 2, W], [2, 0, N]], room: 'lake', style: 'cave' },
  grotto: { model: 'room-corner', w: 3, h: 3, doors: [[0, 1, W], [1, 0, N]], room: 'grotto', style: 'cave' },
  mine: { model: 'built-mine', built: true, w: 7, h: 3, doors: [[6, 1, E], [0, 1, W], [3, 0, N]], room: 'mine', style: 'cave' },
  chasm: { model: 'built-chasm', built: true, w: 5, h: 3, gaps: [[2, 0], [2, 1], [2, 2]], doors: [[4, 1, E], [0, 1, W]], room: 'chasm', style: 'cave' },

  // The way in: stairs coming down from the surface, open to the north.
  stairs: { model: 'stairs', w: 1, h: 2, doors: [[0, 0, N]], room: null },

  // Part of an imported One Page Dungeon map; its shape is stored on the piece.
  ruin: { model: null, w: 1, h: 1, doors: [], room: null },
};

export const STYLES = ['dungeon', 'cave'];

// What the dungeon's diggers bring, with relative weights.
export const BAG = [
  { kind: 'corridor', w: 16 },
  { kind: 'corner', w: 12 },
  { kind: 'junction', w: 7.5 },
  { kind: 'crossing', w: 3 },
  { kind: 'deadend', w: 4 },
  { kind: 'small', w: 3.6 },
  { kind: 'small_b', w: 2.2 },
  { kind: 'cornerroom', w: 3 },
  { kind: 'wide', w: 2.2 },
  { kind: 'wide_b', w: 1.8 },
  { kind: 'large', w: 1.2 },
  { kind: 'large_b', w: 0.9 },
  { kind: 'library', w: 2.6 },
  { kind: 'shrine', w: 2.8 },
  { kind: 'gallery', w: 1.6 },
  { kind: 'ossuary', w: 1.6 },
  { kind: 'pit', w: 1.4 },
  { kind: 'coffins', w: 0.9 },
  { kind: 'warren', w: 0.9 },
  { kind: 'grove', w: 1.8 },
  { kind: 'kitchen', w: 0.9 },
  { kind: 'feast', w: 0.6 },
  { kind: 'barracks', w: 0.9 },
  { kind: 'forge', w: 1.2 },
  { kind: 'prison', w: 1.0 },
  { kind: 'vault', w: 0.9 },
  { kind: 'chapel', w: 0.7 },
  { kind: 'lake', w: 0.8 },
  { kind: 'grotto', w: 1.0 },
  { kind: 'mine', w: 0.9 },
  { kind: 'chasm', w: 1.0 },
];

// A room with every door joined is finished and gets furnished. Ancient rooms are found already
// in ruins; finished, they give up their finds.
export const ROOMS = {
  storeroom: { name: 'Storeroom', pts: 6, tiles: 1 },
  guardroom: { name: 'Guardroom', pts: 6, tiles: 1 },
  armoury: { name: 'Armoury', pts: 10, tiles: 1, plural: 'Armouries' },
  crypt: { name: 'Crypt', pts: 10, tiles: 1 },
  hall: { name: 'Great hall', pts: 16, tiles: 2 },
  library: { name: 'Lost library', pts: 10, tiles: 1, ancient: true, plural: 'Lost libraries' },
  shrine: { name: 'Shrine', pts: 8, tiles: 1, ancient: true },
  gallery: { name: 'Fallen gallery', pts: 12, tiles: 1, ancient: true, plural: 'Fallen galleries' },
  ossuary: { name: 'Ossuary', pts: 6, tiles: 1, plural: 'Ossuaries' },
  pit: { name: 'Burial pit', pts: 6, tiles: 1 },
  coffins: { name: 'Coffin hall', pts: 8, tiles: 1 },
  warren: { name: 'Orc warren', pts: 10, tiles: 1 },
  grove: { name: 'Mushroom grove', pts: 6, tiles: 1 },
  kitchen: { name: 'Kitchen', pts: 10, tiles: 1 },
  feast: { name: 'Feasting hall', pts: 18, tiles: 2 },
  barracks: { name: 'Barracks', pts: 12, tiles: 1, plural: 'Barracks' },
  forge: { name: 'Forge', pts: 8, tiles: 1 },
  prison: { name: 'Prison', pts: 8, tiles: 1 },
  vault: { name: 'Vault', pts: 8, tiles: 1 },
  chapel: { name: 'Chapel', pts: 10, tiles: 1 },
  lake: { name: 'Underground lake', pts: 14, tiles: 1 },
  grotto: { name: 'Crystal grotto', pts: 10, tiles: 1 },
  mine: { name: 'Mine', pts: 8, tiles: 2 },
  chasm: { name: 'Chasm', pts: 8, tiles: 1, plural: 'Chasms' },
};

// Who lives where. A finished home fills once each of its `needs` (a list of alternatives) is
// met by a finished room within HOME_REACH steps: a room type, 'treasure' (any treasure room),
// or another home that has filled. Orcs and the dead won't settle within HOSTILE_REACH steps of
// each other's homes; a home waits until it can fill, and a filled home never empties. A
// finished ancient room from depth 6 down with no filled home within HOSTILE_REACH is haunted
// by ghosts, who like the quiet and the dark. Every monster that moves in is worth glory.
export const HOME_REACH = 3;
export const HOSTILE_REACH = 2;
export const HOMES = {
  ossuary: { mob: 'skeleton', n: 3, pts: 8, tiles: 1, kin: 'dead', needs: [['crypt', 'storeroom']] },
  pit: { mob: 'zombie', n: 3, pts: 8, tiles: 1, kin: 'dead', needs: [['storeroom'], ['crypt', 'ossuary']] },
  coffins: { mob: 'vampire', n: 1, pts: 14, tiles: 1, kin: 'dead', needs: [['treasure', 'vault'], ['ossuary', 'pit']] },
  warren: { mob: 'orc', n: 4, pts: 12, tiles: 2, kin: 'orc', needs: [['grove', 'kitchen'], ['armoury', 'guardroom', 'barracks', 'forge']] },
  prison: { mob: 'gaoler', n: 1, pts: 10, tiles: 1, kin: 'gaol', needs: [['guardroom', 'barracks']] },
  haunt: { mob: 'ghost', n: 2, pts: 6, tiles: 0, kin: 'spirit', needs: [], depth: 6 },
};
export const HOSTILE = { dead: 'orc', orc: 'dead' };
// A finished chapel hallows the ground: the dead and the ghosts won't settle within
// HOSTILE_REACH steps of it (a home that has filled stays).
export const HALLOWED = { room: 'chapel', kin: ['dead', 'spirit'] };
export const MOBS = {
  skeleton: { name: 'Skeleton', plural: 'Skeletons' },
  zombie: { name: 'Zombie', plural: 'Zombies' },
  vampire: { name: 'Vampire', plural: 'Vampires' },
  orc: { name: 'Orc', plural: 'Orcs' },
  ghost: { name: 'Ghost', plural: 'Ghosts' },
  gaoler: { name: 'Gaoler', plural: 'Gaolers' },
};

// Ancient rooms near each other found societies of scholars. Distances are counted in steps
// from piece to piece through joined doors (a room next door is 1 step away).
// Academy: a finished lost library and a finished shrine within REACH of each other.
// Archaeological Society: a finished fallen gallery with a finished lost library and a finished
// crypt (the dig) each within REACH of it. From then on every treasure found is worth FIND more.
// A room joins at most one Academy and at most one Society.
export const COMBOS = {
  academy: { name: 'Academy', pts: 15, tiles: 1, reach: 3 },
  society: { name: 'Archaeological Society', pts: 22, tiles: 2, reach: 3, find: 6 },
};

// Rooms finished this deep hold treasure.
export const TREASURE_DEPTH = 9;
export const TREASURE = { pts: 12, tiles: 0 };
