import { newId } from './level.js';

export const key = (x, y) => `${x},${y}`;
const DIRS = [[1, 0], [-1, 0], [0, 1], [0, -1]];

export const SCORE = { candy: 60, swirlLayer: 100, dark: 200, special: 120, jelly: 100, honey: 80, bubblegum: 150 };

export function cloneCells(cells) {
  return cells.map((row) =>
    row.map((c) => ({ ...c, candy: c.candy ? { ...c.candy } : null, blocker: c.blocker ? { ...c.blocker } : null })),
  );
}

const inBounds = (cells, x, y) => y >= 0 && y < cells.length && x >= 0 && x < cells[0].length;

/** A candy the player can move: there is one and no honey holds it. Honey also keeps it from matching or falling. */
export const isFree = (cell) => !!cell?.candy && !cell.honey;

const matchColor = (cells, x, y) => {
  const c = inBounds(cells, x, y) ? cells[y][x] : null;
  return isFree(c) && c.candy.special !== 'bomb' && c.candy.special !== 'armed' ? c.candy.color : null;
};

const isDark = (cell) => cell?.blocker?.kind === 'dark_spiral';

/**
 * Cells a striped beam reaches from (x, y) going in one direction. Voids are skipped;
 * a dark spiral takes the hit but stops the beam ("does not propagate through").
 */
function beamLine(cells, x, y, dx, dy) {
  const out = [];
  for (let i = x + dx, j = y + dy; inBounds(cells, i, j); i += dx, j += dy) {
    if (cells[j][i].void) continue;
    out.push([i, j]);
    if (isDark(cells[j][i])) break;
  }
  return out;
}

/** Full beam through (x, y) plus the column/row extent for drawing it. */
function beam(cells, x, y, dir) {
  const [dx, dy] = dir === 'h' ? [1, 0] : [0, 1];
  const a = beamLine(cells, x, y, -dx, -dy);
  const b = beamLine(cells, x, y, dx, dy);
  const all = [...a, [x, y], ...b];
  const idx = dir === 'h' ? 0 : 1;
  const span = all.map((c) => c[idx]);
  return { cells: all, event: { type: 'beam', dir, x, y, from: Math.min(...span), to: Math.max(...span) } };
}

/** Finds runs of 3+ and merges touching runs of one color into groups (for L/T shapes). */
export function findGroups(cells) {
  const H = cells.length;
  const W = cells[0].length;
  const runs = [];
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; ) {
      const col = matchColor(cells, x, y);
      let e = x;
      while (col && matchColor(cells, e + 1, y) === col) e++;
      if (col && e - x >= 2) runs.push({ dir: 'h', color: col, cells: range(x, e).map((i) => [i, y]) });
      x = e + 1;
    }
  }
  for (let x = 0; x < W; x++) {
    for (let y = 0; y < H; ) {
      const col = matchColor(cells, x, y);
      let e = y;
      while (col && matchColor(cells, x, e + 1) === col) e++;
      if (col && e - y >= 2) runs.push({ dir: 'v', color: col, cells: range(y, e).map((i) => [x, i]) });
      y = e + 1;
    }
  }

  // 2x2 squares of one colour (they make a fish). Treated like runs so they merge with touching lines.
  for (let y = 0; y < H - 1; y++) {
    for (let x = 0; x < W - 1; x++) {
      const col = matchColor(cells, x, y);
      if (col && matchColor(cells, x + 1, y) === col && matchColor(cells, x, y + 1) === col && matchColor(cells, x + 1, y + 1) === col) {
        runs.push({ dir: 'sq', color: col, cells: [[x, y], [x + 1, y], [x, y + 1], [x + 1, y + 1]] });
      }
    }
  }

  const groups = [];
  for (const run of runs) {
    const runKeys = new Set(run.cells.map(([x, y]) => key(x, y)));
    const touching = groups.filter((g) => g.color === run.color && [...runKeys].some((k) => g.keys.has(k)));
    const merged = { color: run.color, keys: new Set(runKeys), runs: [run] };
    for (const g of touching) {
      g.keys.forEach((k) => merged.keys.add(k));
      merged.runs.push(...g.runs);
      groups.splice(groups.indexOf(g), 1);
    }
    groups.push(merged);
  }
  return groups;
}

function range(a, b) {
  const out = [];
  for (let i = a; i <= b; i++) out.push(i);
  return out;
}

function specialForGroup(group, preferKeys) {
  // Priority: colour bomb (5 in a line) > wrapped (L/T) > striped (4 in a line) > fish (2x2 square).
  const lines = group.runs.filter((r) => r.dir !== 'sq');
  const maxLen = Math.max(0, ...lines.map((r) => r.cells.length));
  const hasH = lines.some((r) => r.dir === 'h');
  const hasV = lines.some((r) => r.dir === 'v');
  const hasSquare = group.runs.some((r) => r.dir === 'sq');
  let type = null;
  if (maxLen >= 5) type = 'bomb';
  else if (hasH && hasV) type = 'wrap';
  else if (maxLen === 4) type = lines.find((r) => r.cells.length === 4).dir === 'h' ? 'v' : 'h';
  else if (hasSquare) type = 'fish';
  if (!type) return null;

  let at = preferKeys.find((k) => group.keys.has(k));
  if (!at && type === 'wrap') {
    const h = group.runs.find((r) => r.dir === 'h');
    const v = group.runs.find((r) => r.dir === 'v');
    const vKeys = new Set(v.cells.map(([x, y]) => key(x, y)));
    at = h.cells.map(([x, y]) => key(x, y)).find((k) => vKeys.has(k));
  }
  if (!at) {
    const longest = group.runs.reduce((a, b) => (b.cells.length > a.cells.length ? b : a));
    const [x, y] = longest.cells[Math.floor(longest.cells.length / 2)];
    at = key(x, y);
  }
  const [x, y] = at.split(',').map(Number);
  return { x, y, type, color: group.color };
}

/**
 * Where a fish swims. It goes for goal pieces first (swirls, jelly not under a blocker, gum
 * machines), then other blockers and honey, then any candy. Cells already being hit are skipped,
 * so several fish released together pick different targets.
 */
function pickFishTarget(cells, queued, rng) {
  const tiers = [[], [], []];
  cells.forEach((row, y) =>
    row.forEach((c, x) => {
      if (c.void || queued.has(key(x, y))) return;
      const goal = c.blocker?.kind === 'swirl' || c.blocker?.kind === 'gum_machine' || (c.jelly > 0 && !c.blocker);
      if (goal && !c.honey) tiers[0].push([x, y]);
      else if (c.blocker || c.honey) tiers[1].push([x, y]);
      else if (c.candy) tiers[2].push([x, y]);
    }),
  );
  const tier = tiers.find((t) => t.length);
  return tier ? tier[Math.floor(rng() * tier.length)] : null;
}

function mostCommonColor(cells) {
  const counts = {};
  cells.flat().forEach((c) => {
    if (isFree(c) && c.candy.special !== 'bomb') counts[c.candy.color] = (counts[c.candy.color] || 0) + 1;
  });
  return Object.entries(counts).sort((a, b) => b[1] - a[1])[0]?.[0] ?? null;
}

/**
 * One cascade step: clear current matches plus any extra hits, set off specials,
 * damage blockers, and create new specials. Mutates a clone, returns the result.
 *
 * A hit on a cell lands on the first thing it meets: honey (loses a layer, protects what is
 * inside), then a blocker (loses a layer; a gum machine releases one bubblegum instead), then the
 * candy. A hit that reaches the candy, or empties the cell of its blocker, also takes one jelly
 * layer off the cell. Every destroyed candy hits the honey next to it.
 * `cleared` counts goal progress: { swirl, jelly, bubblegum }.
 */
export function resolveStep(inputCells, { preferKeys = [], extraHits = [], rng = Math.random } = {}) {
  const cells = cloneCells(inputCells);
  const groups = findGroups(cells);
  const events = [];
  let score = 0;
  const cleared = { swirl: 0, jelly: 0, bubblegum: 0 };

  const queue = [];
  const queued = new Set();
  const push = (x, y) => {
    if (!inBounds(cells, x, y) || cells[y][x].void) return;
    const k = key(x, y);
    if (queued.has(k)) return;
    queued.add(k);
    queue.push([x, y]);
  };

  const creations = groups.map((g) => specialForGroup(g, preferKeys)).filter(Boolean);
  for (const g of groups) {
    for (const k of g.keys) {
      const [x, y] = k.split(',').map(Number);
      push(x, y);
      for (const [dx, dy] of DIRS) {
        const n = cells[y + dy]?.[x + dx];
        if (n?.blocker || n?.honey) push(x + dx, y + dy);
      }
    }
  }
  extraHits.forEach(([x, y]) => push(x, y));
  // Wrapped candies that already exploded once go off a second time on the next step.
  const armed = [];
  cells.forEach((row, y) => row.forEach((c, x) => c.candy?.special === 'armed' && armed.push([x, y])));
  armed.forEach(([x, y]) => push(x, y));

  const blast3 = (x, y) => {
    events.push({ type: 'blast', x, y, r: 1 });
    for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) push(x + dx, y + dy);
  };

  const hitJelly = (cell, x, y) => {
    if (!cell.jelly) return;
    cell.jelly -= 1;
    cleared.jelly += 1;
    score += SCORE.jelly;
    events.push({ type: 'jelly', x, y, left: cell.jelly });
  };

  while (queue.length) {
    const [x, y] = queue.shift();
    const cell = cells[y][x];
    if (cell.honey) {
      cell.honey -= 1;
      score += SCORE.honey;
      events.push({ type: 'honey', x, y, left: cell.honey });
      continue;
    }
    if (cell.blocker) {
      const kind = cell.blocker.kind;
      if (kind === 'gum_machine') {
        cleared.bubblegum += 1;
        score += SCORE.bubblegum;
        events.push({ type: 'gumball', x, y });
        continue;
      }
      cell.blocker.layers -= 1;
      if (kind === 'swirl') {
        cleared.swirl += 1;
        score += SCORE.swirlLayer;
      } else score += SCORE.dark;
      events.push({ type: 'layer', x, y, kind });
      if (cell.blocker.layers <= 0) {
        cell.blocker = null;
        hitJelly(cell, x, y);
      }
      continue;
    }
    hitJelly(cell, x, y);
    if (!cell.candy) continue;
    const candy = cell.candy;
    if (candy.special === 'wrap') {
      // First explosion: the candy stays on the board, armed for a second blast.
      cell.candy = { ...candy, special: 'armed' };
      score += SCORE.special;
      blast3(x, y);
      continue;
    }
    cell.candy = null;
    score += SCORE.candy;
    events.push({ type: 'pop', x, y, color: candy.color });
    for (const [dx, dy] of DIRS) if (cells[y + dy]?.[x + dx]?.honey) push(x + dx, y + dy);
    if (candy.special === 'h' || candy.special === 'v') {
      const b = beam(cells, x, y, candy.special);
      events.push(b.event);
      b.cells.forEach(([i, j]) => push(i, j));
    } else if (candy.special === 'armed') {
      blast3(x, y);
    } else if (candy.special === 'fish') {
      for (let n = 0; n < (candy.fishCount || 1); n++) {
        const t = pickFishTarget(cells, queued, rng);
        if (!t) break;
        const [tx, ty] = t;
        events.push({ type: 'fish', x, y, tx, ty, color: candy.color });
        push(tx, ty);
        if (candy.carry === 'h' || candy.carry === 'v') {
          const b = beam(cells, tx, ty, candy.carry);
          events.push(b.event);
          b.cells.forEach(([i, j]) => push(i, j));
        } else if (candy.carry === 'wrap') {
          blast3(tx, ty);
        }
      }
    } else if (candy.special === 'bomb') {
      const color = mostCommonColor(cells);
      events.push({ type: 'blast', x, y, r: 0 });
      cells.forEach((row, j) => row.forEach((c, i) => c.candy?.color === color && push(i, j)));
    }
    if (candy.special) score += SCORE.special;
  }

  for (const s of creations) {
    const cell = cells[s.y][s.x];
    if (!cell.candy && !cell.blocker && !cell.noCandy && !cell.honey) {
      cell.candy = { id: newId(), color: s.type === 'bomb' ? null : s.color, special: s.type };
      events.push({ type: 'create', x: s.x, y: s.y });
    }
  }

  return { cells, events, score, cleared, did: groups.length > 0 || extraHits.length > 0 || armed.length > 0 };
}

/** Takes every gum machine off the board (once the bubblegum goal is met). */
export function removeGumMachines(inputCells) {
  const events = [];
  const cells = cloneCells(inputCells);
  cells.forEach((row, y) =>
    row.forEach((c, x) => {
      if (c.blocker?.kind !== 'gum_machine') return;
      c.blocker = null;
      events.push({ type: 'layer', x, y, kind: 'gum_machine' });
    }),
  );
  return { cells, events };
}

/** Prepares a swap of two specials (or a bomb + anything). Returns cells + hits to feed resolveStep. */
export function comboHits(inputCells, a, b, rng = Math.random) {
  const cells = cloneCells(inputCells);
  const ca = cells[a.y][a.x].candy;
  const cb = cells[b.y][b.x].candy;
  const hits = [[a.x, a.y], [b.x, b.y]];
  const events = [];
  const addBeam = (x, y, dir) => {
    if (!inBounds(cells, x, y)) return;
    const bm = beam(cells, x, y, dir);
    hits.push(...bm.cells);
    events.push(bm.event);
  };
  const isStripe = (c) => c.special === 'h' || c.special === 'v';

  const bomb = ca.special === 'bomb' ? ca : cb.special === 'bomb' ? cb : null;
  if (bomb) {
    const other = bomb === ca ? cb : ca;
    const otherSpecial = other.special;
    ca.special = null;
    cb.special = null;
    if (otherSpecial === 'bomb') {
      cells.forEach((row, j) => row.forEach((c, i) => !c.void && hits.push([i, j])));
      events.push({ type: 'blast', x: b.x, y: b.y, r: 9 });
    } else {
      const color = other.color;
      const convert = isStripe({ special: otherSpecial }) ? 'stripe' : otherSpecial === 'wrap' || otherSpecial === 'fish' ? otherSpecial : null;
      cells.forEach((row, j) =>
        row.forEach((c, i) => {
          if (!isFree(c) || c.candy.color !== color) return;
          if (convert === 'stripe') c.candy.special = rng() < 0.5 ? 'h' : 'v';
          if (convert === 'wrap') c.candy.special = 'wrap';
          if (convert === 'fish') c.candy.special = 'fish';
          hits.push([i, j]);
        }),
      );
      events.push({ type: 'blast', x: b.x, y: b.y, r: 0 });
    }
    return { cells, hits, events };
  }

  const sa = ca.special;
  const sb = cb.special;
  ca.special = null;
  cb.special = null;
  if (sa === 'fish' || sb === 'fish') {
    // Fish + fish = three fish; fish + striped/wrapped = the fish carries that power to its target.
    const fish = sa === 'fish' ? ca : cb;
    const partner = sa === 'fish' ? sb : sa;
    fish.special = 'fish';
    if (partner === 'fish') fish.fishCount = 3;
    else if (partner === 'h' || partner === 'v') fish.carry = partner;
    else if (partner === 'wrap' || partner === 'armed') fish.carry = 'wrap';
    return { cells, hits, events };
  }
  if (isStripe({ special: sa }) && isStripe({ special: sb })) {
    addBeam(b.x, b.y, 'h');
    addBeam(b.x, b.y, 'v');
  } else if (sa === 'wrap' && sb === 'wrap') {
    for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) hits.push([b.x + dx, b.y + dy]);
    events.push({ type: 'blast', x: b.x, y: b.y, r: 2 });
  } else {
    // striped + wrapped: three rows and three columns
    for (let d = -1; d <= 1; d++) {
      addBeam(b.x, b.y + d, 'h');
      addBeam(b.x + d, b.y, 'v');
    }
  }
  return { cells, hits: hits.filter(([x, y]) => inBounds(cells, x, y)), events };
}

export const isComboSwap = (cells, a, b) => {
  const ca = cells[a.y][a.x].candy;
  const cb = cells[b.y][b.x].candy;
  return ca.special === 'bomb' || cb.special === 'bomb' || (!!ca.special && !!cb.special);
};

export function swapCells(cells, a, b) {
  const next = cloneCells(cells);
  const t = next[a.y][a.x].candy;
  next[a.y][a.x].candy = next[b.y][b.x].candy;
  next[b.y][b.x].candy = t;
  return next;
}

/** Special kinds a cannon can drop besides normal candies (the keys of level.rates and state.owed). */
export const SPAWN_SPECIALS = ['striped', 'fish', 'wrap'];
export const noneOwed = () => ({ striped: 0, fish: 0, wrap: 0 });

/** A new candy from a cannon. `kind` is null (plain), 'striped' (random direction), 'fish' or 'wrap'. */
export function randomCandy(level, kind, rng = Math.random) {
  const color = level.colors[Math.floor(rng() * level.colors.length)];
  const special = kind === 'striped' ? (rng() < 0.5 ? 'h' : 'v') : kind || null;
  return { id: newId(), color, special };
}

/**
 * Drops candies down each column. Blockers and honey split a column into segments; only the segment that starts at
 * the column's spawner refills.
 * A cannon that drops no normal candies always drops one of its specials. Cannons that drop normal candies and a
 * special kind share that kind's quota: `owed[kind]` specials are placed on randomly chosen new cells from those
 * cannons, and whatever could not be placed (no such cell refilled) is returned in `owed` for the next refill.
 * `events` holds a `spawn` event per cannon that dropped a special, for the cannon animation.
 */
export function applyGravity(inputCells, level, rng = Math.random, owedIn = noneOwed()) {
  const cells = cloneCells(inputCells);
  const H = cells.length;
  let moved = false;
  const slots = []; // new cells to fill: { x, y, drop, spawner, kind }
  for (let x = 0; x < level.W; x++) {
    let y = 0;
    while (y < H) {
      const open = (j) => j < H && !cells[j][x].void && !cells[j][x].blocker && !cells[j][x].noCandy && !cells[j][x].honey;
      if (!open(y)) { y++; continue; }
      const s = y;
      while (open(y + 1)) y++;
      const e = y;
      const candies = [];
      for (let j = e; j >= s; j--) if (cells[j][x].candy) candies.push(cells[j][x].candy);
      for (let j = s; j <= e; j++) cells[j][x].candy = null;
      let j = e;
      for (const c of candies) {
        if (cells[j][x].candy !== c) cells[j][x].candy = { ...c, drop: 0 };
        j--;
      }
      const empties = j - s + 1;
      if (candies.length !== e - s + 1) moved = true;
      const spawner = level.spawners.get(x);
      if (spawner?.y === s) for (let k = j; k >= s; k--) slots.push({ x, y: k, drop: empties, spawner });
      y = e + 1;
    }
  }
  // For each special kind, pick which mixed-cannon cells get the owed specials (partial Fisher–Yates, seeded).
  // A kind with nothing owed draws no random numbers, so levels without it replay as before.
  const owed = { ...noneOwed(), ...owedIn };
  for (const kind of SPAWN_SPECIALS) {
    const mixed = slots.filter((t) => !t.kind && t.spawner.normal && t.spawner[kind]);
    const placed = Math.min(owed[kind], mixed.length);
    for (let i = 0; i < placed; i++) {
      const r = i + Math.floor(rng() * (mixed.length - i));
      [mixed[i], mixed[r]] = [mixed[r], mixed[i]];
      mixed[i].kind = kind;
    }
    owed[kind] -= placed;
  }
  const events = []; // one { type: 'spawn' } per cannon that fired a special (for the UI only)
  for (const t of slots) {
    let kind = t.kind;
    if (!kind && !t.spawner.normal) {
      const own = SPAWN_SPECIALS.filter((k) => t.spawner[k]);
      kind = own.length === 1 ? own[0] : own[Math.floor(rng() * own.length)];
    }
    const candy = randomCandy(level, kind, rng);
    cells[t.y][t.x].candy = { ...candy, drop: t.drop };
    if (kind && !events.some((e) => e.x === t.x)) {
      events.push({ type: 'spawn', x: t.x, y: t.spawner.y, color: candy.color, special: candy.special });
    }
  }
  return { cells, moved, owed, events };
}

/**
 * Does swapping a and b leave a match (line of 3+ or 2x2 square, as findGroups sees them) that
 * runs through a or b? Reads the board in place, without cloning it.
 */
function matchThrough(cells, a, b) {
  const ca = matchColor(cells, a.x, a.y);
  const cb = matchColor(cells, b.x, b.y);
  const at = (x, y) => (x === a.x && y === a.y ? cb : x === b.x && y === b.y ? ca : matchColor(cells, x, y));
  const lineOrSquare = (x, y) => {
    const col = at(x, y);
    if (!col) return false;
    let n = 1;
    for (let i = x - 1; at(i, y) === col; i--) n++;
    for (let i = x + 1; at(i, y) === col; i++) n++;
    if (n >= 3) return true;
    n = 1;
    for (let i = y - 1; at(x, i) === col; i--) n++;
    for (let i = y + 1; at(x, i) === col; i++) n++;
    if (n >= 3) return true;
    for (const [sx, sy] of [[-1, -1], [0, -1], [-1, 0], [0, 0]]) {
      const x0 = x + sx;
      const y0 = y + sy;
      if (at(x0, y0) === col && at(x0 + 1, y0) === col && at(x0, y0 + 1) === col && at(x0 + 1, y0 + 1) === col) return true;
    }
    return false;
  };
  return lineOrSquare(a.x, a.y) || lineOrSquare(b.x, b.y);
}

/**
 * Returns (a, b) => does swapping these two candies make a match. Same answer as
 * findGroups(swapCells(cells, a, b)).length > 0, but local and clone-free when the board starts
 * with no matches (then any new match must pass through a or b); otherwise it falls back to that.
 */
export function swapMatcher(cells) {
  if (findGroups(cells).length) return (a, b) => findGroups(swapCells(cells, a, b)).length > 0;
  return (a, b) => matchThrough(cells, a, b);
}

export function hasMove(cells) {
  const H = cells.length;
  const W = cells[0].length;
  // Any special candy can be tapped to fire it, so its presence alone is a move.
  if (cells.some((row) => row.some((c) => isFree(c) && c.candy.special))) return true;
  const makesMatch = swapMatcher(cells);
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      if (!isFree(cells[y][x])) continue;
      for (const [dx, dy] of [[1, 0], [0, 1]]) {
        const b = { x: x + dx, y: y + dy };
        if (!inBounds(cells, b.x, b.y) || !isFree(cells[b.y][b.x])) continue;
        const a = { x, y };
        if (isComboSwap(cells, a, b)) return true;
        if (makesMatch(a, b)) return true;
      }
    }
  }
  return false;
}

/**
 * Gives every `C` candy a random colour, with no ready-made matches and at least one move. Candies the level
 * fixes (a colour letter in the grid) keep their colour and special; a board that is all fixed is used as is.
 */
export function randomizeBoard(inputCells, colors, rng = Math.random) {
  const fresh = (c) => ({ id: newId(), color: c.color, special: c.special ?? null });
  if (!inputCells.some((row) => row.some((c) => c.candy && !c.candy.fixed))) {
    const cells = cloneCells(inputCells);
    cells.forEach((row) => row.forEach((c) => c.candy && (c.candy = fresh(c.candy))));
    return cells;
  }
  let cells = inputCells;
  for (let attempt = 0; attempt < 200; attempt++) {
    cells = cloneCells(inputCells);
    const col = (x, y) => matchColor(cells, x, y);
    cells.forEach((row, y) =>
      row.forEach((c, x) => {
        if (!c.candy) return;
        if (c.candy.fixed) {
          c.candy = fresh(c.candy);
          return;
        }
        const ok = colors.filter(
          (k) =>
            !(col(x - 1, y) === k && col(x - 2, y) === k) &&
            !(col(x, y - 1) === k && col(x, y - 2) === k) &&
            !(col(x - 1, y) === k && col(x, y - 1) === k && col(x - 1, y - 1) === k),
        );
        const pool = ok.length ? ok : colors;
        c.candy = { id: newId(), color: pool[Math.floor(rng() * pool.length)], special: null };
      }),
    );
    if (!findGroups(cells).length && hasMove(cells)) return cells;
  }
  return cells;
}

export function shuffle(inputCells, rng = Math.random) {
  for (let attempt = 0; attempt < 200; attempt++) {
    const cells = cloneCells(inputCells);
    const spots = [];
    const candies = [];
    // Candies held in honey stay where they are.
    cells.forEach((row, y) => row.forEach((c, x) => {
      if (isFree(c)) { spots.push([x, y]); candies.push(c.candy); }
    }));
    for (let i = candies.length - 1; i > 0; i--) {
      const j = Math.floor(rng() * (i + 1));
      [candies[i], candies[j]] = [candies[j], candies[i]];
    }
    spots.forEach(([x, y], i) => { cells[y][x].candy = { ...candies[i], drop: 0 }; });
    if (!findGroups(cells).length && hasMove(cells)) return cells;
  }
  return inputCells;
}
