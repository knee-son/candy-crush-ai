# Swirl Swap

A React + Vite match-3 game. Each level is its own file in `reference/levels/` (147, 148, 150, 151 so far); game-wide settings are listed under *Game settings* below. The app opens on the latest level; the Levels page lists them all.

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
- `src/App.jsx` – app shell with three pages, switched by URL hash: Play (`#/play?level=150`, default the latest level), Levels (`#/levels`) and MLOps (`#/mlops`, evaluates the level picked on Play); `#/play?level=151&bot=greedy&seed=1` watches a bot play a seed
- `src/pages/Levels.jsx` – every level file as a card: a map of the board, moves, colours, objectives, what is on the board, Play and Watch links
- `src/levelInfo.js` – plain-language facts about a level (objective labels, the "On this board" rules), shared by Play and Levels
- `src/components/Game.jsx` – input, HUD and side panel (objective, seed); calls `sim.step` and animates the returned frames
- `src/pages/MLOps.jsx` – pipeline status, policy evaluation (runs in a Web Worker), environment facts, run history, model registry
- `src/ai/bots.js` – baseline policies (random, greedy one-step) and `playGame`; `src/ai/eval.worker.js` runs them off the main thread
- `src/components/Pieces.jsx` – piece art: PNG candies, pops, cannon and swirl blockers (from `src/assets/`), SVG for specials and the dark spiral, and SVG placeholders from `reference/assets/*.svg` for art without a PNG yet (yellow and red candies, jelly, honey, gum machine, bubblegum); `palette.js` – candy colours
- `tests/legal-actions.js` – parity test for the fast swap check; `tests/pieces.js` – rules test for jelly, honey, gum machines, special cannons and fixed starts

## Game settings

Shared by every level. They are constants at the top of `src/game/level.js` (`CANDY_COLORS`, `TILES`, `BLOCKERS`, `DEFAULTS`); change them there and update this section.

**Candy colours:** blue, orange, green, purple, yellow, red.

**Tile codes** (for `board.grid`). A cell is one base code, optionally followed by overlays joined with `+`: `"C+J2"` is a random candy on two-layer jelly, `"D+H2"` a dark spiral in two layers of honey.

| Code | Tile |
| --- | --- |
| `C` | Candy start cell. Its colour is randomised at game start from the level's `colors` |
| `b` `o` `g` `p` `y` `r` | A candy with a fixed colour (blue, orange, green, purple, yellow, red). Add `-h`, `-v`, `-w` or `-f` for a striped (horizontal / vertical beam), wrapped or fish candy: `y-h`. A board made only of these starts exactly as written (a *fixed start*); otherwise the `C` cells are randomised around them |
| `S1`–`S5` | Swirl with 1–5 layers |
| `D` | Dark spiral (1 layer) |
| `M` | Gum machine |
| `X` | Air, not a playable cell |
| `+J1`, `+J2` | Overlay: jelly with 1 or 2 layers under the cell (not under a gum machine) |
| `+H1`–`+H3` | Overlay: honey with 1–3 layers over the cell's candy or blocker |

**Blockers:**

| Kind | Max layers | Behaviour |
| --- | --- | --- |
| `swirl` | 5 | Loses one layer per adjacent match or power hit. Each layer cleared counts toward a `clear_blocker` swirl objective |
| `dark_spiral` | 1 | Cleared by an adjacent match or a power hit. Stops striped beams. Does not count toward the swirl objective |
| `gum_machine` | – | Every hit (an adjacent match or a power hit) releases one bubblegum toward a `collect bubblegum` objective; the machine itself never wears down. All machines leave the board the moment that objective is met. A level with machines must have that objective |

**Jelly and honey** are layers on a cell rather than blockers:

| Kind | Max layers | Behaviour |
| --- | --- | --- |
| Jelly | 2 | Lies under the cell. A hit that destroys or sets off the candy on it, lands on an empty cell, or clears the blocker over it (its last layer) takes one jelly layer off. Each layer counts toward a `clear_jelly` objective |
| Honey | 3 | Lies over the cell's candy or blocker and holds it: that candy cannot be swapped, matched or tapped, does not fall, and nothing falls through the cell. Honey loses a layer when a candy next to it is destroyed (by a match or any power) or when it is hit itself; the contents are safe until it is gone. Does not count toward any objective |

**Defaults:** star thresholds 6000 / 12000 / 18000 (when a level omits `star_thresholds` or sets it to `null`); cannons that drop both normal candies and a special kind release 1 of that special every 2 moves between them (unless the level sets `spawners.striped_rate`, `fish_rate` or `wrapped_rate`).

## Adding a level

Copy `reference/levels/level_147.json` (or `level_151.json` for jelly, honey and gum machines) to `reference/levels/level_<id>.json` and edit it. The app and the Node tools pick it up automatically (both default to the highest id; `#/play?level=<id>` or `LEVEL=<id> node sim/bench.js` picks another one). `buildLevel` rejects a malformed file with a message naming the level and the problem.

| Field | Meaning |
| --- | --- |
| `schema_version` | `2` |
| `id` | Level number, unique across files |
| `moves` | Moves allowed |
| `colors` | Candy colours in play (a subset of the game's candy colours, at least 3); omit for all |
| `objectives` | One or more goals, each kind at most once; all must be met to win. `{ "type": "clear_blocker", "blocker": "swirl", "count": N }` (N = swirl layers on the board), `{ "type": "clear_jelly", "count": N }` (N = jelly layers on the board), `{ "type": "collect", "item": "bubblegum", "count": N }` (hits on gum machines). A count above what the board holds is lowered to it, with a warning |
| `star_thresholds` | Optional. Three increasing scores; omit or `null` for the game default |
| `board.grid` | Rows top to bottom, all the same length, using the tile codes under *Game settings*. All-`X` border rows are allowed (they take no space in the game). Columns that contain `C` form the main board; non-void cells outside them are side strips, usually split off by an all-`X` column |
| `spawners` | Cannons, as lists of cell references per kind: `"normal": ["C2", …]` drops normal candies; `"striped"`, `"fish"` and `"wrapped"` drop those specials (a cell in `normal` and a special list mixes them; a cannon with only specials always drops one of them). The cannon shows a badge for each special it drops. A reference is a column letter and a 1-based row on the grid as written, counting the border rows; letters run A–H, J–Z (no I), so a 9-wide grid is A–H, J. Each cannon must sit on the top playable cell of its column. Optional `striped_rate: { "count": 1, "every": 2 }` sets how many striped candies the mixed cannons drop and how often, shared across the level (the fan wiki's "Element Spawn Notes", e.g. "Spawn 1 every 2 moves"); `fish_rate` and `wrapped_rate` do the same for fish and wrapped cannons |
| `source` | Free-form notes (theme, where it was transcribed from, notes); not read by the game |

## Rules as implemented

- Match 3+ to clear candies. A match damages swirls/dark tiles next to it by one layer.
- 4 in a row → striped candy, L/T → wrapped candy, 5 in a row → colour orb, 2x2 square → fish (lowest priority: a square that is also part of a 4/5/L/T makes that special instead). Swapping two specials triggers a combo.
- Fish: when set off it swims to one target: a swirl if any is left, then other blockers, then a random candy. Fish + fish = 3 fish; fish + striped/wrapped = the fish carries the stripe/blast to its target; fish + colour orb = every candy of the fish's colour becomes a fish.
- The starting candies get random colours each game (a `C` in the JSON only marks where a candy goes), with no ready-made matches and at least one move. Colour letters (`y`, `r-h`, …) fix a candy instead; a board of only those starts exactly as written.
- Tapping a special candy fires it without a match (costs a move).
- There are no boosters: swaps and special taps are the only actions.
- Wrapped candies explode twice: once when hit, then again after the board settles.
- Swirl shading: 1 layer = white; 2 = top-right + bottom-left quarters red; 3 = all red; 4 = top-right + bottom-left deep red; 5 = all deep red.
- Cannons sit where the level puts them (level 147: on top of every main column, dropping normal and striped candies, 1 striped candy every 2 moves).
- Special quota (striped, fish and wrapped, each counted on its own): on moves `every`, 2·`every`, … the level is owed `count` more of that special. During that turn's refills they go to randomly chosen new cells under mixed cannons. If no such cell refills, they stay owed for later refills. A cannon that drops only specials always drops them.
- Jelly, honey and gum machines: see *Game settings*. Jelly can sit under swirls and other blockers; it goes with the blocker's last layer. Honey stops gravity like a blocker, and a dead-board shuffle leaves candies in honey where they are.
- Fish go for goal pieces first (swirls, jelly that is not under a blocker, gum machines), then other blockers and honey, then any candy.
- A side strip with no cannon never holds candies; clear it with matches next to it or with stripes/blasts. A side strip with a cannon fills with candies from the top as its blockers clear, and those candies play like any other.
- Dark spirals are 1-layer blockers cleared by adjacent matches or powers. They stop striped beams and don't count toward the goal.
- Win by meeting every objective within the move limit (level 147: all 66 swirl layers in 20 moves). Star thresholds (6k/12k/18k) are placeholders.

## Levels

| Level | Moves | Goal | What it shows |
| --- | --- | --- | --- |
| 147 | 20 | 66 swirl layers | Swirls in side strips and under a row of dark spirals; striped cannons |
| 148 | 16 | 106 jelly | Fixed start, jelly everywhere with a two-layer centre, fish cannons, five colours |
| 150 | 20 | 80 jelly + 45 swirl layers | Two-layer jelly ring, jelly under swirls, wrapped and striped cannons |
| 151 | 25 | 20 bubblegum + 21 jelly + 33 swirl layers | Honey over candies and dark spirals, gum machines in the board and side strips |

Levels 148–151 are original layouts, tuned with the bots. Win rates at the current move counts (random over seeds 1–100, greedy over 1–40): 148 random 8%, greedy 78%; 150 random 34%, greedy 98% (the easiest); 151 random 0%, greedy 55%.
