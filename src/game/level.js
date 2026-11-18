// Turns a level file (reference/levels/*.json) into one unified grid: [left strip][main board][right strip].
// The game-wide settings below are documented in the README ("Game settings"); keep the two in sync.

export const CANDY_COLORS = ['blue', 'orange', 'green', 'purple', 'yellow', 'red'];

/** Lower-case letters that place a candy of a fixed colour (instead of `C`, a random one). */
export const COLOR_CODES = { b: 'blue', o: 'orange', g: 'green', p: 'purple', y: 'yellow', r: 'red' };
/** Suffixes for a fixed starting special: `y-h` = yellow striped (horizontal beam). */
export const SPECIAL_CODES = { h: 'h', v: 'v', w: 'wrap', f: 'fish' };

/** Base tile codes used in a level's board.grid (a cell may add `+J1`, `+H2` … overlays, see OVERLAYS). */
export const TILES = {
  C: { type: 'candy' },
  S1: { type: 'blocker', kind: 'swirl', layers: 1 },
  S2: { type: 'blocker', kind: 'swirl', layers: 2 },
  S3: { type: 'blocker', kind: 'swirl', layers: 3 },
  S4: { type: 'blocker', kind: 'swirl', layers: 4 },
  S5: { type: 'blocker', kind: 'swirl', layers: 5 },
  D: { type: 'blocker', kind: 'dark_spiral', layers: 1 },
  M: { type: 'blocker', kind: 'gum_machine', layers: 1 },
  X: { type: 'void' },
};

/** Overlays added to a base code with `+`: jelly under the cell, honey over it. */
export const OVERLAYS = {
  J1: { jelly: 1 },
  J2: { jelly: 2 },
  H1: { honey: 1 },
  H2: { honey: 2 },
  H3: { honey: 3 },
};

/** Blocker kinds and their most layers. A gum machine never loses layers; it goes when the bubblegum goal is met. */
export const BLOCKERS = { swirl: { maxLayers: 5 }, dark_spiral: { maxLayers: 1 }, gum_machine: { maxLayers: 1 } };

/** Objective kinds: what the file says → the key used in level.goals and state.goals. */
export const GOAL_KINDS = ['swirl', 'jelly', 'bubblegum'];

/** Special candies a cannon can drop, by spawner kind in the file → candy special. */
export const SPAWN_KINDS = { striped: 'striped', fish: 'fish', wrapped: 'wrap' };

/**
 * Used when a level omits star_thresholds (or sets it to null) or a spawner rate.
 * rate: cannons that drop both normal candies and a special kind release `count` of that special
 * every `every` moves, shared across the level (Level 147 on the fan wiki: "Spawn 1 every 2 moves").
 */
export const DEFAULTS = { starThresholds: [6000, 12000, 18000], rate: { count: 1, every: 2 } };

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

/** "C+J2" → a cell. The base code comes first; overlays follow, each after a `+`. */
function parseToken(token, levelId, where) {
  if (typeof token !== 'string') fail(levelId, `${where}: tile ${JSON.stringify(token)} must be a string`);
  const [base, ...mods] = token.split('+');
  let cell;
  const colour = /^([a-z])(?:-([a-z]))?$/.exec(base);
  if (colour) {
    const color = COLOR_CODES[colour[1]];
    const special = colour[2] ? SPECIAL_CODES[colour[2]] : null;
    if (!color || special === undefined)
      fail(levelId, `${where}: unknown candy code "${base}" (colours ${Object.keys(COLOR_CODES).join(' ')}, optional -h -v -w -f)`);
    cell = { candy: { id: newId(), color, special, fixed: true } };
  } else {
    const def = TILES[base];
    if (!def) fail(levelId, `${where}: unknown tile code "${base}" (known: ${Object.keys(TILES).join(', ')}, or a colour letter)`);
    if (def.type === 'void') cell = { void: true };
    // `C` gets its colour at game start (randomizeBoard).
    else if (def.type === 'candy') cell = { candy: { id: newId(), color: null, special: null } };
    else cell = { blocker: { kind: def.kind, layers: def.layers ?? 1 } };
  }
  for (const m of mods) {
    const o = OVERLAYS[m];
    if (!o) fail(levelId, `${where}: unknown overlay "+${m}" (known: ${Object.keys(OVERLAYS).map((k) => '+' + k).join(', ')})`);
    if (cell.void) fail(levelId, `${where}: "+${m}" on an X (air) cell`);
    Object.assign(cell, o);
  }
  if (cell.jelly && cell.blocker?.kind === 'gum_machine') fail(levelId, `${where}: jelly under a gum machine could never be cleared`);
  return cell;
}

const rateOk = (r) => Number.isInteger(r.count) && r.count >= 0 && Number.isInteger(r.every) && r.every >= 1;

/** Objective in the file → { kind, count }. */
function parseObjective(o, id) {
  const n = o?.count;
  if (!Number.isInteger(n) || n < 1) fail(id, `objective ${JSON.stringify(o)} needs a positive whole "count"`);
  if (o.type === 'clear_blocker' && o.blocker === 'swirl') return { kind: 'swirl', count: n };
  if (o.type === 'clear_jelly') return { kind: 'jelly', count: n };
  if (o.type === 'collect' && o.item === 'bubblegum') return { kind: 'bubblegum', count: n };
  fail(id, `unsupported objective ${JSON.stringify(o)} (known: clear_blocker swirl, clear_jelly, collect bubblegum)`);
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
  const kinds = json.objectives.map((o) => parseObjective(o, id).kind);
  if (new Set(kinds).size !== kinds.length) fail(id, 'each objective kind may appear only once');

  const st = json.star_thresholds;
  if (st != null && !(Array.isArray(st) && st.length === 3 && st.every((n, i) => n > (st[i - 1] ?? 0))))
    fail(id, '"star_thresholds" must be null or three increasing numbers');

  const sp = json.spawners;
  if (sp == null || typeof sp !== 'object') fail(id, '"spawners" must be an object like { "normal": ["C2"], "striped": [] }');
  if ('striped_chance' in sp)
    fail(id, '"spawners.striped_chance" was replaced by "spawners.striped_rate": { "count": 1, "every": 2 }');
  const rateKeys = Object.keys(SPAWN_KINDS).map((k) => `${k}_rate`);
  const lists = Object.keys(sp).filter((k) => !rateKeys.includes(k));
  const bad = lists.filter((k) => k !== 'normal' && !SPAWN_KINDS[k]);
  if (bad.length) fail(id, `unknown spawner kinds: ${bad.join(', ')} (known: normal, ${Object.keys(SPAWN_KINDS).join(', ')})`);
  lists.forEach((k) => Array.isArray(sp[k]) || fail(id, `"spawners.${k}" must be a list of cell references`));
  rateKeys.forEach((k) => sp[k] != null && !rateOk(sp[k]) && fail(id, `"spawners.${k}" must be { "count": <whole number ≥ 0>, "every": <moves ≥ 1> }`));
}

/** Turns spawners { normal: [...refs], striped: [...], fish: [...], wrapped: [...] } into Map(x → { y, normal, striped, fish, wrap }). */
function parseSpawners(json, cells) {
  const id = json.id;
  const H = cells.length;
  const W = cells[0].length;
  const out = new Map();
  const kinds = { normal: 'normal', ...SPAWN_KINDS };
  for (const [fileKind, flag] of Object.entries(kinds)) {
    for (const ref of json.spawners[fileKind] ?? []) {
      const { x, y } = parseCellRef(ref, id);
      if (x >= W || y >= H) fail(id, `spawner ${ref} is outside the ${W}×${H} board`);
      if (cells[y][x].void) fail(id, `spawner ${ref} is on an X (air) cell`);
      const top = cells.findIndex((row) => !row[x].void);
      if (y !== top) fail(id, `spawner ${ref} must be on the top playable cell of its column (${cellRef(x, top)})`);
      const s = out.get(x) ?? { y, normal: false, striped: false, fish: false, wrap: false };
      s[flag] = true;
      out.set(x, s);
    }
  }
  if (!out.size) fail(id, 'the level has no spawners');
  return out;
}

/** How much of each goal the board holds: swirl layers and jelly layers. Bubblegum has no limit. */
export function goalSupply(cells) {
  const supply = { swirl: 0, jelly: 0, bubblegum: Infinity };
  cells.flat().forEach((c) => {
    if (c.blocker?.kind === 'swirl') supply.swirl += c.blocker.layers;
    supply.jelly += c.jelly ?? 0;
  });
  return supply;
}

export function buildLevel(json) {
  validate(json);
  const id = json.id;
  let cells = json.board.grid.map((row, y) => row.map((tok, x) => parseToken(tok, id, cellRef(x, y))));
  const colors = json.colors ?? CANDY_COLORS;
  cells.flat().forEach((c) => {
    const max = c.blocker && BLOCKERS[c.blocker.kind]?.maxLayers;
    if (c.blocker && !max) fail(id, `unknown blocker kind "${c.blocker.kind}"`);
    if (c.blocker && c.blocker.layers > max) fail(id, `${c.blocker.kind} has ${c.blocker.layers} layers (max ${max})`);
    if (c.candy?.fixed && !colors.includes(c.candy.color)) fail(id, `a fixed ${c.candy.color} candy, but "${c.candy.color}" is not in "colors"`);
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

  const hasMachine = cells.flat().some((c) => c.blocker?.kind === 'gum_machine');
  const supply = goalSupply(cells);
  const objectives = json.objectives.map((o) => {
    const { kind, count } = parseObjective(o, id);
    if (count > supply[kind]) {
      console.warn(`Level ${id}: ${kind} goal ${count} exceeds what the board holds (${supply[kind]}); using ${supply[kind]}.`);
      return { kind, count: supply[kind] };
    }
    return { kind, count };
  });
  const goals = Object.fromEntries(objectives.map((o) => [o.kind, o.count]));
  if (goals.bubblegum && !hasMachine) fail(id, 'a bubblegum goal needs at least one gum machine (M)');
  if (hasMachine && !goals.bubblegum) fail(id, 'gum machines (M) need a "collect bubblegum" objective (they only go away once it is met)');

  const rate = (k) => json.spawners[`${k}_rate`] ?? DEFAULTS.rate;
  return {
    number: id,
    moves: json.moves,
    W,
    H,
    cells,
    colType,
    voidCol,
    spawners,
    rates: { striped: rate('striped'), fish: rate('fish'), wrap: rate('wrapped') },
    colors,
    objectives,
    goals,
    goal: objectives.reduce((s, o) => s + o.count, 0),
    thresholds: json.star_thresholds ?? DEFAULTS.starThresholds,
  };
}
