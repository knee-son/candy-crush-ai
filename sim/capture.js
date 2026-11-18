// Records one bot game and writes a self-contained HTML replay (no server needed to watch it).
// Usage: node sim/capture.js [policy=greedy] [seed=1] [out=captures/<policy>-seed-<seed>.html]
//
// The game is played by the simulator exactly as the Play page's bot replay plays it, and every
// animation frame is stored. Pieces are drawn with the real Pieces.jsx artwork (rendered once
// through Vite's SSR loader), and the page reuses App.css, so it looks like the game.
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createServer } from 'vite';
import { loadLevel } from './levels.js';
import { legalActions, reset, step } from '../src/game/sim.js';
import { makeRng } from '../src/game/rng.js';
import { BOT_SEED_SALT, POLICIES, playGame } from '../src/ai/bots.js';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const policyId = process.argv[2] ?? 'greedy';
const seed = Number(process.argv[3] ?? 1);
const out = resolve(root, process.argv[4] ?? `captures/${policyId}-seed-${seed}.html`);
if (!POLICIES[policyId]) throw new Error(`Unknown policy "${policyId}". Try: ${Object.keys(POLICIES).join(', ')}`);

const level = loadLevel(process.env.LEVEL);

// ---------- record ----------
const pieceKey = (c) => {
  if (c.candy) return `c:${c.candy.color}:${c.candy.special || ''}`;
  if (c.blocker) return c.blocker.kind === 'swirl' ? `b:swirl:${Math.min(5, c.blocker.layers)}` : `b:${c.blocker.kind}`;
  return null;
};
// Per cell: 0 = air, 1 = empty, else [candyId | null, piece key | null, drop, blocker layers, jelly, honey].
const encodeCells = (cells) =>
  cells.map((row) =>
    row.map((c) => {
      if (c.void) return 0;
      const jelly = c.jelly || 0;
      const honey = c.honey || 0;
      if (c.candy) return [c.candy.id, pieceKey(c), c.candy.drop || 0, 0, jelly, honey];
      if (c.blocker) return [null, pieceKey(c), 0, c.blocker.layers, jelly, honey];
      return jelly || honey ? [null, null, 0, 0, jelly, honey] : 1;
    }),
  );

const describe = (a) => (a.type === 'swap' ? `swap (${a.a.x},${a.a.y}) ↔ (${a.b.x},${a.b.y})` : `tap special at (${a.x},${a.y})`);

let state = reset(level, seed);
const botRng = makeRng(seed ^ BOT_SEED_SALT);
let snap = { cells: state.cells, score: state.score, moves: state.moves, goals: state.goals, goalLeft: state.goalLeft };
const frames = [];
const turns = [];
const push = (extra) => frames.push({ cells: encodeCells(snap.cells), score: snap.score, moves: snap.moves, goals: snap.goals, goalLeft: snap.goalLeft, ...extra });
push({ delay: 1200, turn: 0 });

while (state.status === 'playing') {
  const acts = legalActions(state);
  if (!acts.length) break;
  const action = POLICIES[policyId].act(state, acts, botRng);
  const mark = action.type === 'swap' ? [action.a, action.b] : [{ x: action.x, y: action.y }];
  const turn = turns.length + 1;
  const goalBefore = state.goalLeft;
  turns.push({ turn, frame: frames.length, label: describe(action), legal: acts.length });
  push({ delay: 420, turn, mark });
  const r = step(state, action);
  for (const f of r.frames) {
    const { delay, events, toast, status: _s, ...patch } = f;
    snap = { ...snap, ...patch };
    push({ delay: delay || 0, turn, events, toast });
  }
  state = r.state;
  turns[turns.length - 1].layers = goalBefore - state.goalLeft;
  frames[frames.length - 1].delay = 700;
}
const result = { status: state.status, score: state.score, goals: state.goals, goalLeft: state.goalLeft, movesLeft: state.moves, turns: turns.length };

// Same game as the evaluation? (playGame is what the MLOps page runs.)
const check = playGame(level, policyId, seed);
if (check.score !== result.score || check.turns !== result.turns) {
  throw new Error(`Capture diverged from playGame: ${JSON.stringify(check)} vs ${JSON.stringify(result)}`);
}

// ---------- render pieces with the real artwork ----------
const vite = await createServer({ root, logLevel: 'error', server: { middlewareMode: true }, appType: 'custom' });
const { createElement: h } = await import('react');
const { renderToStaticMarkup } = await import('react-dom/server');
const Pieces = await vite.ssrLoadModule('/src/components/Pieces.jsx');
const keys = new Set();
frames.forEach((f) => f.cells.flat().forEach((c) => Array.isArray(c) && c[1] && keys.add(c[1])));
level.colors.forEach((col) => keys.add(`c:${col}:fish`)); // fish effects
const pieces = {};
level.colors.forEach((col) => (pieces[`pop:${col}`] = renderToStaticMarkup(h(Pieces.PopArt, { color: col }))));
const { SPAWN_SPECIALS } = await vite.ssrLoadModule('/src/game/engine.js');
const cannonDrops = (s) => SPAWN_SPECIALS.filter((k) => s[k]);
for (const s of level.spawners.values()) pieces[`cannon:${cannonDrops(s)}`] ??= renderToStaticMarkup(h(Pieces.CannonArt, { drops: cannonDrops(s) }));
[1, 2].forEach((n) => (pieces[`jelly:${n}`] = renderToStaticMarkup(h(Pieces.JellyArt, { layers: n }))));
[1, 2, 3].forEach((n) => (pieces[`honey:${n}`] = renderToStaticMarkup(h(Pieces.HoneyArt, { layers: n }))));
pieces.gumball = renderToStaticMarkup(h(Pieces.BubblegumArt));
for (const k of keys) {
  const [t, a, b] = k.split(':');
  pieces[k] = renderToStaticMarkup(
    t === 'c' ? h(Pieces.Candy, { candy: { color: a, special: b || null } }) : h(Pieces.Blocker, { blocker: { kind: a, layers: Number(b) || 1 } }),
  );
}
const defs = renderToStaticMarkup(h(Pieces.SvgDefs));
const goalIcons = Object.fromEntries(level.objectives.map((o) => [o.kind, renderToStaticMarkup(h(Pieces.GoalIcon, { kind: o.kind, size: level.objectives.length > 1 ? 24 : 30 }))]));
const { GOAL_LABELS } = await vite.ssrLoadModule('/src/levelInfo.js');
const { CANDY_SWATCH } = await vite.ssrLoadModule('/src/components/palette.js');
await vite.close();

const css = readFileSync(resolve(root, 'src/App.css'), 'utf8');
const data = {
  title: `${POLICIES[policyId].label} bot · Level ${level.number} · seed ${seed}`,
  policy: POLICIES[policyId].label,
  seed,
  level: {
    number: level.number, moves: level.moves, goal: level.goal, H: level.H, W: level.W,
    colType: level.colType, voidCol: level.voidCol, spawners: [...level.spawners].map(([x, s]) => [x, s.y, `cannon:${cannonDrops(s)}`]), thresholds: level.thresholds,
    objectives: level.objectives, goalLabels: GOAL_LABELS,
  },
  frames, turns, result, pieces, swatch: CANDY_SWATCH,
};

mkdirSync(dirname(out), { recursive: true });
writeFileSync(out, page(data, css, defs, goalIcons));
console.log(`${result.status} in ${result.turns} turns, score ${result.score}, ${frames.length} frames → ${out}`);

// ---------- page ----------
function page(d, css, defs, goalIcons) {
  const json = JSON.stringify(d).replace(/</g, '\\u003c');
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<title>Replay · ${d.title}</title>
<style>
:root { --font-ui: 'Segoe UI Variable Text', 'Segoe UI', system-ui, sans-serif; --font-game: 'Trebuchet MS', 'Segoe UI', system-ui, sans-serif; --accent: #ff5c8a; color-scheme: dark; }
* { box-sizing: border-box; }
html, body { margin: 0; min-height: 100%; }
body {
  font-family: var(--font-game); color: #fff;
  background:
    radial-gradient(ellipse 60% 22% at 20% 100%, #ffb347 0%, transparent 70%),
    radial-gradient(ellipse 60% 26% at 80% 100%, #ff8a3d 0%, transparent 70%),
    linear-gradient(180deg, #5c0d22 0%, #a3203f 45%, #d23c4a 80%, #f0683f 100%);
  background-attachment: fixed;
}
button { font: inherit; cursor: pointer; color: inherit; }
${css}
.wrap { max-width: 980px; margin: 0 auto; padding: 20px 16px 32px; display: flex; gap: 24px; justify-content: center; flex-wrap: wrap; }
.col { display: flex; flex-direction: column; align-items: center; gap: 12px; }
.title { font-family: var(--font-ui); text-align: center; }
.title h1 { margin: 0; font-size: 18px; }
.title p { margin: 4px 0 0; font-size: 13px; color: #f1cdd8; }
.hud { max-width: 440px; }
.board { margin-top: calc(var(--cell) * 0.5); }
.player { width: 100%; max-width: 440px; display: flex; flex-direction: column; gap: 8px; font-family: var(--font-ui); }
.player-row { display: flex; gap: 8px; align-items: center; }
.player button { height: 32px; padding: 0 14px; border-radius: 8px; border: 1px solid rgba(255,255,255,.22); background: rgba(20,6,14,.6); font-size: 13px; font-weight: 600; }
.player button.on { background: rgba(255,255,255,.2); }
.player input[type=range] { flex: 1; accent-color: var(--accent); }
.player .frame-n { font-size: 12px; color: #f1cdd8; font-variant-numeric: tabular-nums; min-width: 64px; text-align: right; }
.turns { width: 280px; font-family: var(--font-ui); }
.turns ol { list-style: none; margin: 0; padding: 0; }
.turns li button { width: 100%; text-align: left; display: grid; grid-template-columns: 28px 1fr auto; gap: 6px; padding: 7px 10px; border: none; border-radius: 8px; background: transparent; font-size: 12.5px; color: #f1cdd8; }
.turns li button:hover { background: rgba(255,255,255,.08); }
.turns li button.on { background: rgba(255,255,255,.16); color: #fff; }
.turns .n { color: #ffc9a3; font-weight: 700; }
.turns .gain { font-variant-numeric: tabular-nums; color: #fff; }
.no-anim .candy, .no-anim .fx, .no-anim .blocker-wrap { transition: none !important; animation: none !important; }
.result { margin-top: 10px; font-size: 13px; color: #f1cdd8; line-height: 1.5; }
.result b { color: #fff; }
</style>
</head>
<body>
${defs}
<div class="wrap">
  <div class="col">
    <div class="title"><h1>${d.title}</h1><p>Recorded from the simulator with <code>node sim/capture.js</code>. Every frame is the real game state.</p></div>
    <header class="hud">
      <div class="hud-block"><div class="hud-label">Level ${d.level.number}</div><div class="moves" id="moves"></div><div class="hud-label">moves</div></div>
      <div class="hud-goal${d.level.objectives.length > 1 ? ' multi' : ''}">${d.level.objectives.map((o) => `<span class="goal-chip" data-goal="${o.kind}">${goalIcons[o.kind]}<span></span></span>`).join('')}</div>
      <div class="hud-block"><div class="hud-label">Score</div><div class="score" id="score"></div><div class="star-bar"><div class="star-fill" id="fill"></div></div></div>
    </header>
    <div class="board" id="board"></div>
    <div class="player">
      <div class="player-row">
        <button id="play">Pause</button>
        <button id="restart">Restart</button>
        <span style="flex:1"></span>
        <button data-speed="0.5">½×</button><button data-speed="1" class="on">1×</button><button data-speed="2">2×</button>
      </div>
      <div class="player-row"><input type="range" id="scrub" min="0" value="0" aria-label="Frame" /><span class="frame-n" id="fn"></span></div>
    </div>
  </div>
  <aside class="side-card turns">
    <h3>Turns</h3>
    <ol id="turns"></ol>
    <p class="result" id="result"></p>
  </aside>
</div>
<script>
const D = ${json};
const CELL = 54, L = D.level;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
document.documentElement.style.setProperty('--cell', CELL + 'px');

// layout (same as Game.jsx)
const lefts = []; let acc = 0;
L.colType.forEach((_, x) => { lefts[x] = acc; acc += CELL; });
const boardW = L.W * CELL;
const boardH = L.H * CELL;
const board = document.getElementById('board');
board.style.width = boardW + 'px'; board.style.height = boardH + 'px';
const place = (el, x, y) => { el.style.left = lefts[x] + 'px'; el.style.top = y * CELL + 'px'; el.style.width = CELL + 'px'; el.style.height = CELL + 'px'; };
const div = (cls, parent = board) => { const e = document.createElement('div'); e.className = cls; parent.appendChild(e); return e; };

// static: panels, cannons, tiles
const first = D.frames[0].cells, regions = {};
first.forEach((row, y) => row.forEach((c, x) => { if (!c) return; const t = L.colType[x]; const r = (regions[t] ??= { x0: x, x1: x, y0: y, y1: y });
  r.x0 = Math.min(r.x0, x); r.x1 = Math.max(r.x1, x); r.y0 = Math.min(r.y0, y); r.y1 = Math.max(r.y1, y); }));
Object.values(regions).forEach((r) => { const p = div('panel'); Object.assign(p.style, { left: lefts[r.x0] - 5 + 'px', top: r.y0 * CELL - 5 + 'px', width: lefts[r.x1] + CELL - lefts[r.x0] + 10 + 'px', height: (r.y1 - r.y0 + 1) * CELL + 10 + 'px' }); });
const cannons = {};
L.spawners.forEach(([x, y, k]) => { const c = (cannons[x] = div('cannon')); Object.assign(c.style, { left: lefts[x] + 'px', width: CELL + 'px', height: CELL * 0.8 + 'px', top: (y - 0.72) * CELL + 'px' }); c.innerHTML = D.pieces[k]; });
first.forEach((row, y) => row.forEach((c, x) => { if (c) place(div('tile' + ((x + y) % 2 ? ' odd' : '')), x, y); }));
const jellyLayer = div('jelly-layer');
const blockerLayer = div('blocker-layer');
const candyLayer = div('candy-layer'); candyLayer.style.width = boardW + 'px'; candyLayer.style.height = boardH + 'px';
const honeyLayer = div('honey-layer');
const markLayer = div('mark-layer'), fxLayer = div('fx-layer');

let blockers = new Map(), candies = new Map();
// Jelly and honey: one element per cell, redrawn when the layer count changes.
const overlays = { jelly: { layer: jellyLayer, map: new Map(), idx: 4, cls: 'jelly' }, honey: { layer: honeyLayer, map: new Map(), idx: 5, cls: 'piece honey' } };
function renderOverlays(f, animate) {
  for (const [name, o] of Object.entries(overlays)) {
    const seen = new Set();
    f.cells.forEach((row, y) => row.forEach((c, x) => {
      const n = Array.isArray(c) ? c[o.idx] || 0 : 0;
      if (!n) return;
      const key = x + ',' + y; seen.add(key);
      const cur = o.map.get(key);
      if (cur && cur.n === n) return;
      cur?.el.remove();
      const el = div(o.cls + (cur && animate ? ' blocker-wrap' : ''), o.layer); place(el, x, y); el.innerHTML = D.pieces[name + ':' + Math.min(n, name === 'jelly' ? 2 : 3)];
      o.map.set(key, { el, n });
    }));
    for (const [key, v] of o.map) if (!seen.has(key)) { v.el.remove(); o.map.delete(key); }
  }
}
function render(f, animate) {
  board.classList.toggle('no-anim', !animate);
  const seenB = new Set(), seenC = new Set();
  f.cells.forEach((row, y) => row.forEach((c, x) => {
    if (!Array.isArray(c)) return;
    const [id, k, drop] = c;
    if (!k) return;
    if (id == null) {
      const key = x + ',' + y; seenB.add(key);
      const cur = blockers.get(key);
      if (cur && cur.k === k) return;
      cur?.el.remove();
      const el = div('piece' + (cur && animate ? ' blocker-wrap' : ''), blockerLayer); place(el, x, y); el.innerHTML = D.pieces[k];
      blockers.set(key, { el, k });
    } else {
      seenC.add(id);
      let cur = candies.get(id);
      if (!cur) {
        const el = div('piece candy' + (drop && animate ? ' dropping' : ''), candyLayer);
        el.style.setProperty('--drop', drop || 0);
        cur = { el, k: null }; candies.set(id, cur);
      }
      if (cur.k !== k) { cur.el.innerHTML = D.pieces[k]; cur.k = k; }
      place(cur.el, x, y);
    }
  }));
  renderOverlays(f, animate);
  for (const [key, b] of blockers) if (!seenB.has(key)) { b.el.remove(); blockers.delete(key); }
  for (const [id, c] of candies) if (!seenC.has(id)) { c.el.remove(); candies.delete(id); }
  markLayer.innerHTML = '';
  (f.mark || []).forEach((m) => place(div('selected-ring bot', markLayer), m.x, m.y));
  document.getElementById('moves').textContent = f.moves;
  document.querySelectorAll('[data-goal]').forEach((el) => { const n = f.goals[el.dataset.goal]; el.classList.toggle('done', n === 0); el.lastChild.textContent = n === 0 ? '✓' : n; });
  document.getElementById('score').textContent = f.score.toLocaleString();
  const max = L.thresholds[L.thresholds.length - 1];
  document.getElementById('fill').style.width = Math.min(100, (f.score / max) * 100) + '%';
  if (animate) { (f.events || []).forEach(effect); if (f.toast) toast(f.toast); }
}

function effect(e) {
  if (e.type === 'create') return;
  let el;
  if (e.type === 'spawn') {
    const c = cannons[e.x];
    if (c) { c.classList.remove('firing'); void c.offsetWidth; c.classList.add('firing'); } // restart the recoil
    el = div('fx spawn-flash', fxLayer);
    Object.assign(el.style, { left: lefts[e.x] - CELL * 0.4 + 'px', top: e.y * CELL - CELL * 0.9 + 'px', width: CELL * 1.8 + 'px', height: CELL * 1.8 + 'px' });
    el.style.setProperty('--fx-color', D.swatch[e.color] || '#ff9ab9');
    div('spawn-rays', el); div('spawn-core', el);
  } else if (e.type === 'beam') {
    el = div('fx beam-' + e.dir, fxLayer);
    if (e.dir === 'h') Object.assign(el.style, { left: lefts[e.from] + 'px', top: e.y * CELL + 'px', width: lefts[e.to] + CELL - lefts[e.from] + 'px', height: CELL + 'px' });
    else Object.assign(el.style, { left: lefts[e.x] + 'px', top: e.from * CELL + 'px', width: CELL + 'px', height: (e.to - e.from + 1) * CELL + 'px' });
  } else if (e.type === 'fish') {
    el = div('fx fish-fx', fxLayer); place(el, e.x, e.y); el.classList.add('piece');
    el.style.setProperty('--dx', lefts[e.tx] - lefts[e.x] + 'px'); el.style.setProperty('--dy', (e.ty - e.y) * CELL + 'px');
    el.innerHTML = D.pieces['c:' + e.color + ':fish'] || '';
  } else if (e.type === 'blast') {
    const r = e.r || 0.6; el = div('fx blast', fxLayer);
    Object.assign(el.style, { left: lefts[e.x] + CELL / 2 - CELL * (r + 0.5) + 'px', top: e.y * CELL + CELL / 2 - CELL * (r + 0.5) + 'px', width: CELL * (2 * r + 1) + 'px', height: CELL * (2 * r + 1) + 'px' });
  } else if (e.type === 'pop') {
    el = div('fx pop-img', fxLayer); place(el, e.x, e.y); el.innerHTML = D.pieces['pop:' + e.color] || '';
  } else if (e.type === 'gumball') {
    el = div('fx piece gumball-fx', fxLayer); place(el, e.x, e.y); el.innerHTML = D.pieces.gumball;
  } else {
    const chip = { honey: '#ffc23a', jelly: '#a9c8ff', layer: '#ffd3e2' }[e.type];
    el = div('fx ' + (chip ? 'chip' : 'pop'), fxLayer); place(el, e.x, e.y);
    el.style.setProperty('--fx-color', e.color ? D.swatch[e.color] : '#ff9ab9');
    if (chip) el.style.setProperty('--chip-color', chip);
  }
  setTimeout(() => el.remove(), 550);
}
function toast(text) { const t = div('toast'); t.textContent = text; setTimeout(() => t.remove(), 1200); }

// turns list
const turnsEl = document.getElementById('turns');
D.turns.forEach((t) => {
  const li = document.createElement('li');
  li.innerHTML = '<button><span class="n">' + t.turn + '</span><span>' + t.label + '</span><span class="gain">' + (t.layers ? '−' + t.layers : '0') + '</span></button>';
  li.firstChild.onclick = () => seek(t.frame);
  turnsEl.appendChild(li);
});
const R = D.result;
document.getElementById('result').innerHTML = R.status === 'won'
  ? '<b>Won</b> in ' + R.turns + ' turns with ' + R.movesLeft + ' moves left. Final score <b>' + R.score.toLocaleString() + '</b> (includes 1,000 per move left). Right column: goal units cleared that turn.'
  : '<b>Lost</b> with ' + L.objectives.filter((o) => R.goals[o.kind] > 0).map((o) => R.goals[o.kind] + ' ' + L.goalLabels[o.kind]).join(', ') + ' left. Score ' + R.score.toLocaleString() + '.';

// playback
const scrub = document.getElementById('scrub'), fn = document.getElementById('fn'), playBtn = document.getElementById('play');
scrub.max = D.frames.length - 1;
let i = 0, playing = true, speed = 1, token = 0;
function show(n, animate) {
  i = n; render(D.frames[n], animate); scrub.value = n; fn.textContent = (n + 1) + ' / ' + D.frames.length;
  const turn = D.frames[n].turn;
  [...turnsEl.children].forEach((li, k) => li.firstChild.classList.toggle('on', k + 1 === turn));
}
async function loop(my) {
  while (my === token && playing && i < D.frames.length - 1) {
    await sleep((D.frames[i].delay || 0) / speed);
    if (my !== token || !playing) return;
    show(i + 1, true);
  }
  if (i >= D.frames.length - 1) { playing = false; playBtn.textContent = 'Play'; }
}
function play() { playing = true; playBtn.textContent = 'Pause'; loop(++token); }
function pause() { playing = false; token++; playBtn.textContent = 'Play'; }
function seek(n) { const was = playing; pause(); show(n, false); requestAnimationFrame(() => board.classList.remove('no-anim')); if (was) play(); }
playBtn.onclick = () => { if (playing) pause(); else { if (i >= D.frames.length - 1) show(0, false); play(); } };
document.getElementById('restart').onclick = () => { seek(0); if (!playing) play(); };
scrub.oninput = () => seek(Number(scrub.value));
document.querySelectorAll('[data-speed]').forEach((b) => b.onclick = () => { speed = Number(b.dataset.speed); document.querySelectorAll('[data-speed]').forEach((o) => o.classList.toggle('on', o === b)); });
show(0, false); play();
</script>
</body>
</html>
`;
}
