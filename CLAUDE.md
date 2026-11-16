# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Environment

There is no system Node. A portable Node lives at `%USERPROFILE%\tools\node` (no admin rights on this machine); put it on PATH first in each shell:

```powershell
$env:Path = "$env:USERPROFILE\tools\node;$env:Path"
```

## Commands

- `npm run dev` – Vite dev server (for previews, use the `vite` config in `.claude/launch.json`, port 5173)
- `npm run build` – production build to `dist/`
- `npm run lint` – oxlint (react + oxc plugins, see `.oxlintrc.json`)

- `node sim/bench.js 100 1` – headless random-bot run; the quickest check that the rules still work and are deterministic

There is no test suite.

## Architecture

React 19 + Vite match-3 game for a single level. `App.jsx` imports `reference/level_147.json` directly and remounts `<Game>` via a `key` to restart. The README holds the full list of gameplay rules as implemented — keep it in sync when changing rules.

**Data flow**

- `src/game/level.js` – `buildLevel(json)` turns the level JSON into one unified grid `[left strip][main board][right strip]`. Each cell is `{ void }`, `{ candy: { id, color, special } }` or `{ blocker: { kind, layers } }`. Two JSON layouts are supported: one wide main grid (side strips separated by `X` columns) or main board + separate `left_column` / `right_column` boards. Candy letters in the grid only mark positions; colours are randomized at game start (`randomizeBoard`).
- `src/game/engine.js` – pure functions over the cell grid (each clones its input; never mutate React state cells). Key pieces:
  - `resolveStep(cells, { preferKeys, extraHits })` – one cascade step: find matches, chain-trigger specials via a hit queue, damage adjacent blockers, create new specials. Returns new cells plus `events` (for visual effects), score and swirl layers cleared. `preferKeys` decides where a created special lands (the swapped cells).
  - `applyGravity(cells, level)` – drops candies and spawns new ones from the cannons.
  - `comboHits` / `isComboSwap` – special+special swaps; `hasMove` / `shuffle` – dead-board handling.
  - Wrapped candies become `special: 'armed'` after their first blast and go off again on the next `resolveStep`.
- `src/game/rng.js` – `makeRng(seed)`; engine functions take an optional `rng` (default `Math.random`). Never call `Math.random` inside `src/game/`.
- `src/game/sim.js` – the turn logic, with no React or timers. `step(state, action)` runs a whole turn (swap / tap / booster `hits`), cascading and reshuffling, and returns `{ state, frames, valid, reward, done }`; `frames` are snapshot patches with `delay`/`events`/`toast` for animation. `legalActions` lists valid moves. Rule changes belong here or in `engine.js`, not in the component.
- `src/components/Game.jsx` – UI state (`phase: 'idle' | 'busy' | 'won' | 'lost'`), input, boosters and HUD. It calls `step` and `replay`s the frames with `sleep`. Input is ignored unless `phase === 'idle'`.
- `sim/bench.js` – Node script: random bot over seeded games (`node sim/bench.js [games] [seed0]`).
- `src/components/Pieces.jsx` – SVG rendering of candies, specials and blockers (swirl layer shading); `palette.js` – candy colours.

Editing `reference/level_147.json` hot-reloads the level. The goal count in `objectives` must match the total swirl layers on the board.
