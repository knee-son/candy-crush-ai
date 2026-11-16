// Turns the level JSON into one unified grid: [left strip][main board][right strip].
let nextId = 1;
export const newId = () => nextId++;

function parseTopRow(position) {
  const m = /row\s+(\d+)/i.exec(position || '');
  return m ? Number(m[1]) : 0;
}

function parseToken(token, legend) {
  const def = legend[token];
  if (!def) throw new Error(`Unknown legend token "${token}"`);
  if (def.type === 'void') return { void: true };
  if (def.type === 'candy') return { candy: { id: newId(), color: def.color, special: null } };
  if (def.type === 'blocker') return { blocker: { kind: def.kind, layers: def.layers ?? 1 } };
  throw new Error(`Unsupported legend type "${def.type}"`);
}

export function buildLevel(json) {
  // Two supported layouts: one wide main grid (side strips separated by "X" columns),
  // or the older main board + separate left_column / right_column boards.
  const { main, left_column: left, right_column: right } = json.boards;
  const mainW = Math.max(...main.grid.map((r) => r.length));
  const mainH = main.grid.length;
  const offsetX = left ? 1 : 0;
  const W = mainW + offsetX + (right ? 1 : 0);
  const sideTop = (b) => (b ? parseTopRow(b.position) : 0);
  const H = Math.max(
    mainH,
    left ? sideTop(left) + left.grid.length : 0,
    right ? sideTop(right) + right.grid.length : 0,
  );

  const cells = Array.from({ length: H }, () => Array.from({ length: W }, () => ({ void: true })));
  main.grid.forEach((row, y) =>
    row.forEach((tok, x) => {
      cells[y][x + offsetX] = parseToken(tok, json.legend);
    }),
  );

  // The playable (candy) area is the span of columns that start with candies in them.
  const candyCols = [];
  cells.forEach((row) => row.forEach((c, x) => c.candy && candyCols.push(x)));
  const mainX0 = Math.min(...candyCols);
  const mainX1 = Math.max(...candyCols);
  const colType = Array.from({ length: W }, (_, x) => (x < mainX0 ? 'left' : x > mainX1 ? 'right' : 'main'));
  cells.forEach((row) =>
    row.forEach((c, x) => {
      // Side strips never hold candies, even once their blockers are gone.
      if (colType[x] !== 'main' && !c.void) c.noCandy = true;
    }),
  );

  const placeSide = (board, x) => {
    const top = sideTop(board);
    board.grid.forEach((row, y) => {
      cells[top + y][x] = { ...parseToken(row[0], json.legend), noCandy: true };
    });
  };
  if (left) placeSide(left, 0);
  if (right) placeSide(right, W - 1);

  const voidCol = Array.from({ length: W }, (_, x) => cells.every((row) => row[x].void));

  // Spawner columns are numbered within the playable area (0 = its leftmost column).
  const spawnerDefs = json.spawners?.main_board ?? [];
  const spawners = new Map(
    spawnerDefs.map((s) => [s.column + mainX0, { striped: (s.spawns || []).includes('striped') }]),
  );

  let swirlLayers = 0;
  cells.flat().forEach((c) => {
    if (c.blocker?.kind === 'swirl') swirlLayers += c.blocker.layers;
  });
  const objective = json.objectives.find((o) => o.type === 'clear_blocker') ?? { count: swirlLayers };
  let goal = objective.count;
  if (goal > swirlLayers) {
    console.warn(`Level goal ${goal} exceeds swirl layers on the board (${swirlLayers}); using ${swirlLayers}.`);
    goal = swirlLayers;
  }

  const thresholds = Array.isArray(json.meta.star_thresholds) ? json.meta.star_thresholds : [6000, 12000, 18000];

  return {
    number: json.meta.level,
    moves: json.meta.moves,
    W,
    H,
    cells,
    colType,
    voidCol,
    spawners,
    stripedChance: json.spawners?.striped_chance ?? 0.12,
    colors: json.candy_colors,
    goal,
    thresholds,
    boosters: Object.fromEntries((json.boosters || []).map((b) => [b.name, b.count])),
  };
}
