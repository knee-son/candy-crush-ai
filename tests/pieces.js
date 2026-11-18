// Rules test for jelly, honey, gum machines, special cannons and fixed starting boards, on tiny
// hand-made levels. Usage: node tests/pieces.js
import assert from 'node:assert/strict';
import { buildLevel } from '../src/game/level.js';
import { applyGravity, resolveStep } from '../src/game/engine.js';
import { legalActions, reset, step } from '../src/game/sim.js';
import { makeRng } from '../src/game/rng.js';

const level = (grid, extra = {}) =>
  buildLevel({
    schema_version: 2,
    id: 1,
    moves: 10,
    colors: ['blue', 'green', 'yellow', 'red'],
    objectives: [{ type: 'clear_jelly', count: 1 }],
    board: { grid },
    spawners: { normal: grid[0].map((_, x) => `${'ABCDEFGHJ'[x]}1`) },
    ...extra,
  });
const at = (state, x, y) => state.cells[y][x];
let n = 0;
const test = (name, fn) => {
  fn();
  n++;
  console.log(`ok ${n} - ${name}`);
};

test('fixed candies keep their colour and special; the board is used as is', () => {
  const lv = level([
    ['b+J1', 'g', 'b', 'g'],
    ['g', 'y-h', 'g', 'b'],
    ['r', 'b', 'r', 'y'],
  ]);
  const s = reset(lv, 3);
  assert.equal(at(s, 0, 0).candy.color, 'blue');
  assert.equal(at(s, 1, 1).candy.special, 'h');
  assert.equal(at(s, 1, 1).candy.color, 'yellow');
  assert.equal(at(s, 0, 0).jelly, 1);
});

test('a match clears jelly under it and counts toward the goal', () => {
  const lv = level(
    [
      ['b+J2', 'b+J1', 'g', 'b'],
      ['g', 'y', 'b', 'r'],
      ['r', 'g', 'y', 'g'],
    ],
    { objectives: [{ type: 'clear_jelly', count: 3 }] },
  );
  const s = reset(lv, 1);
  const r = step(s, { type: 'swap', a: { x: 2, y: 0 }, b: { x: 2, y: 1 } }); // b b b on row 0
  assert.ok(r.valid);
  assert.equal(at(r.state, 0, 0).jelly, 1);
  assert.equal(at(r.state, 1, 0).jelly, 0);
  assert.equal(r.state.goals.jelly, 1);
  assert.equal(r.reward, 2);
});

test('jelly under a blocker goes when the blocker does', () => {
  const lv = level([
    ['b', 'b', 'g', 'r'],
    ['S1+J1', 'y', 'b', 'y'],
    ['g', 'r', 'y', 'g'],
  ]);
  const s = reset(lv, 1);
  const r = step(s, { type: 'swap', a: { x: 2, y: 0 }, b: { x: 2, y: 1 } });
  assert.equal(at(r.state, 0, 1).blocker, null);
  assert.equal(r.state.goals.jelly, 0);
  assert.equal(r.state.status, 'won');
});

test('honey holds its candy: no swap, no match, no fall; a destroyed neighbour peels a layer', () => {
  const lv = level([
    ['g', 'r', 'y', 'g'],
    ['b+H2', 'b', 'g', 'b+J1'],
    ['r', 'y', 'b', 'y'],
  ]);
  const s = reset(lv, 1);
  const acts = legalActions(s);
  assert.ok(!acts.some((a) => a.type === 'swap' && (a.a.x === 0 && a.a.y === 1 || a.b.x === 0 && a.b.y === 1)), 'no swap touches the honey cell');
  // Make row 1 b b b by swapping (2,1) g with (2,2) b: the honey candy must not join the match.
  const r = step(s, { type: 'swap', a: { x: 2, y: 1 }, b: { x: 2, y: 2 } });
  assert.ok(r.valid, 'b b b at x 1..3 still matches without the honey candy');
  const h = at(r.state, 0, 1);
  assert.equal(h.honey, 1, 'one layer peeled by the destroyed neighbour');
  assert.equal(h.candy.color, 'blue', 'the candy inside survives');
});

test('a gum machine releases one bubblegum per hit and leaves when the goal is met', () => {
  const lv = level(
    [
      ['b', 'b', 'g', 'M'],
      ['y', 'r', 'b', 'M'],
      ['g', 'y', 'r', 'y'],
    ],
    { objectives: [{ type: 'collect', item: 'bubblegum', count: 2 }] },
  );
  const r1 = resolveStep(reset(lv, 1).cells, { extraHits: [[3, 0]] });
  assert.equal(r1.cleared.bubblegum, 1);
  assert.equal(r1.cells[0][3].blocker.kind, 'gum_machine', 'a hit does not wear it down');
  const s = reset(lv, 1);
  const r = step(s, { type: 'swap', a: { x: 2, y: 0 }, b: { x: 2, y: 1 } }); // b b b next to the top machine
  assert.ok(r.state.goals.bubblegum <= 1, 'the match next to the machine collected one');
  // With one bubblegum to go, the same move finishes the goal and every machine leaves.
  const last = step({ ...s, goals: { bubblegum: 1 }, goalLeft: 1 }, { type: 'swap', a: { x: 2, y: 0 }, b: { x: 2, y: 1 } });
  assert.equal(last.state.goals.bubblegum, 0);
  assert.equal(last.state.status, 'won');
  assert.ok(!last.state.cells.flat().some((c) => c.blocker?.kind === 'gum_machine'), 'machines leave at 0');
});

test('fish and wrapped cannons drop their specials on schedule', () => {
  const grid = [
    ['C', 'C', 'C'],
    ['C', 'C', 'C'],
  ];
  const lv = level(grid, {
    objectives: [{ type: 'clear_jelly', count: 1 }],
    board: { grid: [['C+J1', 'C', 'C'], ['C', 'C', 'C']] },
    spawners: { normal: ['A1'], fish: ['A1', 'B1'], wrapped: ['C1'], fish_rate: { count: 1, every: 1 } },
  });
  const empty = lv.cells.map((row) => row.map((c) => ({ ...c, candy: null })));
  const g = applyGravity(empty, lv, makeRng(1), { striped: 0, fish: 1, wrap: 0 });
  const col = (x) => g.cells.map((row) => row[x].candy.special);
  assert.ok(col(1).every((s) => s === 'fish'), 'a fish-only cannon always drops fish');
  assert.ok(col(2).every((s) => s === 'wrap'), 'a wrapped-only cannon always drops wrapped');
  assert.equal(col(0).filter((s) => s === 'fish').length, 1, 'the mixed cannon drops the one owed fish');
  assert.equal(g.owed.fish, 0);
});

console.log(`all ${n} passed`);
