# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Environment

There is no system Node. A portable Node lives at `%USERPROFILE%\tools\node` (no admin rights on this machine); put it on PATH first in each shell:

```powershell
$env:Path = "$env:USERPROFILE\tools\node;$env:Path"
```

Python has not been checked yet. Confirm it is available (or set up a portable one) before starting the `ml/` work.

The folder is a git repository. Commit before big refactors so there is a clean point to return to.

## Commands

- `npm run dev` – Vite dev server (for previews, use the `vite` config in `.claude/launch.json`, port 5173)
- `npm run build` – production build to `dist/`
- `npm run lint` – oxlint (react + oxc plugins, see `.oxlintrc.json`)
- `node sim/bench.js 100 1` – headless random-bot run over seeded games; the quickest check that the rules still work and are deterministic (same seed → same result)

There is no test suite.

## Project direction

The goal is to steer machine learning into this game: bots first, then a learned policy. Order of work:

1. **Done:** headless simulator (`sim.js`) and seeded RNG (`rng.js`); the UI replays the simulator's frames.
2. **Next:** bots in `sim/bots/` (random, greedy one-step, Monte Carlo search). They give win-rate baselines and training data. Refills are random, so search must average over several sampled futures.
3. **Then:** `src/game/encode.js` (board → network input, action index ↔ move) and a JSON-lines bridge `sim/server.js`; a Python `gymnasium` env in `ml/` wraps that bridge. Train by imitating the search bot, then fine-tune with PPO.
4. **Then:** export the model to ONNX, run it in the browser with `onnxruntime-web` in a Web Worker (`src/ai/`) for a hint button and autoplay.
5. **Also:** use bot win rates to tune level difficulty (move count, goal).

Design decisions to keep:

- JavaScript is the only copy of the rules. Python talks to it through the bridge; do not port the engine to Python unless speed forces it, and then add a parity test.
- Dependencies point downward: `src/game/` imports nothing outside itself; `sim/` and `src/components/` import `src/game/`; `ml/` only talks to `sim/server.js`.
- Planned layout (only the first two lines exist today): `src/game/` rules, `src/components/` UI, `sim/` Node tools and bots, `src/ai/` browser agent, `ml/` Python training, `tests/`, `public/models/` shipped model, `data/` and `runs/` (gitignored).

## Architecture

React 19 + Vite match-3 game for a single level. `App.jsx` imports `reference/level_147.json` directly and remounts `<Game>` via a `key` to restart. The README holds the full list of gameplay rules as implemented — keep it in sync when changing rules.

**Data flow**

- `src/game/level.js` – `buildLevel(json)` turns the level JSON into one unified grid `[left strip][main board][right strip]`. Each cell is `{ void }`, `{ candy: { id, color, special } }` or `{ blocker: { kind, layers } }`. Two JSON layouts are supported: one wide main grid (side strips separated by `X` columns) or main board + separate `left_column` / `right_column` boards. Candy letters in the grid only mark positions; colours are randomized at game start (`randomizeBoard`).
- `src/game/engine.js` – pure functions over the cell grid (each clones its input; never mutate React state cells). Key pieces:
  - `resolveStep(cells, { preferKeys, extraHits, rng })` – one cascade step: find matches, chain-trigger specials via a hit queue, damage adjacent blockers, create new specials. Returns new cells plus `events` (for visual effects), score and swirl layers cleared. `preferKeys` decides where a created special lands (the swapped cells).
  - `applyGravity(cells, level, rng)` – drops candies and spawns new ones from the cannons.
  - `comboHits` / `isComboSwap` – special+special swaps; `hasMove` / `shuffle` – dead-board handling.
  - Wrapped candies become `special: 'armed'` after their first blast and go off again on the next `resolveStep`.
- `src/game/rng.js` – `makeRng(seed)` (mulberry32, with `getState`/`setState`). Engine functions take an optional `rng` (default `Math.random`). Never call `Math.random` inside `src/game/`; pass the rng through so seeds replay exactly.
- `src/game/sim.js` – the turn logic, with no React or timers.
  - `reset(level, seed)` → state `{ level, rng, cells, score, moves, goalLeft, boosters, status }`.
  - `legalActions(state)` lists valid moves: `{ type: 'swap', a, b }` and `{ type: 'tap', x, y }`.
  - `step(state, action)` runs a whole turn (swap, tap, or booster `{ type: 'hits', cells, hits }`), cascading and reshuffling, and returns `{ state, frames, valid, reward, done }`. It does not mutate its input except that the shared rng advances; use `cloneState` to branch. Reward is swirl layers cleared plus a win bonus.
  - `frames` are snapshot patches with `delay` / `events` / `toast`, used only for animation.
  - Rule changes belong in `sim.js` or `engine.js`, not in the component.
- `src/components/Game.jsx` – UI state (`phase: 'idle' | 'busy' | 'won' | 'lost'`), input, boosters and HUD. It calls `step` and `replay`s the frames with `sleep`. A swap that makes no match is animated and reverted in the component (`step` returns `valid: false`). Input is ignored unless `phase === 'idle'`.
- `sim/bench.js` – Node script: random bot over seeded games (`node sim/bench.js [games] [seed0]`).
- `src/components/Pieces.jsx` – SVG rendering of candies, specials and blockers (swirl layer shading); `palette.js` – candy colours.

Editing `reference/level_147.json` hot-reloads the level. The goal count in `objectives` must match the total swirl layers on the board.
