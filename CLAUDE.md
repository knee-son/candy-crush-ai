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
- `node sim/capture.js greedy 1` – records one bot game (every animation frame, real Pieces.jsx artwork) into a standalone `captures/greedy-seed-1.html` player; fails if the capture differs from `playGame`

- `node tools/gen-assets.js --gallery` – rebuilds the gallery only. `node tools/gen-assets.js --dry-run` – lists the artwork jobs parsed from `reference/assets/README.md`. Without `--dry-run`, it generates the missing images with OpenAI's image API. It needs `OPENAI_API_KEY`, set in the environment or in `.env.local`. It also writes `reference/assets/gallery.html` for review. Changing the README's table layout means updating the parser.

- `node tests/legal-actions.js 200` – parity test: the fast local swap check (`swapMatcher` in `engine.js`, used by `legalActions` and `hasMove`) must agree with the full `findGroups(swapCells(...))` check on real game boards and random stress boards. Run it after changing match rules (`LEVEL=151` covers honey).
- `node tests/pieces.js` – rules test on tiny hand-made levels: jelly, honey, gum machines, special cannons, fixed starts. Run it after changing those rules.

There is no other test suite. `sim/bench.js`, `sim/capture.js` and the tests default to the latest level, like the app; set `LEVEL=147` for the old one.

## Project direction

The goal is to steer machine learning into this game: bots first, then a learned policy. Order of work:

1. **Done:** headless simulator (`sim.js`) and seeded RNG (`rng.js`); the UI replays the simulator's frames.
2. **Next:** bots in `src/ai/bots.js`, all on the MLOps page: random, greedy one-step, and open-loop MCTS (`makeMcts`, averages over sampled refills). They give win-rate baselines and training data. `cloneState` keeps the game's real rng position, so a lookahead on it sees the true refills; bots branch through `sampledClone` (reseeded from the bot rng) instead, and new bots must too.
3. **Then:** `src/game/encode.js` (board → network input, action index ↔ move) and a JSON-lines bridge `sim/server.js`; a Python `gymnasium` env in `ml/` wraps that bridge. Train by imitating the search bot, then fine-tune with PPO.
4. **Then:** export the model to ONNX, run it in the browser with `onnxruntime-web` in a Web Worker (`src/ai/`) for a hint button and autoplay.
5. **Also:** use bot win rates to tune level difficulty (move count, goal).

Design decisions to keep:

- JavaScript is the only copy of the rules. Python talks to it through the bridge; do not port the engine to Python unless speed forces it, and then add a parity test.
- Dependencies point downward: `src/game/` imports nothing outside itself; `sim/` and `src/components/` import `src/game/`; `ml/` only talks to `sim/server.js`.
- Planned layout `src/game/` rules, `src/components/` UI, `sim/` Node tools and bots, `src/ai/` browser agent, `ml/` Python training, `tests/`, `public/models/` shipped model, `data/` and `runs/` (gitignored).

## Architecture

React 19 + Vite match-3 game with several levels. `App.jsx` is the shell: a top bar and three hash-routed pages, Play (`#/play?level=<id>`, default the latest level), Levels (`#/levels`, `src/pages/Levels.jsx`) and MLOps (`#/mlops`, evaluates the level picked on Play; remounted per level). `#/play?level=151&bot=greedy&seed=1` makes the bot play that seed on the Play page with full animations (input off); the MLOps evaluation links to a win and a loss this way. Pages stay mounted once visited so a game or a running evaluation survives a tab switch. `<SvgDefs>` (the shared piece artwork) is rendered once in `App`. It loads the level files through `src/levels.js` (Node tools use `sim/levels.js`) and remounts `<Game>` via a `key` to restart or change level. The README holds the full list of gameplay rules as implemented — keep it in sync when changing rules.

**Data flow**

- Game-wide data (candy colours, tile and overlay codes, blocker kinds, goal kinds, spawn kinds, default star thresholds and special rate) are constants at the top of `src/game/level.js`, documented in the README's *Game settings* section; keep both in sync. `reference/levels/level_<id>.json` holds one level each (moves, colours, objectives, grid, spawner cells, optional overrides; `schema_version` 2); the README documents the fields.
- `src/game/level.js` – `buildLevel(levelJson)` validates a level file and turns it into one unified grid `[left strip][main board][right strip]`. Each cell is `{ void }`, or holds `candy: { id, color, special }` or `blocker: { kind, layers }`, plus optional `jelly` (layers under it) and `honey` (layers over it). The grid is one wide array; side strips are the non-void columns outside the candy columns, usually split off by an all-`X` column. `C` only marks a position; colours are randomized at game start (`randomizeBoard`); colour letters (`y`, `r-h`) fix a candy (`fixed: true`). The built level carries `objectives` (`[{ kind, count }]`, kinds `swirl` / `jelly` / `bubblegum`), `goals` (kind → count), `goal` (their sum) and `rates` (`{ striped, fish, wrap }`).
- `src/game/engine.js` – pure functions over the cell grid (each clones its input; never mutate React state cells). Key pieces:
  - `isFree(cell)` – a candy the player can move (one is there and no honey holds it). Use it, not `cell.candy`, wherever a move or match is decided.
  - `resolveStep(cells, { preferKeys, extraHits, rng })` – one cascade step: find matches, chain-trigger specials via a hit queue, damage adjacent blockers and honey, create new specials. A hit lands on honey first, then the blocker (a gum machine releases a bubblegum instead), then the candy; reaching the candy or clearing the blocker also takes a jelly layer. Returns new cells plus `events` (for visual effects), score and `cleared` (`{ swirl, jelly, bubblegum }` goal progress). `preferKeys` decides where a created special lands (the swapped cells).
  - `applyGravity(cells, level, rng, owed)` – drops candies and spawns new ones from the cannons; for each special kind places up to `owed[kind]` under mixed cannons and returns what is left, plus a `spawn` event per cannon that dropped a special (the UI makes that cannon recoil and flash). A kind with nothing owed draws no random numbers, so older levels replay unchanged. `sim.js` credits the quotas (`level.rates`) once per move and keeps them in `state.owed`.
  - `removeGumMachines` – called by `sim.js` when the bubblegum goal reaches 0.
  - `comboHits` / `isComboSwap` – special+special swaps; `hasMove` / `shuffle` – dead-board handling.
  - Wrapped candies become `special: 'armed'` after their first blast and go off again on the next `resolveStep`.
- `src/game/rng.js` – `makeRng(seed)` (mulberry32, with `getState`/`setState`). Engine functions take an optional `rng` (default `Math.random`). Never call `Math.random` inside `src/game/`; pass the rng through so seeds replay exactly.
- `src/game/sim.js` – the turn logic, with no React or timers.
  - `reset(level, seed)` → state `{ level, rng, cells, score, moves, goals, goalLeft, owed, status }`; `goals` is what is left per objective kind and `goalLeft` their sum.
  - `legalActions(state)` lists valid moves: `{ type: 'swap', a, b }` and `{ type: 'tap', x, y }`.
  - `step(state, action)` runs a whole turn (swap or tap; there are no boosters), cascading and reshuffling, and returns `{ state, frames, valid, reward, done }`. It does not mutate its input except that the shared rng advances; use `cloneState` to branch. Reward is goal units cleared (swirl layers, jelly, bubblegum) plus a win bonus.
  - `frames` are snapshot patches with `delay` / `events` / `toast`, used only for animation.
  - Rule changes belong in `sim.js` or `engine.js`, not in the component.
- `src/components/Game.jsx` – UI state (`phase: 'idle' | 'busy' | 'won' | 'lost'`), input and HUD. It calls `step` and `replay`s the frames with `sleep`. A swap that makes no match is animated and reverted in the component (`step` returns `valid: false`). Input is ignored unless `phase === 'idle'`.
- `sim/bench.js` – Node script: random bot over seeded games (`node sim/bench.js [games] [seed0]`).
- `src/components/Pieces.jsx` – piece rendering. Plain candies are PNGs in `src/assets/candies/` (160 px copies of `reference/assets/candy-<color>.png`, imported `?inline` and defined once in `<SvgDefs>`); stripes and wrappers are SVG drawn over the image (stripes masked by its alpha). Match pops (`PopArt`) and the cannon (`CannonArt`) are PNGs too, 160 px copies in `src/assets/fx/` (the cannon cropped to its outline). The five swirl blocker layers are PNGs as well, alpha-trimmed 160 px copies in `src/assets/blockers/`, stretched to a square (`reference/assets/swirl-<n>.png`). Fish, colour orb, the dark spiral and the other effects are still SVG/CSS. Art with no PNG yet (yellow and red candies and pops, jelly, honey, gum machine, bubblegum) is imported straight from the hand-made placeholders in `reference/assets/*.svg`; `tools/gen-assets.js` shows those in the gallery with a placeholder badge until the PNG exists. `palette.js` – candy colours.
- `src/pages/MLOps.jsx` – pipeline status (the `PIPELINE` array; update it as roadmap stages land), policy evaluation, environment facts, run history (browser `localStorage`) and an empty model registry. Evaluations run in `src/ai/eval.worker.js`.
- `src/ai/bots.js` – `POLICIES` (random, greedy one-step, MCTS) and `playGame(level, policy, seed)`. Bots use their own rng (`seed ^ 0x9e3779b9`), so the random bot matches `sim/bench.js` seed for seed. Add new bots here to get them on the MLOps page.

Editing a file in `reference/levels/` hot-reloads it. `LEVEL=<id>` picks the level for `sim/bench.js`, `sim/capture.js` and the tests. A swirl or jelly objective count should match the layers on the board (it is lowered to that, with a warning). The `level-<n>.jpg` screenshots in `reference/levels/` are reference for mechanics only; levels are original layouts, not copies of them.
