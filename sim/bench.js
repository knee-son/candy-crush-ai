// Plays seeded games with a random bot and reports pass rate. Usage: node sim/bench.js [games] [seed0]
import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { buildLevel } from '../src/game/level.js';
import { legalActions, reset, step } from '../src/game/sim.js';
import { makeRng, pick } from '../src/game/rng.js';

const json = JSON.parse(readFileSync(new URL('../reference/level_147.json', import.meta.url), 'utf8'));
const level = buildLevel(json);

export function playRandom(seed) {
  let state = reset(level, seed);
  const bot = makeRng(seed ^ 0x9e3779b9);
  let turns = 0;
  while (state.status === 'playing') {
    const acts = legalActions(state);
    if (!acts.length) break;
    state = step(state, pick(bot, acts)).state;
    turns++;
  }
  return { status: state.status, score: state.score, goalLeft: state.goalLeft, turns };
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  const n = Number(process.argv[2] ?? 50);
  const seed0 = Number(process.argv[3] ?? 1);
  let wins = 0;
  const t0 = Date.now();
  for (let i = 0; i < n; i++) {
    const r = playRandom(seed0 + i);
    if (r.status === 'won') wins++;
    if (i < 3) console.log(seed0 + i, JSON.stringify(r), 'repeat:', JSON.stringify(playRandom(seed0 + i)) === JSON.stringify(r));
  }
  console.log(`${wins}/${n} won, ${((Date.now() - t0) / n).toFixed(0)} ms/game`);
}
