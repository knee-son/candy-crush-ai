import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { buildLevel } from '../game/level.js';
import { isFree, SPAWN_SPECIALS, swapCells } from '../game/engine.js';
import { makeRng } from '../game/rng.js';
import { legalActions, reset, step } from '../game/sim.js';
import { BOT_SEED_SALT, POLICIES } from '../ai/bots.js';
import { Blocker, BubblegumArt, Candy, CannonArt, GoalIcon, HoneyArt, JellyArt, PopArt } from './Pieces.jsx';
import { CANDY_SWATCH } from './palette.js';
import { GOAL_LABELS, levelFeatures } from '../levelInfo.js';

const HINTS = {
  swirl: 'match next to swirls to peel off their layers',
  jelly: 'clear candies on the jelly',
  bubblegum: 'hit the gum machines for bubblegum',
};
const CHIP_COLORS = { honey: '#ffc23a', jelly: '#a9c8ff', layer: '#ffd3e2' };

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const freshSeed = () => (Math.random() * 2 ** 32) >>> 0;
let effectId = 1;

export const SIDE_BREAKPOINT = 980;
const SIDE_W = 300; // side panel + gap, see .play-side
const TOPBAR_H = 56;

function useCellSize(level, reserveH = 0) {
  const calc = useCallback(() => {
    const side = window.innerWidth >= SIDE_BREAKPOINT ? SIDE_W : 0;
    const byW = (window.innerWidth - 32 - side) / level.W;
    const byH = (window.innerHeight - TOPBAR_H - reserveH - 210) / (level.H + 0.8);
    return Math.max(34, Math.floor(Math.min(64, byW, byH)));
  }, [level, reserveH]);
  const [size, setSize] = useState(calc);
  useEffect(() => {
    const onResize = () => setSize(calc());
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, [calc]);
  return size;
}

export default function Game({ levelJson, onRestart, bot = null }) {
  const level = useMemo(() => buildLevel(levelJson), [levelJson]);
  const features = useMemo(() => levelFeatures(level), [level]);
  // The simulator owns the rules and the seeded rng; this component only animates what it returns.
  // In replay mode a bot plays a fixed seed, so the game is the same one the evaluation saw.
  const [seed] = useState(() => bot?.seed ?? freshSeed());
  const sim0 = useMemo(() => reset(level, seed), [level, seed]);
  const initial = useMemo(
    () => ({
      cells: sim0.cells,
      score: 0,
      moves: level.moves,
      goals: sim0.goals,
      goalLeft: sim0.goalLeft,
      owed: sim0.owed,
      phase: 'idle',
    }),
    [sim0, level],
  );
  const rngRef = useRef(sim0.rng);
  const [g, setG] = useState(initial);
  const gRef = useRef(initial);
  const commit = useCallback((patch) => {
    gRef.current = { ...gRef.current, ...(typeof patch === 'function' ? patch(gRef.current) : patch) };
    setG(gRef.current);
  }, []);

  const [selected, setSelected] = useState(null);
  const [effects, setEffects] = useState([]);
  const [toast, setToast] = useState(null);
  const [cannonShots, setCannonShots] = useState({}); // column → shots fired; a new key restarts the recoil animation
  const cell = useCellSize(level, bot ? 46 : 0);

  // ----- layout -----
  const lefts = useMemo(() => {
    const out = [];
    let acc = 0;
    // Every grid column is one cell wide, including all-"X" gap columns, so the board looks like the grid in the file.
    level.colType.forEach((_, x) => {
      out[x] = acc;
      acc += cell;
    });
    return out;
  }, [level, cell]);
  const boardW = level.W * cell;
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
    const shots = fx.filter((e) => e.type === 'spawn');
    if (shots.length) {
      setCannonShots((cur) => {
        const next = { ...cur };
        shots.forEach((e) => (next[e.x] = (next[e.x] ?? 0) + 1));
        return next;
      });
    }
    setEffects((cur) => [...cur, ...fx]);
    const ids = new Set(fx.map((f) => f.id));
    setTimeout(() => setEffects((cur) => cur.filter((f) => !ids.has(f.id))), 550);
  }, []);

  const showToast = useCallback((text) => {
    setToast(text);
    setTimeout(() => setToast(null), 1200);
  }, []);

  // ----- game flow -----
  /** The state the simulator sees: the current board and counters plus the shared rng. */
  const simState = useCallback(() => ({ ...gRef.current, level, rng: rngRef.current, status: 'playing' }), [level]);

  /** Plays the simulator's frames one by one (snapshot patch, effects, toast, pause), then sets the phase. */
  const replay = useCallback(
    async (result) => {
      for (const f of result.frames) {
        const { delay, events, toast, status: _status, ...patch } = f;
        if (Object.keys(patch).length) commit(patch);
        if (events) addEffects(events);
        if (toast) showToast(toast);
        if (delay) await sleep(delay);
      }
      const status = result.state.status;
      commit({ phase: status === 'playing' ? 'idle' : status });
    },
    [commit, addEffects, showToast],
  );

  const trySwap = useCallback(
    async (a, b) => {
      const st = gRef.current;
      if (st.phase !== 'idle') return;
      const cells = st.cells;
      if (!isFree(cells[a.y][a.x]) || !isFree(cells[b.y][b.x])) return;
      setSelected(null);
      commit({ phase: 'busy' });
      const result = step(simState(), { type: 'swap', a, b });
      if (!result.valid) {
        // A swap that makes no match: show it, then swap back. No move is spent.
        commit({ cells: swapCells(cells, a, b) });
        await sleep(190);
        commit({ cells });
        await sleep(200);
        commit({ phase: 'idle' });
        return;
      }
      await replay(result);
    },
    [commit, simState, replay],
  );

  // Tapping a special candy sets it off on its own (no match needed); it costs a move.
  const fireSpecial = async (x, y) => {
    setSelected(null);
    commit({ phase: 'busy' });
    await replay(step(simState(), { type: 'tap', x, y }));
  };

  const onTap = (x, y) => {
    const st = gRef.current;
    if (st.phase !== 'idle' || bot) return;
    const c = st.cells[y][x];
    if (!isFree(c)) return setSelected(null);
    if (selected && Math.abs(selected.x - x) + Math.abs(selected.y - y) === 1) {
      trySwap(selected, { x, y });
    } else if (c.candy.special) {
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
    if (bot) return;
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
      const b = Math.abs(dx) > Math.abs(dy) ? { x: d.x + Math.sign(dx), y: d.y } : { x: d.x, y: d.y + Math.sign(dy) };
      const cells = gRef.current.cells;
      if (isFree(cells[b.y]?.[b.x]) && isFree(cells[d.y][d.x])) trySwap({ x: d.x, y: d.y }, b);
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

  // ----- bot replay -----
  // The bot sees the same state the simulator would and makes its choices with the same rng as
  // playGame (seed ^ salt), so this replays the evaluated game turn for turn.
  const botRng = useRef(bot ? makeRng(seed ^ BOT_SEED_SALT) : null);
  const [paused, setPaused] = useState(false);
  const [turn, setTurn] = useState(0);
  const [botMark, setBotMark] = useState([]);
  useEffect(() => {
    if (!bot || paused || g.phase !== 'idle') return;
    const id = setTimeout(async () => {
      const st = simState();
      const acts = legalActions(st);
      if (!acts.length) return;
      const action = POLICIES[bot.policy].act(st, acts, botRng.current);
      commit({ phase: 'busy' });
      setTurn((n) => n + 1);
      setBotMark(action.type === 'swap' ? [action.a, action.b] : [{ x: action.x, y: action.y }]);
      await sleep(420);
      setBotMark([]);
      await replay(step(simState(), action));
    }, turn === 0 ? 1200 : 700);
    return () => clearTimeout(id);
  }, [bot, paused, g.phase, turn, simState, commit, replay]);

  // ----- render -----
  const t = level.thresholds;
  const maxScore = t[t.length - 1];
  const stars = t.filter((v) => g.score >= v).length;

  return (
    <div className="play-layout" style={{ '--cell': `${cell}px` }}>
    <div className="game">
      {bot && (
        <div className="replay-bar" role="status">
          <span className="rec-dot" aria-hidden="true" />
          <span className="replay-text">
            <b>{POLICIES[bot.policy].label}</b> bot · seed {seed} · turn {turn}
          </span>
          <button onClick={() => setPaused((p) => !p)} disabled={g.phase === 'won' || g.phase === 'lost'}>
            {paused ? 'Resume' : 'Pause'}
          </button>
          <a href="#/play">Exit</a>
        </div>
      )}
      <header className="hud">
        <div className="hud-block">
          <div className="hud-label">Level {level.number}</div>
          <div className="moves">{g.moves}</div>
          <div className="hud-label">moves</div>
        </div>
        <div className={`hud-goal ${level.objectives.length > 1 ? 'multi' : ''}`}>
          {level.objectives.map(({ kind }) => (
            <span key={kind} className={`goal-chip ${g.goals[kind] === 0 ? 'done' : ''}`} title={`${GOAL_LABELS[kind]} left`}>
              <GoalIcon kind={kind} size={level.objectives.length > 1 ? 26 : 34} />
              <span>{g.goals[kind] === 0 ? '✓' : g.goals[kind]}</span>
            </span>
          ))}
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

          {[...level.spawners].map(([x, s]) => (
            <div
              key={`cannon-${x}-${cannonShots[x] ?? 0}`}
              className={`cannon ${cannonShots[x] ? 'firing' : ''}`}
              style={{ left: lefts[x], width: cell, height: cell * 0.8, top: (s.y - 0.72) * cell }}>
              <CannonArt drops={SPAWN_SPECIALS.filter((k) => s[k])} />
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
              c.jelly > 0 ? (
                <div key={`j-${x}-${y}-${c.jelly}`} className="jelly" style={pos(x, y)} title={`Jelly, ${c.jelly} layer${c.jelly > 1 ? 's' : ''}`}>
                  <JellyArt layers={c.jelly} />
                </div>
              ) : null,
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

          {g.cells.map((row, y) =>
            row.map((c, x) =>
              c.honey > 0 ? (
                <div key={`hn-${x}-${y}-${c.honey}`} className="piece honey blocker-wrap" style={pos(x, y)} title={`Honey, ${c.honey} layer${c.honey > 1 ? 's' : ''}`}>
                  <HoneyArt layers={c.honey} />
                </div>
              ) : null,
            ),
          )}

          {selected && <div className="selected-ring" style={pos(selected.x, selected.y)} />}
          {botMark.map((m, i) => <div key={i} className="selected-ring bot" style={pos(m.x, m.y)} />)}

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
            if (f.type === 'spawn') {
              // Peppermint flash at the cannon's mouth (the top edge of its column's first cell).
              return (
                <div
                  key={f.id}
                  className="fx spawn-flash"
                  style={{ left: lefts[f.x] - cell * 0.4, top: f.y * cell - cell * 0.9, width: cell * 1.8, height: cell * 1.8, '--fx-color': CANDY_SWATCH[f.color] ?? '#ff9ab9' }}
                >
                  <div className="spawn-rays" />
                  <div className="spawn-core" />
                </div>
              );
            }
            if (f.type === 'pop') {
              return (
                <div key={f.id} className="fx pop-img" style={pos(f.x, f.y)}>
                  <PopArt color={f.color} />
                </div>
              );
            }
            if (f.type === 'gumball') {
              return (
                <div key={f.id} className="fx piece gumball-fx" style={pos(f.x, f.y)}>
                  <BubblegumArt />
                </div>
              );
            }
            const chip = CHIP_COLORS[f.type];
            return (
              <div
                key={f.id}
                className={`fx ${chip ? 'chip' : 'pop'}`}
                style={{ ...pos(f.x, f.y), '--fx-color': f.color ? CANDY_SWATCH[f.color] : '#ff9ab9', '--chip-color': chip }}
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

        <p className="hint">Match 3: {level.objectives.map((o) => HINTS[o.kind]).join(', ')}.</p>
      </main>
    </div>

      <aside className="play-side" aria-label="Level details">
        <section className="side-card">
          <h3>{level.objectives.length > 1 ? 'Objectives' : 'Objective'}</h3>
          {level.objectives.map(({ kind, count }) => (
            <div key={kind} className="side-goal">
              <p className="side-big">
                <GoalIcon kind={kind} size={22} /> {count - g.goals[kind]}
                <span className="side-of"> / {count} {GOAL_LABELS[kind]}</span>
              </p>
              <div className="side-bar"><div style={{ width: `${((count - g.goals[kind]) / count) * 100}%` }} /></div>
            </div>
          ))}
          <p className="side-row"><span>Moves used</span><b>{level.moves - g.moves} / {level.moves}</b></p>
          <p className="side-row"><span>Stars</span><b>{'★'.repeat(stars)}{'☆'.repeat(t.length - stars)}</b></p>
        </section>

        <section className="side-card">
          <h3>This game</h3>
          <p className="side-row">
            <span>Seed</span>
            <button className="seed" title="Copy seed" onClick={() => navigator.clipboard?.writeText(String(seed))}>{seed}</button>
          </p>
          <p className="side-note">The same seed replays this exact board and refills in the simulator: <code>reset(level, {seed})</code>.</p>
          <button className="side-btn" onClick={onRestart} disabled={g.phase === 'busy'}>{bot ? 'Watch again' : 'New game'}</button>
        </section>

        <section className="side-card">
          <h3>Specials</h3>
          <ul className="side-list">
            <li><span>4 in a row</span><b>Striped</b></li>
            <li><span>L or T shape</span><b>Wrapped</b></li>
            <li><span>5 in a row</span><b>Colour orb</b></li>
            <li><span>2×2 square</span><b>Fish</b></li>
          </ul>
          <p className="side-note">Tap a special to fire it (costs a move). Swap two specials for a combo.</p>
        </section>

        {features.length > 0 && (
          <section className="side-card">
            <h3>On this board</h3>
            <ul className="side-rules">
              {features.map((f) => (
                <li key={f.id}><b>{f.label}</b> {f.rule}</li>
              ))}
            </ul>
          </section>
        )}
      </aside>

      {(g.phase === 'won' || g.phase === 'lost') && (
        <div className="overlay">
          <div className="modal">
            <h2>{g.phase === 'won' ? (bot ? `${POLICIES[bot.policy].label} bot won` : 'Level complete!') : 'Out of moves'}</h2>
            {g.phase === 'won' ? (
              <div className="modal-stars">
                {[0, 1, 2].map((i) => (
                  <span key={i} className={i < Math.max(1, stars) ? 'on' : ''}>★</span>
                ))}
              </div>
            ) : (
              <p>
                Still to go:{' '}
                {level.objectives
                  .filter((o) => g.goals[o.kind] > 0)
                  .map((o) => `${g.goals[o.kind]} ${GOAL_LABELS[o.kind]}`)
                  .join(', ')}
                .
              </p>
            )}
            <p>Score: {g.score.toLocaleString()}</p>
            <button className="primary" onClick={onRestart}>{bot ? 'Watch again' : 'Play again'}</button>
            {bot && <a className="modal-link" href="#/play">Play it yourself</a>}
          </div>
        </div>
      )}
    </div>
  );
}
