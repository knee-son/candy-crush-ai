# Swirl Swap – Level 147

A React + Vite match-3 game. Each level is its own file in `reference/levels/`; game-wide settings are listed under *Game settings* below.

## Run

Node is a portable install at `%USERPROFILE%\tools\node` (no admin rights on this machine). Add it to PATH for the session and allow scripts for that shell only (PowerShell blocks `npm.ps1` otherwise; the setting resets when the window closes), then:

```powershell
$env:Path = "$env:USERPROFILE\tools\node;$env:Path"
Set-ExecutionPolicy -Scope Process -ExecutionPolicy Bypass
npm install
npm run dev
```

## Layout

- `reference/levels/level_<id>.json` – one file per level (edit one and the dev server reloads). See *Adding a level* below
- `src/levels.js` (browser) and `sim/levels.js` (Node) – find and load the level files
- `src/game/level.js` – `buildLevel(levelJson)` validates a level and turns its grid into the board (columns with candies = playable area, `X` columns = gaps, outer columns = side strips)
- `src/game/engine.js` – matching, specials, blocker damage, gravity, shuffle
- `src/game/rng.js` – seeded random number generator; every random choice in the rules takes one, so a seed replays a game exactly
- `src/game/sim.js` – headless simulator: `reset(level, seed)`, `legalActions(state)`, `step(state, action)` plays one whole turn (swap or tap → cascades → win/lose) and returns animation `frames`
- `sim/bench.js` – plays seeded games with a random bot and prints the win rate (`node sim/bench.js 100 1`)
- `sim/capture.js` – records a bot game into a standalone HTML replay (`node sim/capture.js greedy 1` → `captures/greedy-seed-1.html`)
- `src/App.jsx` – app shell with two pages, switched by URL hash: Play (`#/play`) and MLOps (`#/mlops`); `#/play?bot=greedy&seed=1` watches a bot play a seed
- `src/components/Game.jsx` – input, HUD and side panel (objective, seed); calls `sim.step` and animates the returned frames
- `src/pages/MLOps.jsx` – pipeline status, policy evaluation (runs in a Web Worker), environment facts, run history, model registry
- `src/ai/bots.js` – baseline policies (random, greedy one-step) and `playGame`; `src/ai/eval.worker.js` runs them off the main thread
- `src/components/Pieces.jsx` – piece art: PNG candies, pops, cannon and swirl blockers (from `src/assets/`), SVG for specials and the dark spiral; `palette.js` – candy colours

## Game settings

Shared by every level. They are constants at the top of `src/game/level.js` (`CANDY_COLORS`, `TILES`, `BLOCKERS`, `DEFAULTS`); change them there and update this section.

**Candy colours:** blue, orange, green, purple.

**Tile codes** (for `board.grid`):

| Code | Tile |
| --- | --- |
| `C` | Candy start cell. Its colour is randomised at game start from the level's `colors` |
| `S1`–`S5` | Swirl with 1–5 layers |
| `D` | Dark spiral (1 layer) |
| `X` | Air, not a playable cell |

**Blockers:**

| Kind | Max layers | Behaviour |
| --- | --- | --- |
| `swirl` | 5 | Loses one layer per adjacent match or power hit. Each layer cleared counts toward a `clear_blocker` swirl objective |
| `dark_spiral` | 1 | Cleared by an adjacent match or a power hit. Stops striped beams. Does not count toward the swirl objective |

**Defaults:** star thresholds 6000 / 12000 / 18000 (when a level omits `star_thresholds` or sets it to `null`); cannons that drop both normal and striped candies release 1 striped candy every 2 moves between them (unless the level sets `spawners.striped_rate`).

## Adding a level

Copy `reference/levels/level_147.json` to `reference/levels/level_<id>.json` and edit it. The app and the Node tools pick it up automatically (the app currently opens the lowest id; `LEVEL=<id> node sim/bench.js` runs another one). `buildLevel` rejects a malformed file with a message naming the level and the problem.

| Field | Meaning |
| --- | --- |
| `schema_version` | `2` |
| `id` | Level number, unique across files |
| `moves` | Moves allowed |
| `colors` | Candy colours in play (a subset of the game's candy colours, at least 3); omit for all |
| `objectives` | `[{ "type": "clear_blocker", "blocker": "swirl", "count": N }]`; N should equal the swirl layers on the board |
| `star_thresholds` | Optional. Three increasing scores; omit or `null` for the game default |
| `board.grid` | Rows top to bottom, all the same length, using the tile codes under *Game settings*. All-`X` border rows are allowed (they take no space in the game). Columns that contain `C` form the main board; non-void cells outside them are side strips, usually split off by an all-`X` column |
| `spawners` | Cannons, as lists of cell references per kind: `"normal": ["C2", …]` drops normal candies, `"striped": [...]` drops striped ones (a cell in both mixes them). A reference is a column letter and a 1-based row on the grid as written, counting the border rows; letters run A–H, J–Z (no I), so a 9-wide grid is A–H, J. Each cannon must sit on the top playable cell of its column. Optional `striped_rate: { "count": 1, "every": 2 }` sets how many striped candies the mixed cannons drop and how often, shared across the level (the fan wiki's "Element Spawn Notes", e.g. "Spawn 1 every 2 moves") |
| `source` | Free-form notes (theme, where it was transcribed from, notes); not read by the game |

## Rules as implemented

- Match 3+ to clear candies. A match damages swirls/dark tiles next to it by one layer.
- 4 in a row → striped candy, L/T → wrapped candy, 5 in a row → colour orb, 2x2 square → fish (lowest priority: a square that is also part of a 4/5/L/T makes that special instead). Swapping two specials triggers a combo.
- Fish: when set off it swims to one target: a swirl if any is left, then other blockers, then a random candy. Fish + fish = 3 fish; fish + striped/wrapped = the fish carries the stripe/blast to its target; fish + colour orb = every candy of the fish's colour becomes a fish.
- The starting candies get random colours each game (the grid letters in the JSON only mark where candies go), with no ready-made matches and at least one move.
- Tapping a special candy fires it without a match (costs a move).
- There are no boosters: swaps and special taps are the only actions.
- Wrapped candies explode twice: once when hit, then again after the board settles.
- Swirl shading: 1 layer = white; 2 = top-right + bottom-left quarters red; 3 = all red; 4 = top-right + bottom-left deep red; 5 = all deep red.
- Cannons sit where the level puts them (level 147: on top of every main column, dropping normal and striped candies, 1 striped candy every 2 moves).
- Striped quota: on moves `every`, 2·`every`, … the level is owed `count` more striped candies. During that turn's refills they go to randomly chosen new cells under mixed cannons. If no such cell refills, they stay owed for later refills. A cannon that drops only striped candies always drops them.
- A side strip with no cannon never holds candies; clear it with matches next to it or with stripes/blasts. A side strip with a cannon fills with candies from the top as its blockers clear, and those candies play like any other.
- Dark spirals are 1-layer blockers cleared by adjacent matches or powers. They stop striped beams and don't count toward the goal.
- Win by clearing all 66 swirl layers within 20 moves. Star thresholds (6k/12k/18k) are placeholders.
