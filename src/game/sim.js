// Headless game simulator: one whole player turn per call, no React, no timers.
// The UI replays the returned `frames` with animations; bots and training ignore them.
//
// state  = { level, rng, cells, score, moves, goalLeft, boosters, status: 'playing' | 'won' | 'lost' }
// action = { type: 'swap', a: {x,y}, b: {x,y}, free? }   swap two candies (free = Switch booster, costs no move)
//        | { type: 'tap', x, y }                         set off a special candy on its own (costs a move)
//        | { type: 'hits', cells, hits }                 booster effect: hit these cells, no move cost
// frame  = a snapshot patch ({ cells?, score?, goalLeft?, moves?, status? }) plus { events?, toast?, delay }.
//
// `step` never mutates the state you pass in, except that the shared rng advances.
// To branch (e.g. tree search), copy first with `cloneState`.

import {
  applyGravity, comboHits, findGroups, hasMove, isComboSwap, key, randomizeBoard, resolveStep, shuffle, swapCells,
} from './engine.js';
import { makeRng } from './rng.js';

export const DELAY = { swap: 190, resolve: 230, gravity: 290, shuffle: 400 };
const WIN_BONUS = 50;

export function reset(level, seed = 1) {
  const rng = makeRng(seed);
  return {
    level,
    rng,
    cells: randomizeBoard(level.cells, level.colors, rng),
    score: 0,
    moves: level.moves,
    goalLeft: level.goal,
    boosters: { ...level.boosters },
    status: 'playing',
  };
}

/** Independent copy of a state, including its own copy of the rng position. */
export function cloneState(state) {
  return { ...state, rng: makeRng(state.rng.getState()), boosters: { ...state.boosters } };
}

/** Every move that is allowed right now, in a fixed order (rows top to bottom, then columns). */
export function legalActions(state) {
  if (state.status !== 'playing') return [];
  const { cells } = state;
  const actions = [];
  cells.forEach((row, y) =>
    row.forEach((c, x) => {
      if (!c.candy) return;
      for (const [dx, dy] of [[1, 0], [0, 1]]) {
        const b = { x: x + dx, y: y + dy };
        if (!cells[b.y]?.[b.x]?.candy) continue;
        const a = { x, y };
        if (isComboSwap(cells, a, b) || findGroups(swapCells(cells, a, b)).length) actions.push({ type: 'swap', a, b });
      }
      if (c.candy.special) actions.push({ type: 'tap', x, y });
    }),
  );
  return actions;
}

/**
 * Alternates resolve -> gravity until nothing matches, then reshuffles a dead board.
 * Returns the frames plus the final board, score and goal progress.
 */
export function cascade(state, cells, opts = {}) {
  const { level, rng } = state;
  const frames = [];
  let cur = cells;
  let score = state.score;
  let goalLeft = state.goalLeft;
  let combo = 0;
  let first = true;
  for (let guard = 0; guard < 60; guard++) {
    const r = resolveStep(cur, { ...(first ? opts : {}), rng });
    first = false;
    if (!r.did) break;
    combo++;
    score += r.score * Math.min(combo, 4);
    goalLeft = Math.max(0, goalLeft - r.swirlLayers);
    frames.push({ cells: r.cells, score, goalLeft, events: r.events, delay: DELAY.resolve });
    cur = applyGravity(r.cells, level, rng).cells;
    frames.push({ cells: cur, delay: DELAY.gravity });
  }
  if (combo >= 3) frames.push({ toast: combo >= 5 ? 'Sweet!' : 'Nice!', delay: 0 });
  if (goalLeft > 0 && !hasMove(cur)) {
    const shuffled = shuffle(cur, rng);
    if (shuffled !== cur) {
      cur = shuffled;
      frames.push({ cells: cur, toast: 'Shuffle!', delay: DELAY.shuffle });
    }
  }
  return { frames, cells: cur, score, goalLeft, combo };
}

function finish(state, cells, score, goalLeft, moves, frames) {
  let status = 'playing';
  if (goalLeft <= 0) {
    status = 'won';
    score += moves * 1000;
  } else if (moves <= 0) status = 'lost';
  frames.push({ score, status, delay: 0 });
  return { ...state, cells, score, goalLeft, moves, status };
}

const invalid = (state) => ({ state, frames: [], valid: false, reward: 0, done: state.status !== 'playing' });

export function step(state, action) {
  if (state.status !== 'playing') return invalid(state);
  const { rng } = state;
  const frames = [];
  let moves = state.moves;
  let run;

  if (action.type === 'swap') {
    const { a, b, free = false } = action;
    const { cells } = state;
    if (!cells[a.y]?.[a.x]?.candy || !cells[b.y]?.[b.x]?.candy) return invalid(state);
    if (Math.abs(a.x - b.x) + Math.abs(a.y - b.y) !== 1) return invalid(state);
    const swapped = swapCells(cells, a, b);
    if (isComboSwap(cells, a, b)) {
      const combo = comboHits(swapped, a, b, rng);
      if (!free) moves -= 1;
      frames.push({ cells: swapped, delay: DELAY.swap });
      frames.push({ cells: combo.cells, moves, events: combo.events, delay: 0 });
      run = cascade(state, combo.cells, { extraHits: combo.hits });
    } else if (free || findGroups(swapped).length) {
      if (!free) moves -= 1;
      frames.push({ cells: swapped, moves, delay: DELAY.swap });
      run = cascade(state, swapped, { preferKeys: [key(b.x, b.y), key(a.x, a.y)] });
    } else return invalid(state);
  } else if (action.type === 'tap') {
    if (!state.cells[action.y]?.[action.x]?.candy?.special) return invalid(state);
    moves -= 1;
    frames.push({ moves, delay: 0 });
    run = cascade(state, state.cells, { extraHits: [[action.x, action.y]] });
  } else if (action.type === 'hits') {
    run = cascade(state, action.cells, { extraHits: action.hits });
  } else return invalid(state);

  frames.push(...run.frames);
  const goalBefore = state.goalLeft;
  const next = finish(state, run.cells, run.score, run.goalLeft, moves, frames);
  const reward = goalBefore - next.goalLeft + (next.status === 'won' ? WIN_BONUS : 0);
  return { state: next, frames, valid: true, reward, done: next.status !== 'playing' };
}
