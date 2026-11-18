# Game assets

Everything for the new artwork lives in this folder: these prompts, and the generated images saved next to this file under the names in the **File name** column. The images replace the hand-drawn SVG art in `src/components/Pieces.jsx` and the CSS gradients in `src/App.css`.

**SVG placeholders.** Some pieces have no generated PNG yet. They have a simple hand-made SVG instead, saved here under the same name with `.svg` (`candy-yellow.svg` for `candy-yellow.png`). The game imports these SVGs directly; the gallery shows them with a *placeholder* badge. Once the PNG is made, copy a 160 px version into `src/assets/` and switch the import in `Pieces.jsx`. Current placeholders: yellow and red candies and their match pops, jelly (1 and 2 layers), honey (1–3 layers), the gum machine and bubblegum.

Each asset keeps the game's current shape language (each colour has its own silhouette, so the board stays readable for colour-blind players) and the colours in `src/components/palette.js`.

## Automated generation

`tools/gen-assets.js` reads the tables in this file and makes every image through OpenAI's image API. Keep the prompts here; the script has no copy of them, apart from the short shape name for each colour (`SHAPES`), which it uses in the special-candy prompts.

1. Put your key in `.env.local` in the repo root (gitignored): `OPENAI_API_KEY=sk-...`. This is an OpenAI API key, billed per image, not a ChatGPT subscription.
2. `node tools/gen-assets.js --dry-run` prints every job with its full prompt and reference images. It does not call the API.
3. `node tools/gen-assets.js` makes 4 candidates, `candy-blue.cand-1.png` to `-4.png`. Open `gallery.html`, rename the best one to `candy-blue.png`, and delete the rest.
4. Run it again and it makes the rest. Each job runs once its reference images exist (see the dry run): specials use their base candy, swirls 2–5 use swirl 1, and everything else uses `candy-blue.png` as a style reference.
5. Review `gallery.html`. It shows every asset at full size and at 64 and 48 px, with switches for greyscale and a light backdrop. Delete any file you don't like and run again; only missing files are remade. `--only <text>` limits the run to matching file names, and `--force` remakes files that already exist.

Other options: `--model` (default `gpt-image-1.5`; it must support transparent backgrounds), `--quality low|medium|high`, `--candidates <n>`, `--concurrency <n>`. `generated.json` records the prompt, references and model used for each file. The API cannot make 1920×1080, so the backgrounds come out at 1536×1024 and 1024×1536. Scale them with CSS `background-size: cover`.

## How to use (by hand)

1. Paste the **style block** first, then the asset prompt after it. Add the **negative prompt** if your tool supports one.
2. Make the first asset (`candy-blue.png`), pick the best result, and use it as the style/reference image for the rest (image-to-image, "style reference" or "consistent character" depending on the tool). This matters more than prompt wording for getting a matching set.
3. Export settings: **1024×1024 PNG with a transparent background** unless the row says otherwise, the object centred, filling about 80% of the frame, nothing cropped. The game draws pieces at about 48–64 px, so check every result at that size before keeping it.
4. Save it in this folder under the exact file name, then tick it off in the [checklist](#checklist).

### Style block (prefix for every prompt)

> Original casual mobile puzzle game asset, glossy hard-candy material, soft studio lighting from the upper left, one bright specular highlight top-left, gentle rim light, subtle inner glow, clean smooth shapes, bold readable silhouette, slightly chunky and toy-like, saturated but not neon, no outline drawing, 3D render look, straight-on front view, centred single object, transparent background, game sprite.

### Negative prompt

> text, letters, logo, watermark, signature, face, eyes (unless asked), hands, multiple objects, background scene, table, shadow on floor, cropped, blurry, noisy, photo, realistic food photography, brand mascot, existing game characters

---

## Candies

Keep the colour hex values close; they are the highlight / body / edge stops used today.

| Asset | File name | Prompt |
| --- | --- | --- |
| Blue candy | `candy-blue.png` | A perfectly round sphere-shaped hard candy, sapphire blue body (#2f7cf6), light sky-blue highlight (#9fd8ff), deep navy edges (#163f9e), like a polished glass marble made of sugar. |
| Orange candy | `candy-orange.png` | A tall egg-shaped oval hard candy, standing upright, tangerine orange body (#ff9418), warm yellow highlight (#ffe08a), burnt orange edges (#c4500a), juicy translucent look. |
| Green candy | `candy-green.png` | A soft rounded-square jelly cube candy, slightly wider than tall, with generously rounded corners, lime green body (#2ec43c), pale mint highlight (#b9ff9a), forest green edges (#13761f), gummy translucent material. |
| Purple candy | `candy-purple.png` | A hexagon-shaped faceted gem candy with softened corners, pointing up, grape purple body (#b13cf0), pink-lilac highlight (#f3b6ff), dark plum edges (#5e1795), cut-jewel facets with a sugary gloss. |
| Yellow candy | `candy-yellow.png` | A plump teardrop-shaped hard candy, point at the top, round at the bottom, lemon yellow body (#ffd21a), pale butter highlight (#fff3a0), deep amber edges (#c48a00), clear glossy sugar like a lemon drop. |
| Red candy | `candy-red.png` | A chunky kidney-shaped jelly bean lying on a diagonal, cherry red body (#ef2b2b), soft coral highlight (#ffb3a8), dark ruby edges (#9c0f14), smooth glossy candy shell. |

## Special candies

Make each `<color>` row once per colour (blue, orange, green, purple, yellow, red): swap in the colour words, shape and hex values from the candy table, and use the matching base candy as the reference image.

| Asset | File name | Prompt |
| --- | --- | --- |
| Striped, horizontal | `candy-<color>-h.png` | The same [colour] [shape] candy, wrapped with three bold glossy white horizontal bands running left to right, like a peppermint stripe, bands follow the curve of the candy. |
| Striped, vertical | `candy-<color>-v.png` | The same [colour] [shape] candy, with three bold glossy white vertical bands running top to bottom, like a peppermint stripe, bands follow the curve of the candy. |
| Wrapped | `candy-<color>-wrap.png` | The same [colour] [shape] candy, slightly smaller, sitting inside a square of shiny semi-transparent cellophane wrapper with rounded corners, the wrapper tinted [colour], twisted crinkled corners, reflective plastic sheen. |
| Wrapped, armed | `candy-<color>-armed.png` | The same wrapped [colour] candy, wrapper torn open and crackling, glowing hot from inside with a bright white-yellow core, small sparks and an energetic pulse, about to burst again. |
| Fish | `candy-<color>-fish.png` | A small chubby gummy fish candy facing left, [colour] translucent jelly body with the same highlight and edge colours, forked tail fin on the right, small dorsal fin on top, one round white eye with a dark pupil, cute and friendly, side view. |
| Colour orb | `candy-orb.png` | A round glowing sugar orb, swirling rainbow shell of pink, gold, green, blue and violet bands spiralling around it, a pearly white-lavender glowing core visible through it, tiny sprinkle sparkles on the surface, magical and powerful, the most eye-catching piece on the board. |

## Blockers

Make `swirl-1.png` first, then make 2–5 with image-to-image from it at low strength so the shape stays identical and only the colour and height change.

| Asset | File name | Prompt |
| --- | --- | --- |
| Swirl, 1 layer | `swirl-1.png` | A square tile of soft white meringue frosting with rounded corners, piped into a four-petal pinwheel swirl seen from above, creamy white petals with pale pink edges (#e6c8d1), small round white pearl in the centre, glossy sugar highlights on each petal, slightly raised off the board. |
| Swirl, 2 layers | `swirl-2.png` | Same meringue pinwheel tile, top-right and bottom-left petals tinted strawberry pink (#f47592), the other two still white. |
| Swirl, 3 layers | `swirl-3.png` | Same meringue pinwheel tile, all four petals strawberry pink (#f47592), thicker and taller frosting. Also used as the goal icon in the HUD. |
| Swirl, 4 layers | `swirl-4.png` | Same tile, top-right and bottom-left petals deep cherry red (#c4153d) and glossy like syrup, the other two strawberry pink, tall thick frosting. |
| Swirl, 5 layers | `swirl-5.png` | Same tile, all four petals deep cherry red (#c4153d) with dark crimson edges (#86092a), thickest tallest frosting, looks heavy and tough. |
| Gum machine | `gum-machine.png` | A small square tile-sized gumball machine seen from the front, clear glass globe packed with round pink, lilac and white bubblegum balls, teal metal base (#33c3c7 to #1d7f8c) with a gold coin dial in the middle, cheerful and toy-like. |
| Dark spiral | `dark-spiral.png` | A square tile of dark liquorice with rounded corners, seen from above, nearly black (#17161d) with three concentric rounded-square grooves in charcoal grey (#4a4858), a small glossy white sugar bead in the centre, matte rubbery surface with a faint sheen, solid and heavy, reads as a wall. |

## Jelly, honey and bubblegum

Jelly sits under a cell's contents and honey over them, so both must stay see-through: the candy or blocker in the cell has to read clearly through them at 48 px.

| Asset | File name | Prompt |
| --- | --- | --- |
| Jelly, 1 layer | `jelly-1.png` | A flat square tile of clear pale-blue jelly with rounded corners, seen from above, very thin and translucent (#d9f0ff to #8fc4ff), a soft glossy highlight along the top-left edge, slightly wobbly surface, mostly see-through. |
| Jelly, 2 layers | `jelly-2.png` | Same jelly tile, thicker and deeper violet (#b6a8ff to #6a52e0), a second inner rim visible, still translucent. |
| Honey, 1 layer | `honey-1.png` | A square tile of thin golden honey with rounded corners seen from above, translucent amber (#ffd76a to #f0a020), glossy, short drips hanging from the bottom edge, mostly see-through. |
| Honey, 2 layers | `honey-2.png` | Same honey tile, thicker and darker amber (#e08a10), one visible ripple across the middle, less see-through. |
| Honey, 3 layers | `honey-3.png` | Same honey tile, thickest and darkest amber (#c46e00), two ripples, long drips, looks sticky and heavy. |
| Bubblegum | `bubblegum.png` | Three glossy round bubblegum balls in a small pile, two bubblegum pink (#ffb3d9 to #e0559e) and one lilac (#dcc8ff to #9a6be6), soft highlights. Used as the goal icon and the piece that pops out of a gum machine. |

## Board and scene

| Asset | File name | Prompt |
| --- | --- | --- |
| Background, landscape (1920×1080 JPG) | `bg-landscape.jpg` | Dreamy dessert-land landscape at dusk, rolling hills of pink frosting, distant wafer towers and lollipop trees, soft out-of-focus bokeh, rich raspberry and plum tones with warm golden light, low contrast in the centre so a game board can sit on top, painterly, no characters, no text. |
| Background, portrait (1080×1920 JPG) | `bg-portrait.jpg` | Same prompt as the landscape background, composed for a tall phone screen. |
| Board frame | `board-frame.png` | Top-down rectangular game board frame, translucent indigo glass panel (#282452) with a thin soft-lilac glowing rim and rounded corners, slightly frosted, empty inside, transparent outside. |
| Tile, light | `tile-a.png` | A single square board cell seen from above, faintly frosted indigo glass, very subtle, lighter variant for a checkerboard, seamless edges, transparent background. |
| Tile, dark | `tile-b.png` | Same as the light tile, darker variant for a checkerboard. |
| Cannon / spawner | `cannon.png` | A small teal candy dispenser nozzle seen from the front, pointing down, glossy teal (#48c6c6 to #1d7f8c) with a white and magenta peppermint-striped ring at the mouth, cute and mechanical, transparent background. |

## Effects

| Asset | File name | Prompt |
| --- | --- | --- |
| Match pop (one per colour) | `fx-pop-<color>.png` | A burst of sugar crystals and soft round sparkles exploding outward from the centre, white core fading to [colour] at the edges, no background, transparent, game VFX. |
| Striped beam | `fx-beam.png` | A long thin horizontal energy beam, bright white centre line fading to a soft pink-gold glow at the edges, small sparkles along it, transparent background, tileable left to right. |
| Wrapped blast | `fx-blast.png` | A round shockwave ring of warm golden light with sugar sparkles and glowing confetti, bright white centre, transparent background. |
| Swirl crumble | `fx-swirl.png` | Small chunks of pink and white meringue flying apart with powdered sugar dust, transparent background. |

## UI

| Asset | File name | Prompt |
| --- | --- | --- |
| Star, filled | `star-on.png` | A chunky five-point star with rounded tips, glossy golden caramel with a bright highlight, transparent background. |
| Star, empty | `star-off.png` | The same star shape, dull translucent grey-pink glass, transparent background. |
| Win banner | `banner-win.png` | A wide ribbon banner made of glossy pink fondant with gold trim, curled ends, empty centre for text, transparent background, no text. |

---

## Checklist

68 files. Tick each one once it is saved here under that name and looks right at 48–64 px. A file with only an SVG placeholder stays unticked.

**Candies (6)**
- [x] `candy-blue.png` (make this first; it is the style reference)
- [x] `candy-orange.png`
- [x] `candy-green.png`
- [x] `candy-purple.png`
- [ ] `candy-yellow.png` (SVG placeholder)
- [ ] `candy-red.png` (SVG placeholder)

**Specials (31)**
- [ ] `candy-blue-h.png`
- [ ] `candy-blue-v.png`
- [ ] `candy-blue-wrap.png`
- [ ] `candy-blue-armed.png`
- [ ] `candy-blue-fish.png`
- [ ] `candy-orange-h.png`
- [ ] `candy-orange-v.png`
- [ ] `candy-orange-wrap.png`
- [ ] `candy-orange-armed.png`
- [ ] `candy-orange-fish.png`
- [ ] `candy-green-h.png`
- [ ] `candy-green-v.png`
- [ ] `candy-green-wrap.png`
- [ ] `candy-green-armed.png`
- [ ] `candy-green-fish.png`
- [ ] `candy-purple-h.png`
- [ ] `candy-purple-v.png`
- [ ] `candy-purple-wrap.png`
- [ ] `candy-purple-armed.png`
- [ ] `candy-purple-fish.png`
- [ ] `candy-yellow-h.png`
- [ ] `candy-yellow-v.png`
- [ ] `candy-yellow-wrap.png`
- [ ] `candy-yellow-armed.png`
- [ ] `candy-yellow-fish.png`
- [ ] `candy-red-h.png`
- [ ] `candy-red-v.png`
- [ ] `candy-red-wrap.png`
- [ ] `candy-red-armed.png`
- [ ] `candy-red-fish.png`
- [ ] `candy-orb.png`

**Blockers (7)**
- [x] `swirl-1.png`
- [x] `swirl-2.png`
- [x] `swirl-3.png`
- [x] `swirl-4.png`
- [x] `swirl-5.png`
- [ ] `gum-machine.png` (SVG placeholder)
- [ ] `dark-spiral.png`

**Jelly, honey and bubblegum (6)**
- [ ] `jelly-1.png` (SVG placeholder)
- [ ] `jelly-2.png` (SVG placeholder)
- [ ] `honey-1.png` (SVG placeholder)
- [ ] `honey-2.png` (SVG placeholder)
- [ ] `honey-3.png` (SVG placeholder)
- [ ] `bubblegum.png` (SVG placeholder)

**Board and scene (6)**
- [ ] `bg-landscape.jpg`
- [ ] `bg-portrait.jpg`
- [ ] `board-frame.png`
- [ ] `tile-a.png`
- [ ] `tile-b.png`
- [x] `cannon.png`

**Effects (9)**
- [x] `fx-pop-blue.png`
- [x] `fx-pop-orange.png`
- [x] `fx-pop-green.png`
- [x] `fx-pop-purple.png`
- [ ] `fx-pop-yellow.png` (SVG placeholder)
- [ ] `fx-pop-red.png` (SVG placeholder)
- [ ] `fx-beam.png`
- [ ] `fx-blast.png`
- [ ] `fx-swirl.png`

**UI (3)**
- [ ] `star-on.png`
- [ ] `star-off.png`
- [ ] `banner-win.png`

**Final checks**
- [ ] All candies share the same lighting direction and gloss
- [ ] Each colour is still recognisable by shape alone (try a greyscale screenshot)
- [ ] Specials are clearly different from plain candies at board size
- [ ] Swirl layers 1–5 are easy to tell apart at a glance
- [ ] Every PNG has a real transparent background (no white or checkerboard baked in)
