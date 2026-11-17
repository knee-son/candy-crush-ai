// Turns a level file (reference/levels/*.json) into one unified grid: [left strip][main board][right strip].
// The game-wide settings below are documented in the README ("Game settings"); keep the two in sync.

export const CANDY_COLORS = ['blue', 'orange', 'green', 'purple'];

/** Tile codes used in a level's board.grid. */
export const TILES = {
  C: { type: 'candy' },
  S1: { type: 'blocker', kind: 'swirl', layers: 1 },
  S2: { type: 'blocker', kind: 'swirl', layers: 2 },
  S3: { type: 'blocker', kind: 'swirl', layers: 3 },
  S4: { type: 'blocker', kind: 'swirl', layers: 4 },
  S5: { type: 'blocker', kind: 'swirl', layers: 5 },
  D: { type: 'blocker', kind: 'dark_spiral', layers: 1 },
  X: { type: 'void' },
};

/** Blocker kinds and their most layers. */
export const BLOCKERS = { swirl: { maxLayers: 5 }, dark_spiral: { maxLayers: 1 } };

/**
 * Used when a level omits star_thresholds (or sets it to null) or spawners.striped_rate.
 * stripedRate: cannons that drop both normal and striped candies release `count` striped candies
 * every `every` moves, shared across the level (Level 147 on the fan wiki: "Spawn 1 every 2 moves").
 */
export const DEFAULTS = { starThresholds: [6000, 12000, 18000], stripedRate: { count: 1, every: 2 } };

let nextId = 1;
export const newId = () => nextId++;

export const SCHEMA_VERSION = 2;

/** Column letters for cell references ("C2" = column C, row 2). I is skipped, as on a Go board. */
export const COLUMN_LETTERS = 'ABCDEFGHJKLMNOPQRSTUVWXYZ';

function fail(levelId, msg) {
  throw new Error(`Level ${levelId ?? '?'}: ${msg}`);
}

/** Parses a cell reference like "C2" into 0-based { x, y } on the grid as written in the file. */
export function parseCellRef(ref, levelId) {
  const m = /^([A-HJ-Z])([1-9]\d*)$/.exec(typeof ref === 'string' ? ref : '');
  if (!m) fail(levelId, `bad cell reference ${JSON.stringify(ref)} (a column letter A–H, J–Z and a row number from 1, e.g. "C2")`);
  return { x: COLUMN_LETTERS.indexOf(m[1]), y: Number(m[2]) - 1 };
}

/** Formats 0-based file-grid coordinates as a cell reference. */
export const cellRef = (x, y) => `${COLUMN_LETTERS[x]}${y + 1}`;

function parseToken(token, levelId) {
  const def = TILES[token];
  if (!def) fail(levelId, `unknown tile code "${token}" (known: ${Object.keys(TILES).join(', ')})`);
  if (def.type === 'void') return { void: true };
  // The colour is a placeholder: randomizeBoard picks the real colours at game start.
  if (def.type === 'candy') return { candy: { id: newId(), color: null, special: null } };
  if (def.type === 'blocker') return { blocker: { kind: def.kind, layers: def.layers ?? 1 } };
  fail(levelId, `tile "${token}" has unsupported type "${def.type}"`);
}

function validate(json) {
  const id = json?.id;
  if (json?.schema_version !== SCHEMA_VERSION) fail(id, `expected schema_version ${SCHEMA_VERSION}`);
  if (!Number.isInteger(id)) fail(id, '"id" must be an integer');
  if (!Number.isInteger(json.moves) || json.moves < 1) fail(id, '"moves" must be a positive integer');

  const colors = json.colors ?? CANDY_COLORS;
  const unknown = colors.filter((c) => !CANDY_COLORS.includes(c));
  if (unknown.length) fail(id, `unknown colors: ${unknown.join(', ')} (known: ${CANDY_COLORS.join(', ')})`);
  if (colors.length < 3) fail(id, 'needs at least 3 colors');

  const grid = json.board?.grid;
  if (!Array.isArray(grid) || !grid.length) fail(id, '"board.grid" must be a non-empty array of rows');
  const w = grid[0].length;
  grid.forEach((row, y) => row.length !== w && fail(id, `board row ${y + 1} has ${row.length} cells, expected ${w}`));
  if (w > COLUMN_LETTERS.length) fail(id, `board is ${w} columns wide (max ${COLUMN_LETTERS.length})`);

  if (!Array.isArray(json.objectives) || !json.objectives.length) fail(id, '"objectives" must list at least one goal');
  json.objectives.forEach((o) => {
    if (o.type !== 'clear_blocker' || o.blocker !== 'swirl') fail(id, `unsupported objective ${JSON.stringify(o)}`);
  });

  const st = json.star_thresholds;
  if (st != null && !(Array.isArray(st) && st.length === 3 && st.every((n, i) => n > (st[i - 1] ?? 0))))
    fail(id, '"star_thresholds" must be null or three increasing numbers');

  const sp = json.spawners;
  if (sp == null || typeof sp !== 'object') fail(id, '"spawners" must be an object like { "normal": ["C2"], "striped": [] }');
  if ('striped_chance' in sp)
    fail(id, '"spawners.striped_chance" was replaced by "spawners.striped_rate": { "count": 1, "every": 2 }');
  const kinds = Object.keys(sp).filter((k) => k !== 'striped_rate');
  const badKinds = kinds.filter((k) => k !== 'normal' && k !== 'striped');
  if (badKinds.length) fail(id, `unknown spawner kinds: ${badKinds.join(', ')} (known: normal, striped)`);
  kinds.forEach((k) => Array.isArray(sp[k]) || fail(id, `"spawners.${k}" must be a list of cell references`));
  const rate = sp.striped_rate;
  if (rate != null && !(Number.isInteger(rate.count) && rate.count >= 0 && Number.isInteger(rate.every) && rate.every >= 1))
    fail(id, '"spawners.striped_rate" must be { "count": <whole number ≥ 0>, "every": <moves ≥ 1> }');
}

/** Turns spawners { normal: [...refs], striped: [...refs] } into Map(x → { y, normal, striped }) on the file grid. */
function parseSpawners(json, cells) {
  const id = json.id;
  const H = cells.length;
  const W = cells[0].length;
  const out = new Map();
  for (const kind of ['normal', 'striped']) {
    for (const ref of json.spawners[kind] ?? []) {
      const { x, y } = parseCellRef(ref, id);
      if (x >= W || y >= H) fail(id, `spawner ${ref} is outside the ${W}×${H} board`);
      if (cells[y][x].void) fail(id, `spawner ${ref} is on an X (air) cell`);
      const top = cells.findIndex((row) => !row[x].void);
      if (y !== top) fail(id, `spawner ${ref} must be on the top playable cell of its column (${cellRef(x, top)})`);
      const s = out.get(x) ?? { y, normal: false, striped: false };
      s[kind] = true;
      out.set(x, s);
    }
  }
  if (!out.size) fail(id, 'the level has no spawners');
  return out;
}

export function buildLevel(json) {
  validate(json);
  const id = json.id;
  let cells = json.board.grid.map((row) => row.map((tok) => parseToken(tok, id)));
  cells.flat().forEach((c) => {
    const max = c.blocker && BLOCKERS[c.blocker.kind]?.maxLayers;
    if (c.blocker && !max) fail(id, `unknown blocker kind "${c.blocker.kind}"`);
    if (c.blocker && c.blocker.layers > max) fail(id, `${c.blocker.kind} has ${c.blocker.layers} layers (max ${max})`);
  });

  // Spawners are given as cell references on the grid as written, so read them before trimming.
  let spawners = parseSpawners(json, cells);

  // All-air border rows (above and below the board) take no space in the game.
  const rowEmpty = (row) => row.every((c) => c.void);
  const top = cells.findIndex((row) => !rowEmpty(row));
  if (top < 0) fail(id, 'the board has no playable cells');
  const bottom = cells.findLastIndex((row) => !rowEmpty(row));
  cells = cells.slice(top, bottom + 1);
  spawners = new Map([...spawners].map(([x, s]) => [x, { ...s, y: s.y - top }]));
  const W = cells[0].length;
  const H = cells.length;

  // The playable (candy) area is the span of columns that start with candies in them;
  // columns outside it are side strips.
  const candyCols = [];
  cells.forEach((row) => row.forEach((c, x) => c.candy && candyCols.push(x)));
  if (!candyCols.length) fail(id, 'the board has no candy cells');
  const mainX0 = Math.min(...candyCols);
  const mainX1 = Math.max(...candyCols);
  const colType = Array.from({ length: W }, (_, x) => (x < mainX0 ? 'left' : x > mainX1 ? 'right' : 'main'));
  cells.forEach((row) =>
    row.forEach((c, x) => {
      // A side-strip column holds candies only if it has a spawner (they arrive once its blockers clear).
      if (colType[x] !== 'main' && !c.void && !spawners.has(x)) c.noCandy = true;
    }),
  );

  const voidCol = Array.from({ length: W }, (_, x) => cells.every((row) => row[x].void));

  let swirlLayers = 0;
  cells.flat().forEach((c) => {
    if (c.blocker?.kind === 'swirl') swirlLayers += c.blocker.layers;
  });
  let goal = json.objectives[0].count;
  if (goal > swirlLayers) {
    console.warn(`Level ${id}: goal ${goal} exceeds swirl layers on the board (${swirlLayers}); using ${swirlLayers}.`);
    goal = swirlLayers;
  }

  return {
    number: id,
    moves: json.moves,
    W,
    H,
    cells,
    colType,
    voidCol,
    spawners,
    stripedRate: json.spawners.striped_rate ?? DEFAULTS.stripedRate,
    colors: json.colors ?? CANDY_COLORS,
    goal,
    thresholds: json.star_thresholds ?? DEFAULTS.starThresholds,
  };
}
