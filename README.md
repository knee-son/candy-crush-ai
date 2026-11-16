# Swirl Swap – Level 147

A React + Vite match-3 level built from `reference/level_147.json`.

## Run

Node is a portable install at `%USERPROFILE%\tools\node` (no admin rights on this machine). Add it to PATH for the session, then:

```powershell
$env:Path = "$env:USERPROFILE\tools\node;$env:Path"
npm install
npm run dev
```

## Layout

- `reference/level_147.json` – the level data the game loads directly (edit it and the dev server reloads)
- `src/game/level.js` – turns the JSON grid into the board (columns with candies = playable area, `X` columns = gaps, outer columns = side strips)
- `src/game/engine.js` – matching, specials, blocker damage, gravity, shuffle
- `src/game/rng.js` – seeded random number generator; every random choice in the rules takes one, so a seed replays a game exactly
- `src/game/sim.js` – headless simulator: `reset(level, seed)`, `legalActions(state)`, `step(state, action)` plays one whole turn (swap or tap → cascades → win/lose) and returns animation `frames`
- `sim/bench.js` – plays seeded games with a random bot and prints the win rate (`node sim/bench.js 100 1`)
- `src/components/Game.jsx` – input, boosters, HUD; calls `sim.step` and animates the returned frames
- `src/components/Pieces.jsx` – SVG candies and blockers; `palette.js` – candy colours

## Rules as implemented

- Match 3+ to clear candies. A match damages swirls/dark tiles next to it by one layer.
- 4 in a row → striped candy, L/T → wrapped candy, 5 in a row → colour orb, 2x2 square → fish (lowest priority: a square that is also part of a 4/5/L/T makes that special instead). Swapping two specials triggers a combo.
- Fish: when set off it swims to one target: a swirl if any is left, then other blockers, then a random candy. Fish + fish = 3 fish; fish + striped/wrapped = the fish carries the stripe/blast to its target; fish + colour orb = every candy of the fish's colour becomes a fish.
- The starting candies get random colours each game (the grid letters in the JSON only mark where candies go), with no ready-made matches and at least one move.
- Tapping a special candy fires it without a match (costs a move).
- Wrapped candies explode twice: once when hit, then again after the board settles.
- Swirl shading: 1 layer = white; 2 = top-right + bottom-left quarters red; 3 = all red; 4 = top-right + bottom-left deep red; 5 = all deep red.
- Cannons above each main column drop new candies; about 12% of them are striped.
- Side strips hold no candies. You can only clear them with matches next to them, or with stripes/blasts.
- Dark spirals are 1-layer blockers cleared by adjacent matches or powers. They stop striped beams and don't count toward the goal.
- Win by clearing all 66 swirl layers within 20 moves. Star thresholds (6k/12k/18k) are placeholders.
