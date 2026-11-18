// Baseline policies that play the headless simulator. Used by the MLOps page's evaluation worker.
// A policy is (state, legalActions, botRng) -> action. Bots get their own rng so their choices
// never disturb the game's rng, and a (policy, seed) pair always replays the same game.

import { cloneState, legalActions, reset, step } from '../game/sim.js';
import { makeRng, pick } from '../game/rng.js';

/**
 * A copy of `state` whose rng is reseeded, so stepping it plays a sampled refill future instead of
 * the real one. cloneState alone keeps the game's rng position, which would let a bot see the
 * actual refills; every lookahead must branch through this.
 */
function sampledClone(state, seed) {
  const s = cloneState(state);
  s.rng.setState(seed);
  return s;
}

const drawSeed = (rng) => Math.floor(rng() * 2 ** 32);

/**
 * Tries every legal move once on a sampled future and keeps the best (goal progress first, then
 * score). All moves in a turn share one sampled seed, so they are compared on the same refills.
 */
function greedy(state, acts, rng) {
  const seed = drawSeed(rng);
  let best = [];
  let bestVal = -Infinity;
  for (const a of acts) {
    const r = step(sampledClone(state, seed), a);
    const val = r.reward * 1e7 + (r.state.score - state.score);
    if (val > bestVal) {
      bestVal = val;
      best = [a];
    } else if (val === bestVal) best.push(a);
  }
  return pick(rng, best);
}

const actKey = (a) => (a.type === 'tap' ? `t${a.x},${a.y}` : `s${a.a.x},${a.a.y},${a.b.x},${a.b.y}`);
const SCORE_W = 1e-5; // score as a tie-break: ~6k points per move is worth far less than one goal unit

/**
 * Open-loop MCTS. Tree nodes are move sequences, not board states: each iteration copies the
 * current state, gives it a freshly seeded rng (a sampled refill future, never the game's real
 * one), walks the tree by UCB1 over the moves legal in that sample, adds one node, then plays
 * random moves up to `horizon` moves in total. Value = goal units cleared (+ win bonus) plus a
 * small score term. Plays the root move with the most visits.
 */
export function makeMcts({ iterations = 600, horizon = 3, c = 0.7 } = {}) {
  const newNode = () => ({ n: 0, w: 0, kids: new Map() });
  return (state, acts, rng) => {
    if (acts.length === 1) return acts[0];
    const root = newNode();
    for (let it = 0; it < iterations; it++) {
      let s = sampledClone(state, drawSeed(rng));
      let node = root;
      const path = [root];
      let value = 0;
      let inTree = true;
      for (let depth = 0; depth < horizon && s.status === 'playing'; depth++) {
        let r;
        if (inTree) {
          const legal = depth === 0 ? acts : legalActions(s);
          if (!legal.length) break;
          const untried = legal.filter((x) => !node.kids.has(actKey(x)));
          let a;
          if (untried.length) {
            a = pick(rng, untried);
            node.kids.set(actKey(a), newNode());
            inTree = false; // one new node per iteration, then roll out
          } else {
            let best = -Infinity;
            const logN = Math.log(node.n);
            for (const x of legal) {
              const k = node.kids.get(actKey(x));
              const u = k.w / k.n + c * Math.sqrt(logN / k.n);
              if (u > best) {
                best = u;
                a = x;
              }
            }
          }
          node = node.kids.get(actKey(a));
          path.push(node);
          r = step(s, a);
        } else {
          const legal = legalActions(s);
          if (!legal.length) break;
          r = step(s, pick(rng, legal));
        }
        value += r.reward + (r.state.score - s.score) * SCORE_W;
        s = r.state;
      }
      for (const p of path) {
        p.n++;
        p.w += value;
      }
    }
    let best = acts[0];
    let bestN = -1;
    for (const a of acts) {
      const k = root.kids.get(actKey(a));
      if (k && k.n > bestN) {
        bestN = k.n;
        best = a;
      }
    }
    return best;
  };
}

// Bot rng seed = game seed ^ this salt (same as sim/bench.js), so a replay in the UI makes the same choices.
export const BOT_SEED_SALT = 0x9e3779b9;

export const POLICIES = {
  random: {
    label: 'Random',
    blurb: 'Uniform over legal moves. Same bot as sim/bench.js, so results match it seed for seed.',
    act: (_state, acts, rng) => pick(rng, acts),
  },
  greedy: {
    label: 'Greedy, 1-step',
    blurb: 'Plays each legal move once on a copy of the game and keeps the one that makes the most goal progress (swirl layers, jelly, bubblegum), then score. One sampled refill per turn; never sees the real refills.',
    act: greedy,
  },
  mcts: {
    label: 'MCTS, 600 iterations',
    blurb: 'Open-loop Monte Carlo tree search: 600 sampled refill futures per move, looking 3 moves ahead (tree by UCB1, then random play). Never sees the real refills.',
    act: makeMcts(),
  },
};

/** Plays one full game. Returns a small summary row. */
export function playGame(level, policyId, seed) {
  const policy = POLICIES[policyId];
  let state = reset(level, seed);
  const bot = makeRng(seed ^ BOT_SEED_SALT);
  let turns = 0;
  let maxActions = 0;
  while (state.status === 'playing') {
    const acts = legalActions(state);
    if (!acts.length) break;
    maxActions = Math.max(maxActions, acts.length);
    state = step(state, policy.act(state, acts, bot)).state;
    turns++;
  }
  return {
    seed,
    status: state.status,
    score: state.score,
    goalLeft: state.goalLeft,
    movesLeft: state.moves,
    turns,
    maxActions,
  };
}
