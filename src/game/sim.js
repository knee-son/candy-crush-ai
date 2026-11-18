// Headless game simulator: one whole player turn per call, no React, no timers.
// The UI replays the returned `frames` with animations; bots and training ignore them.
//
// state  = { level, rng, cells, score, moves, goals, goalLeft, owed, status: 'playing' | 'won' | 'lost' }
//          goals    = what is still to do per objective kind, e.g. { swirl: 40, jelly: 12, bubblegum: 9 };
//          goalLeft = their sum (0 = won).
//          owed     = specials the cannons still have to drop, per kind: { striped, fish, wrap } (see level.rates).
// action = { type: 'swap', a: {x,y}, b: {x,y} }   swap two neighbouring candies (costs a move)
//        | { type: 'tap', x, y }                 set off a special candy on its own (costs a move)
// frame  = a snapshot patch ({ cells?, score?, goals?, goalLeft?, moves?, owed?, status? }) plus { events?, toast?, delay }.
//
// `step` never mutates the state you pass in, except that the shared rng advances.
// To branch (e.g. tree search), copy first with `cloneState`.

import {
  applyGravity, comboHits, findGroups, hasMove, isComboSwap, isFree, key, noneOwed, randomizeBoard, removeGumMachines,
  resolveStep, shuffle, SPAWN_SPECIALS, swapCells, swapMatcher,
} from './engine.js';
import { makeRng } from './rng.js';

export const DELAY = { swap: 190, resolve: 230, gravity: 290, shuffle: 400 };
const WIN_BONUS = 50;

const sumGoals = (goals) => Object.values(goals).reduce((s, n) => s + n, 0);

export function reset(level, seed = 1) {
  const rng = makeRng(seed);
  return {
    level,
    rng,
    cells: randomizeBoard(level.cells, level.colors, rng),
    score: 0,
    moves: level.moves,
    goals: { ...level.goals },
    goalLeft: level.goal,
    owed: noneOwed(),
    status: 'playing',
  };
}

/** Adds this move's quota of cannon specials: `count` every `every` moves (on moves every, 2·every, …), per kind. */
function creditQuota(state, movesLeft) {
  const made = state.level.moves - movesLeft;
  const owed = { ...state.owed };
  for (const k of SPAWN_SPECIALS) {
    const { count, every } = state.level.rates[k];
    if (made % every === 0) owed[k] += count;
  }
  return { ...state, owed };
}

/** Independent copy of a state, including its own copy of the rng position. */
export function cloneState(state) {
  return { ...state, rng: makeRng(state.rng.getState()) };
}

/** Every move that is allowed right now, in a fixed order (rows top to bottom, then columns). */
export function legalActions(state) {
  if (state.status !== 'playing') return [];
  const { cells } = state;
  const actions = [];
  const makesMatch = swapMatcher(cells);
  cells.forEach((row, y) =>
    row.forEach((c, x) => {
      if (!isFree(c)) return;
      for (const [dx, dy] of [[1, 0], [0, 1]]) {
        const b = { x: x + dx, y: y + dy };
        if (!isFree(cells[b.y]?.[b.x])) continue;
        const a = { x, y };
        if (isComboSwap(cells, a, b) || makesMatch(a, b)) actions.push({ type: 'swap', a, b });
      }
      if (c.candy.special) actions.push({ type: 'tap', x, y });
    }),
  );
  return actions;
}

/** Takes a step's goal progress off the remaining goals (never below zero). */
function applyProgress(goals, cleared) {
  const next = { ...goals };
  for (const k of Object.keys(next)) next[k] = Math.max(0, next[k] - (cleared[k] ?? 0));
  return next;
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
  let goals = state.goals;
  let combo = 0;
  let first = true;
  let owed = state.owed;
  for (let guard = 0; guard < 60; guard++) {
    const r = resolveStep(cur, { ...(first ? opts : {}), rng });
    first = false;
    if (!r.did) break;
    combo++;
    score += r.score * Math.min(combo, 4);
    const hadGum = goals.bubblegum > 0;
    goals = applyProgress(goals, r.cleared);
    let after = r.cells;
    let events = r.events;
    // The last bubblegum collected: every gum machine leaves the board.
    if (hadGum && goals.bubblegum === 0) {
      const g = removeGumMachines(after);
      after = g.cells;
      events = [...events, ...g.events];
    }
    frames.push({ cells: after, score, goals, goalLeft: sumGoals(goals), events, delay: DELAY.resolve });
    const g = applyGravity(after, level, rng, owed);
    ({ cells: cur, owed } = g);
    frames.push({ cells: cur, events: g.events.length ? g.events : undefined, delay: DELAY.gravity });
  }
  if (combo >= 3) frames.push({ toast: combo >= 5 ? 'Sweet!' : 'Nice!', delay: 0 });
  const goalLeft = sumGoals(goals);
  if (goalLeft > 0 && !hasMove(cur)) {
    const shuffled = shuffle(cur, rng);
    if (shuffled !== cur) {
      cur = shuffled;
      frames.push({ cells: cur, toast: 'Shuffle!', delay: DELAY.shuffle });
    }
  }
  return { frames, cells: cur, score, goals, goalLeft, combo, owed };
}

function finish(state, run, moves, frames) {
  const { cells, goals, goalLeft, owed } = run;
  let { score } = run;
  let status = 'playing';
  if (goalLeft <= 0) {
    status = 'won';
    score += moves * 1000;
  } else if (moves <= 0) status = 'lost';
  frames.push({ score, status, owed, delay: 0 });
  return { ...state, cells, score, goals, goalLeft, moves, owed, status };
}

const invalid = (state) => ({ state, frames: [], valid: false, reward: 0, done: state.status !== 'playing' });

export function step(state, action) {
  if (state.status !== 'playing') return invalid(state);
  const { rng } = state;
  const frames = [];
  let moves = state.moves;
  let run;

  if (action.type === 'swap') {
    const { a, b } = action;
    const { cells } = state;
    if (!isFree(cells[a.y]?.[a.x]) || !isFree(cells[b.y]?.[b.x])) return invalid(state);
    if (Math.abs(a.x - b.x) + Math.abs(a.y - b.y) !== 1) return invalid(state);
    const swapped = swapCells(cells, a, b);
    if (isComboSwap(cells, a, b)) {
      const combo = comboHits(swapped, a, b, rng);
      moves -= 1;
      frames.push({ cells: swapped, delay: DELAY.swap });
      frames.push({ cells: combo.cells, moves, events: combo.events, delay: 0 });
      run = cascade(creditQuota(state, moves), combo.cells, { extraHits: combo.hits });
    } else if (findGroups(swapped).length) {
      moves -= 1;
      frames.push({ cells: swapped, moves, delay: DELAY.swap });
      run = cascade(creditQuota(state, moves), swapped, { preferKeys: [key(b.x, b.y), key(a.x, a.y)] });
    } else return invalid(state);
  } else if (action.type === 'tap') {
    const c = state.cells[action.y]?.[action.x];
    if (!isFree(c) || !c.candy.special) return invalid(state);
    moves -= 1;
    frames.push({ moves, delay: 0 });
    run = cascade(creditQuota(state, moves), state.cells, { extraHits: [[action.x, action.y]] });
  } else return invalid(state);

  frames.push(...run.frames);
  const goalBefore = state.goalLeft;
  const next = finish(state, run, moves, frames);
  const reward = goalBefore - next.goalLeft + (next.status === 'won' ? WIN_BONUS : 0);
  return { state: next, frames, valid: true, reward, done: next.status !== 'playing' };
}
