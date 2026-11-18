// Parity test: swapMatcher (the fast, local check legalActions and hasMove use) must agree with the
// full check findGroups(swapCells(...)) on every adjacent pair. Usage: node tests/legal-actions.js [seeds]
import { loadLevel } from '../sim/levels.js';
import { findGroups, isFree, swapCells, swapMatcher } from '../src/game/engine.js';
import { legalActions, reset, step } from '../src/game/sim.js';
import { makeRng, pick } from '../src/game/rng.js';

const level = loadLevel(process.env.LEVEL);
const seeds = Number(process.argv[2] ?? 200);
let boards = 0;
let pairs = 0;
let withMatches = 0;

function check(cells, where) {
  const fast = swapMatcher(cells);
  if (findGroups(cells).length) withMatches++;
  cells.forEach((row, y) =>
    row.forEach((c, x) => {
      if (!isFree(c)) return;
      for (const [dx, dy] of [[1, 0], [0, 1]]) {
        const a = { x, y };
        const b = { x: x + dx, y: y + dy };
        if (!isFree(cells[b.y]?.[b.x])) continue;
        const want = findGroups(swapCells(cells, a, b)).length > 0;
        if (fast(a, b) !== want) throw new Error(`${where}: swap ${x},${y}-${b.x},${b.y} fast=${!want} full=${want}`);
        pairs++;
      }
    }),
  );
  boards++;
}

const SPECIALS = [null, null, null, null, 'h', 'v', 'wrap', 'armed', 'bomb', 'fish'];
const STRESS_PER_SEED = 20;

for (let seed = 1; seed <= seeds; seed++) {
  // Real positions: every turn of a random game.
  let state = reset(level, seed);
  const bot = makeRng(seed ^ 0x9e3779b9);
  while (state.status === 'playing') {
    check(state.cells, `seed ${seed} turn ${level.moves - state.moves}`);
    const acts = legalActions(state);
    if (!acts.length) break;
    state = step(state, pick(bot, acts)).state;
  }
  // Stress boards: the start board with random colours and specials, so matches already present,
  // long lines and squares all come up.
  const rng = makeRng(seed * 7919);
  const start = reset(level, seed).cells;
  for (let k = 0; k < STRESS_PER_SEED; k++) {
    const cells = start.map((row) =>
      row.map((c) => (c.candy ? { ...c, candy: { ...c.candy, color: pick(rng, level.colors), special: pick(rng, SPECIALS) } } : c)),
    );
    check(cells, `stress seed ${seed} #${k}`);
  }
}
console.log(`ok: ${pairs} swaps on ${boards} boards agree (${withMatches} boards already had a match)`);
