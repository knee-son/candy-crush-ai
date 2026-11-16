import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { buildLevel } from '../game/level.js';
import {
  applyGravity, cloneCells, comboHits, findGroups, hasMove, isComboSwap, key, randomizeBoard, resolveStep, shuffle, swapCells,
} from '../game/engine.js';
import { Blocker, Candy, SvgDefs, SwirlIcon } from './Pieces.jsx';
import { CANDY_SWATCH } from './palette.js';

const GAP = 10;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let effectId = 1;

const BOOSTERS = [
  { id: 'switch_hand', label: 'Switch', icon: '✋', hint: 'Pick two neighbouring candies to swap them for free.' },
  { id: 'ufo', label: 'UFO', icon: '🛸', hint: 'Turns 3 random candies into wrapped candies.' },
  { id: 'lollipop_hammer', label: 'Hammer', icon: '🔨', hint: 'Tap any tile to smash it (one layer).' },
  { id: 'party_popper', label: 'Popper', icon: '🎉', hint: 'Hits every tile on the board once.' },
  { id: 'color_brush', label: 'Brush', icon: '🖌️', hint: 'Tap a candy, then pick its new colour.' },
];

function useCellSize(level) {
  const calc = useCallback(() => {
    const cols = level.voidCol.filter((v) => !v).length;
    const byW = (window.innerWidth - 32 - GAP * 2) / cols;
    const byH = (window.innerHeight - 290) / (level.H + 0.8);
    return Math.max(34, Math.floor(Math.min(64, byW, byH)));
  }, [level]);
  const [size, setSize] = useState(calc);
  useEffect(() => {
    const onResize = () => setSize(calc());
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, [calc]);
  return size;
}

export default function Game({ levelJson, onRestart }) {
  const level = useMemo(() => buildLevel(levelJson), [levelJson]);
  const initial = useMemo(
    () => ({
      cells: randomizeBoard(level.cells, level.colors),
      score: 0,
      moves: level.moves,
      goalLeft: level.goal,
      phase: 'idle',
      boosters: { ...level.boosters },
    }),
    [level],
  );
  const [g, setG] = useState(initial);
  const gRef = useRef(initial);
  const commit = useCallback((patch) => {
    gRef.current = { ...gRef.current, ...(typeof patch === 'function' ? patch(gRef.current) : patch) };
    setG(gRef.current);
  }, []);

  const [selected, setSelected] = useState(null);
  const [mode, setMode] = useState(null);
  const [brushTarget, setBrushTarget] = useState(null);
  const [effects, setEffects] = useState([]);
  const [toast, setToast] = useState(null);
  const cell = useCellSize(level);

  // ----- layout -----
  const lefts = useMemo(() => {
    const out = [];
    let acc = 0;
    level.colType.forEach((t, x) => {
      if (x > 0 && t !== level.colType[x - 1]) acc += GAP;
      out[x] = acc;
      // All-void spacer columns ("X" gaps) take no width; the GAP above separates the strips.
      if (!level.voidCol[x]) acc += cell;
    });
    return out;
  }, [level, cell]);
  const boardW = Math.max(...lefts.map((l, x) => (level.voidCol[x] ? l : l + cell)));
  const boardH = level.H * cell;
  const pos = (x, y) => ({ left: lefts[x], top: y * cell, width: cell, height: cell });

  const panels = useMemo(() => {
    const regions = {};
    level.cells.forEach((row, y) =>
      row.forEach((c, x) => {
        if (c.void) return;
        const t = level.colType[x];
        const r = (regions[t] ??= { x0: x, x1: x, y0: y, y1: y });
        r.x0 = Math.min(r.x0, x); r.x1 = Math.max(r.x1, x);
        r.y0 = Math.min(r.y0, y); r.y1 = Math.max(r.y1, y);
      }),
    );
    return Object.entries(regions);
  }, [level]);

  // ----- effects -----
  const addEffects = useCallback((events) => {
    const fx = events
      .filter((e) => e.type !== 'create')
      .map((e) => ({ ...e, id: effectId++ }));
    if (!fx.length) return;
    setEffects((cur) => [...cur, ...fx]);
    const ids = new Set(fx.map((f) => f.id));
    setTimeout(() => setEffects((cur) => cur.filter((f) => !ids.has(f.id))), 550);
  }, []);

  const showToast = useCallback((text) => {
    setToast(text);
    setTimeout(() => setToast(null), 1200);
  }, []);

  // ----- game flow -----
  const runCascade = useCallback(
    async (cells, opts) => {
      let cur = cells;
      let first = true;
      let combo = 0;
      for (let guard = 0; guard < 60; guard++) {
        const step = resolveStep(cur, first ? opts : {});
        first = false;
        if (!step.did) break;
        combo++;
        commit((st) => ({
          cells: step.cells,
          score: st.score + step.score * Math.min(combo, 4),
          goalLeft: Math.max(0, st.goalLeft - step.swirlLayers),
        }));
        addEffects(step.events);
        await sleep(230);
        const grav = applyGravity(step.cells, level);
        commit({ cells: grav.cells });
        cur = grav.cells;
        await sleep(290);
      }
      if (combo >= 3) showToast(combo >= 5 ? 'Sweet!' : 'Nice!');
      if (gRef.current.goalLeft > 0 && !hasMove(cur)) {
        const shuffled = shuffle(cur);
        if (shuffled !== cur) {
          showToast('Shuffle!');
          commit({ cells: shuffled });
          await sleep(400);
        }
      }
    },
    [commit, addEffects, level, showToast],
  );

  const finishTurn = useCallback(() => {
    const st = gRef.current;
    if (st.goalLeft <= 0) commit({ phase: 'won', score: st.score + st.moves * 1000 });
    else if (st.moves <= 0) commit({ phase: 'lost' });
    else commit({ phase: 'idle' });
  }, [commit]);

  const spendBooster = useCallback(
    (id) => commit((st) => ({ boosters: { ...st.boosters, [id]: st.boosters[id] - 1 } })),
    [commit],
  );

  const trySwap = useCallback(
    async (a, b, { free = false } = {}) => {
      const st = gRef.current;
      if (st.phase !== 'idle') return;
      const cells = st.cells;
      if (!cells[a.y][a.x].candy || !cells[b.y][b.x].candy) return;
      setSelected(null);
      commit({ phase: 'busy' });
      const swapped = swapCells(cells, a, b);
      commit({ cells: swapped });
      await sleep(190);

      if (isComboSwap(cells, a, b)) {
        const combo = comboHits(swapped, a, b);
        if (!free) commit((s) => ({ moves: s.moves - 1 }));
        commit({ cells: combo.cells });
        addEffects(combo.events);
        await runCascade(combo.cells, { extraHits: combo.hits });
      } else if (free || findGroups(swapped).length) {
        if (!free) commit((s) => ({ moves: s.moves - 1 }));
        await runCascade(swapped, { preferKeys: [key(b.x, b.y), key(a.x, a.y)] });
      } else {
        commit({ cells });
        await sleep(200);
        commit({ phase: 'idle' });
        return;
      }
      if (free) {
        spendBooster('switch_hand');
        setMode(null);
      }
      finishTurn();
    },
    [commit, addEffects, runCascade, finishTurn, spendBooster],
  );

  const runBoosterHits = async (id, cellsBefore, hits) => {
    spendBooster(id);
    setMode(null);
    commit({ phase: 'busy' });
    await runCascade(cellsBefore, { extraHits: hits });
    finishTurn();
  };

  const onBoosterClick = async (id) => {
    const st = gRef.current;
    if (st.phase !== 'idle' || !st.boosters[id]) return;
    setSelected(null);
    setBrushTarget(null);
    if (mode === id) return setMode(null);

    if (id === 'ufo') {
      const plain = [];
      st.cells.forEach((row, y) => row.forEach((c, x) => c.candy && !c.candy.special && plain.push([x, y])));
      const picks = plain.sort(() => Math.random() - 0.5).slice(0, 3);
      const cells = cloneCells(st.cells);
      picks.forEach(([x, y]) => { cells[y][x].candy.special = 'wrap'; });
      commit({ cells, phase: 'busy' });
      await sleep(450);
      return runBoosterHits(id, cells, picks);
    }
    if (id === 'party_popper') {
      const hits = [];
      st.cells.forEach((row, y) => row.forEach((c, x) => !c.void && hits.push([x, y])));
      return runBoosterHits(id, st.cells, hits);
    }
    setMode(id);
  };

  const onBrushColor = async (color) => {
    const { x, y } = brushTarget;
    setBrushTarget(null);
    const cells = cloneCells(gRef.current.cells);
    cells[y][x].candy.color = color;
    commit({ cells });
    await sleep(150);
    return runBoosterHits('color_brush', cells, []);
  };

  // Tapping a special candy sets it off on its own (no match needed); it costs a move.
  const fireSpecial = async (x, y) => {
    setSelected(null);
    commit((s) => ({ phase: 'busy', moves: s.moves - 1 }));
    await runCascade(gRef.current.cells, { extraHits: [[x, y]] });
    finishTurn();
  };

  const onTap = (x, y) => {
    const st = gRef.current;
    if (st.phase !== 'idle') return;
    const c = st.cells[y][x];
    if (mode === 'lollipop_hammer') {
      if (c.candy || c.blocker) runBoosterHits(mode, st.cells, [[x, y]]);
      return;
    }
    if (mode === 'color_brush') {
      if (c.candy && c.candy.special !== 'bomb') setBrushTarget({ x, y });
      return;
    }
    if (!c.candy) return setSelected(null);
    if (selected && Math.abs(selected.x - x) + Math.abs(selected.y - y) === 1) {
      trySwap(selected, { x, y }, { free: mode === 'switch_hand' });
    } else if (!mode && c.candy.special) {
      fireSpecial(x, y);
    } else if (selected && selected.x === x && selected.y === y) {
      setSelected(null);
    } else {
      setSelected({ x, y });
    }
  };

  // drag-to-swap
  const drag = useRef(null);
  const onPointerDown = (x, y, e) => {
    drag.current = { x, y, px: e.clientX, py: e.clientY };
  };
  useEffect(() => {
    const move = (e) => {
      const d = drag.current;
      if (!d) return;
      const dx = e.clientX - d.px;
      const dy = e.clientY - d.py;
      if (Math.max(Math.abs(dx), Math.abs(dy)) < cell * 0.35) return;
      drag.current = null;
      if (mode && mode !== 'switch_hand') return;
      const b = Math.abs(dx) > Math.abs(dy) ? { x: d.x + Math.sign(dx), y: d.y } : { x: d.x, y: d.y + Math.sign(dy) };
      const cells = gRef.current.cells;
      if (cells[b.y]?.[b.x]?.candy && cells[d.y][d.x].candy) trySwap({ x: d.x, y: d.y }, b, { free: mode === 'switch_hand' });
    };
    const up = () => {
      const d = drag.current;
      drag.current = null;
      if (d) onTap(d.x, d.y);
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
    return () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
    };
  });

  // ----- render -----
  const t = level.thresholds;
  const maxScore = t[t.length - 1];
  const stars = t.filter((v) => g.score >= v).length;
  const activeHint = BOOSTERS.find((b) => b.id === mode)?.hint;

  return (
    <div className="game" style={{ '--cell': `${cell}px` }}>
      <SvgDefs />
      <header className="hud">
        <div className="hud-block">
          <div className="hud-label">Level {level.number}</div>
          <div className="moves">{g.moves}</div>
          <div className="hud-label">moves</div>
        </div>
        <div className="hud-goal" title="Swirl layers left to clear">
          <SwirlIcon size={34} />
          <span>{g.goalLeft}</span>
        </div>
        <div className="hud-block score-block">
          <div className="hud-label">Score</div>
          <div className="score">{g.score.toLocaleString()}</div>
          <div className="star-bar">
            <div className="star-fill" style={{ width: `${Math.min(100, (g.score / maxScore) * 100)}%` }} />
            {t.map((v, i) => (
              <span key={v} className={`star-mark ${g.score >= v ? 'on' : ''}`} style={{ left: `${(v / maxScore) * 100}%` }}>
                ★<i className="sr-only">{i + 1}</i>
              </span>
            ))}
          </div>
        </div>
      </header>

      <main className="stage">
        <div className="board" style={{ width: boardW, height: boardH }}>
          {panels.map(([type, r]) => (
            <div
              key={type}
              className="panel"
              style={{
                left: lefts[r.x0] - 5,
                top: r.y0 * cell - 5,
                width: lefts[r.x1] + cell - lefts[r.x0] + 10,
                height: (r.y1 - r.y0 + 1) * cell + 10,
              }}
            />
          ))}

          {[...level.spawners.keys()].map((x) => (
            <div key={`cannon-${x}`} className="cannon" style={{ left: lefts[x], width: cell, height: cell * 0.5, top: -cell * 0.5 }}>
              <span className="cannon-dot" />
            </div>
          ))}

          {g.cells.map((row, y) =>
            row.map((c, x) =>
              c.void ? null : (
                <div
                  key={`t-${x}-${y}`}
                  className={`tile ${(x + y) % 2 ? 'odd' : ''}`}
                  style={pos(x, y)}
                />
              ),
            ),
          )}

          {g.cells.map((row, y) =>
            row.map((c, x) =>
              c.blocker ? (
                <div key={`b-${x}-${y}-${c.blocker.layers}`} className="piece blocker-wrap" style={pos(x, y)}>
                  <Blocker blocker={c.blocker} />
                </div>
              ) : null,
            ),
          )}

          <div className="candy-layer" style={{ width: boardW, height: boardH }}>
            {g.cells.flatMap((row, y) =>
              row.map((c, x) =>
                c.candy ? (
                  <div
                    key={c.candy.id}
                    className={`piece candy ${c.candy.drop ? 'dropping' : ''}`}
                    style={{ ...pos(x, y), '--drop': c.candy.drop || 0 }}
                  >
                    <Candy candy={c.candy} />
                  </div>
                ) : null,
              ),
            )}
          </div>

          {selected && <div className="selected-ring" style={pos(selected.x, selected.y)} />}
          {brushTarget && <div className="selected-ring brush" style={pos(brushTarget.x, brushTarget.y)} />}

          {effects.map((f) => {
            if (f.type === 'beam') {
              return f.dir === 'h' ? (
                <div key={f.id} className="fx beam-h" style={{ left: lefts[f.from], top: f.y * cell, width: lefts[f.to] + cell - lefts[f.from], height: cell }} />
              ) : (
                <div key={f.id} className="fx beam-v" style={{ left: lefts[f.x], top: f.from * cell, width: cell, height: (f.to - f.from + 1) * cell }} />
              );
            }
            if (f.type === 'fish') {
              return (
                <div
                  key={f.id}
                  className="fx fish-fx"
                  style={{ ...pos(f.x, f.y), '--dx': `${lefts[f.tx] - lefts[f.x]}px`, '--dy': `${(f.ty - f.y) * cell}px` }}
                >
                  <Candy candy={{ color: f.color, special: 'fish' }} />
                </div>
              );
            }
            if (f.type === 'blast') {
              const r = f.r || 0.6;
              return (
                <div
                  key={f.id}
                  className="fx blast"
                  style={{ left: lefts[f.x] + cell / 2 - cell * (r + 0.5), top: f.y * cell + cell / 2 - cell * (r + 0.5), width: cell * (2 * r + 1), height: cell * (2 * r + 1) }}
                />
              );
            }
            return (
              <div
                key={f.id}
                className={`fx ${f.type === 'layer' ? 'chip' : 'pop'}`}
                style={{ ...pos(f.x, f.y), '--fx-color': f.color ? CANDY_SWATCH[f.color] : '#ff9ab9' }}
              />
            );
          })}

          {g.cells.map((row, y) =>
            row.map((c, x) =>
              c.void ? null : (
                <div
                  key={`h-${x}-${y}`}
                  className="hit"
                  style={pos(x, y)}
                  onPointerDown={(e) => onPointerDown(x, y, e)}
                />
              ),
            ),
          )}

          {toast && <div className="toast">{toast}</div>}
        </div>

        {brushTarget && (
          <div className="brush-palette">
            {level.colors.map((col) => (
              <button key={col} style={{ background: CANDY_SWATCH[col] }} onClick={() => onBrushColor(col)} aria-label={col} />
            ))}
            <button className="cancel" onClick={() => setBrushTarget(null)}>✕</button>
          </div>
        )}
        <p className="hint">{activeHint ?? 'Match 3 next to the pink swirls to peel off their layers.'}</p>
      </main>

      <footer className="booster-bar">
        {BOOSTERS.map((b) => (
          <button
            key={b.id}
            className={`booster ${mode === b.id ? 'active' : ''}`}
            disabled={!g.boosters[b.id] || g.phase !== 'idle'}
            onClick={() => onBoosterClick(b.id)}
            title={b.hint}
          >
            <span className="booster-icon">{b.icon}</span>
            <span className="booster-label">{b.label}</span>
            <span className="booster-count">{g.boosters[b.id] ?? 0}</span>
          </button>
        ))}
      </footer>

      {(g.phase === 'won' || g.phase === 'lost') && (
        <div className="overlay">
          <div className="modal">
            <h2>{g.phase === 'won' ? 'Level complete!' : 'Out of moves'}</h2>
            {g.phase === 'won' ? (
              <div className="modal-stars">
                {[0, 1, 2].map((i) => (
                  <span key={i} className={i < Math.max(1, stars) ? 'on' : ''}>★</span>
                ))}
              </div>
            ) : (
              <p>{g.goalLeft} swirl layers left.</p>
            )}
            <p>Score: {g.score.toLocaleString()}</p>
            <button className="primary" onClick={onRestart}>Play again</button>
          </div>
        </div>
      )}
    </div>
  );
}
