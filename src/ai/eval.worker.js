// Runs bot evaluations off the main thread.
// in:  { policy, games, seed0, levelId? }
// out: { type: 'game', result, ms } per game, then { type: 'done' }
import { DEFAULT_LEVEL, levelById } from '../levels.js';
import { buildLevel } from '../game/level.js';
import { playGame } from './bots.js';


self.onmessage = ({ data }) => {
  const { policy, games, seed0, levelId } = data;
  const level = buildLevel(levelById(levelId) ?? DEFAULT_LEVEL);
  for (let i = 0; i < games; i++) {
    const t0 = performance.now();
    const result = playGame(level, policy, seed0 + i);
    self.postMessage({ type: 'game', result, ms: performance.now() - t0 });
  }
  self.postMessage({ type: 'done' });
};
