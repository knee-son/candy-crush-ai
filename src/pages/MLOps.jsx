import { useEffect, useMemo, useRef, useState } from 'react';
import { buildLevel } from '../game/level.js';
import { legalActions, reset } from '../game/sim.js';
import { POLICIES } from '../ai/bots.js';
import { GOAL_LABELS } from '../levelInfo.js';
import './mlops.css';

// Roadmap from CLAUDE.md. Update the status here as stages land.
const PIPELINE = [
  { name: 'Simulator', status: 'done', detail: 'sim.js + seeded rng. Same seed, same game.' },
  { name: 'Baseline bots', status: 'active', detail: 'Random, greedy and MCTS (open-loop, sampled refills) run on this page. MCTS is the imitation teacher.' },
  { name: 'Env bridge', status: 'planned', detail: 'encode.js + sim/server.js (JSON lines) wrapped as a gymnasium env.' },
  { name: 'Training', status: 'planned', detail: 'Imitate the search bot, then fine-tune with PPO.' },
  { name: 'Serve', status: 'planned', detail: 'ONNX in a Web Worker for a hint button and autoplay.' },
];
const STATUS_LABEL = { done: 'Done', active: 'In progress', planned: 'Planned' };

const GAME_COUNTS = [25, 100, 250, 500];
const HISTORY_KEY = 'swirl.mlops.history.v1';
const BIN = 6;

const loadHistory = () => {
  try {
    return JSON.parse(localStorage.getItem(HISTORY_KEY)) ?? [];
  } catch {
    return [];
  }
};
const saveHistory = (h) => {
  try {
    localStorage.setItem(HISTORY_KEY, JSON.stringify(h));
  } catch {
    /* storage unavailable: history lasts for this tab only */
  }
};

/** Wilson score interval for a win rate (95%). */
function wilson(k, n) {
  if (!n) return [0, 0];
  const z = 1.96;
  const p = k / n;
  const d = 1 + (z * z) / n;
  const c = (p + (z * z) / (2 * n)) / d;
  const h = (z * Math.sqrt((p * (1 - p)) / n + (z * z) / (4 * n * n))) / d;
  return [Math.max(0, c - h), Math.min(1, c + h)];
}

function summarize(results, goal) {
  const n = results.length;
  if (!n) return null;
  const wins = results.filter((r) => r.status === 'won').length;
  const mean = (f) => results.reduce((s, r) => s + f(r), 0) / n;
  const won = results.filter((r) => r.status === 'won');
  return {
    n,
    wins,
    winRate: wins / n,
    ci: wilson(wins, n),
    cleared: mean((r) => goal - r.goalLeft),
    score: mean((r) => r.score),
    movesLeftOnWin: won.length ? won.reduce((s, r) => s + r.movesLeft, 0) / won.length : null,
    maxActions: Math.max(...results.map((r) => r.maxActions)),
  };
}

const pct = (x, d = 0) => `${(x * 100).toFixed(d)}%`;
const fmt = (x) => Math.round(x).toLocaleString();

export default function MLOps({ levelJson, levels = [] }) {
  const level = useMemo(() => buildLevel(levelJson), [levelJson]);
  const goalText = level.objectives.map((o) => `${o.count} ${GOAL_LABELS[o.kind]}`).join(' + ');
  const env = useMemo(() => {
    const s = reset(level, 1);
    const playable = level.cells.flat().filter((c) => !c.void).length;
    return { playable, legalAtStart: legalActions(s).length };
  }, [level]);

  const [policy, setPolicy] = useState('greedy');
  const [games, setGames] = useState(100);
  const [seed0, setSeed0] = useState(1);
  const [run, setRun] = useState(null); // { policy, games, seed0, results, ms, running, startedAt }
  const [history, setHistory] = useState(loadHistory);
  const worker = useRef(null);

  useEffect(() => () => worker.current?.terminate(), []);


  const start = () => {
    worker.current?.terminate();
    const w = new Worker(new URL('../ai/eval.worker.js', import.meta.url), { type: 'module' });
    worker.current = w;
    const cfg = { policy, games, seed0: Number(seed0) || 1, levelId: level.number };
    const startedAt = Date.now();
    let results = [];
    let ms = 0;
    setRun({ ...cfg, results, ms, running: true, startedAt });
    w.onmessage = ({ data }) => {
      if (data.type === 'game') {
        results = [...results, data.result];
        ms += data.ms;
        setRun((r) => ({ ...r, results, ms }));
      } else if (data.type === 'done') {
        w.terminate();
        worker.current = null;
        setRun((r) => ({ ...r, running: false }));
        const s = summarize(results, level.goal);
        const entry = { id: startedAt, at: startedAt, ...cfg, ...s, msPerGame: ms / results.length };
        setHistory((h) => {
          const next = [entry, ...h].slice(0, 25);
          saveHistory(next);
          return next;
        });
      }
    };
    w.postMessage(cfg);
  };

  const stop = () => {
    worker.current?.terminate();
    worker.current = null;
    setRun((r) => (r ? { ...r, running: false, stopped: true } : r));
  };

  const clearHistory = () => {
    setHistory([]);
    saveHistory([]);
  };

  const stats = run ? summarize(run.results, level.goal) : null;

  return (
    <div className="mlops">
      <header className="ml-head">
        <p className="eyebrow">Level {level.number} · {level.moves} moves · {goalText}</p>
        <h1>MLOps</h1>
        <p className="lede">Baselines, evaluation runs and model status for the learned player. Every run plays the real JavaScript rules in a background worker, seeded so any game can be replayed.</p>
      </header>

      <section className="ml-section" aria-labelledby="pipe-h">
        <h2 id="pipe-h">Pipeline</h2>
        <ol className="pipeline">
          {PIPELINE.map((p, i) => (
            <li key={p.name} className={`stage-card ${p.status}`}>
              <div className="stage-top">
                <span className="stage-n">{i + 1}</span>
                <span className={`status-chip ${p.status}`}>
                  <span className="chip-dot" aria-hidden="true" />
                  {STATUS_LABEL[p.status]}
                </span>
              </div>
              <h3>{p.name}</h3>
              <p>{p.detail}</p>
            </li>
          ))}
        </ol>
      </section>

      <div className="ml-grid">
        <section className="ml-section card" aria-labelledby="eval-h">
          <div className="card-head">
            <h2 id="eval-h">Evaluate a policy</h2>
            {run && (
              <span className="muted small">
                {run.running ? 'Running' : run.stopped ? 'Stopped' : 'Finished'} · {run.results.length}/{run.games} games
              </span>
            )}
          </div>

          <div className="controls">
            <label className="field">
              <span>Level</span>
              {/* Changing the level goes through the route, so the whole app (and Play) follows it. */}
              <select value={level.number} onChange={(e) => { window.location.hash = `#/mlops?level=${e.target.value}`; }} disabled={run?.running}>
                {levels.map((l) => (
                  <option key={l.id} value={l.id}>Level {l.id}{l.source?.theme ? ` · ${l.source.theme}` : ''}</option>
                ))}
              </select>
            </label>
            <label className="field">
              <span>Policy</span>
              <select value={policy} onChange={(e) => setPolicy(e.target.value)} disabled={run?.running}>
                {Object.entries(POLICIES).map(([id, p]) => (
                  <option key={id} value={id}>{p.label}</option>
                ))}
              </select>
            </label>
            <div className="field">
              <span>Games</span>
              <div className="seg" role="group" aria-label="Number of games">
                {GAME_COUNTS.map((n) => (
                  <button key={n} className={games === n ? 'on' : ''} onClick={() => setGames(n)} disabled={run?.running} aria-pressed={games === n}>
                    {n}
                  </button>
                ))}
              </div>
            </div>
            <label className="field narrow">
              <span>First seed</span>
              <input type="number" min="1" value={seed0} onChange={(e) => setSeed0(e.target.value)} disabled={run?.running} />
            </label>
            {run?.running ? (
              <button className="btn ghost" onClick={stop}>Stop</button>
            ) : (
              <button className="btn" onClick={start}>Run evaluation</button>
            )}
          </div>
          <p className="muted small policy-blurb">{POLICIES[policy].blurb}</p>

          {run && (
            <div className="progress" aria-hidden="true">
              <div style={{ width: pct(run.results.length / run.games, 1) }} />
            </div>
          )}

          {stats ? (
            <>
              <div className="kpis">
                <Kpi label="Win rate" value={pct(stats.winRate)} sub={`${stats.wins}/${stats.n} · 95% CI ${pct(stats.ci[0])}–${pct(stats.ci[1])}`} />
                <Kpi label="Goal cleared" value={stats.cleared.toFixed(1)} sub={`of ${level.goal} on average`} />
                <Kpi label="Avg score" value={fmt(stats.score)} sub={stats.movesLeftOnWin != null ? `${stats.movesLeftOnWin.toFixed(1)} moves left on wins` : 'no wins yet'} />
                <Kpi label="Speed" value={`${(run.ms / stats.n).toFixed(0)} ms`} sub="per game, in worker" />
              </div>
              <Histogram results={run.results} goal={level.goal} />
              <WatchLinks run={run} levelId={level.number} />
            </>
          ) : (
            <div className="empty">
              <p>Pick a policy and run it over a block of seeds. Results show the win rate with a confidence interval and how far each game got.</p>
            </div>
          )}
        </section>

        <section className="ml-section card" aria-labelledby="env-h">
          <div className="card-head"><h2 id="env-h">Environment</h2></div>
          <dl className="spec">
            <Spec k="Grid" v={`${level.W} × ${level.H}`} note={`${env.playable} playable cells, side strips included`} />
            <Spec k="Colours" v={level.colors.length} note={level.colors.join(', ')} />
            <Spec k="Episode" v={`${level.moves} moves`} note={`win by clearing ${goalText}`} />
            <Spec k="Actions" v="swap · tap" note="swap two neighbours, or tap a special to fire it" />
            <Spec k="Legal at start" v={env.legalAtStart} note="seed 1" />
            <Spec k="Max legal seen" v={stats ? stats.maxActions : '—'} note={stats ? 'in the current run' : 'run an evaluation'} />
            <Spec k="Fixed action space" v={3 * level.W * level.H} note="proposed for encode.js: right-swap, down-swap, tap per cell" />
            <Spec k="Reward" v="goal + 50" note="goal units cleared per turn (swirl layers, jelly, bubblegum), +50 on a win" />
            <Spec k="Stochastic" v="refills" note="new candies come from the seeded rng; search should average several futures" />
          </dl>
        </section>
      </div>

      <section className="ml-section card" aria-labelledby="runs-h">
        <div className="card-head">
          <h2 id="runs-h">Run history</h2>
          {history.length > 0 && <button className="btn ghost small" onClick={clearHistory}>Clear</button>}
        </div>
        {history.length ? (
          <div className="table-wrap">
            <table className="runs">
              <thead>
                <tr>
                  <th>When</th>
                  <th>Level</th>
                  <th>Policy</th>
                  <th className="num">Games</th>
                  <th className="num">Seeds</th>
                  <th className="num">Win rate</th>
                  <th className="num">95% CI</th>
                  <th className="num">Goal cleared</th>
                  <th className="num">Avg score</th>
                  <th className="num">ms/game</th>
                </tr>
              </thead>
              <tbody>
                {history.map((h) => (
                  <tr key={h.id}>
                    <td>{new Date(h.at).toLocaleString([], { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' })}</td>
                    <td className="num">{h.levelId ?? '—'}</td>
                    <td>{POLICIES[h.policy]?.label ?? h.policy}</td>
                    <td className="num">{h.n}</td>
                    <td className="num mono">{h.seed0}–{h.seed0 + h.n - 1}</td>
                    <td className="num strong">{pct(h.winRate, 1)}</td>
                    <td className="num muted">{pct(h.ci[0])}–{pct(h.ci[1])}</td>
                    <td className="num">{h.cleared.toFixed(1)}</td>
                    <td className="num">{fmt(h.score)}</td>
                    <td className="num">{h.msPerGame.toFixed(0)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <div className="empty"><p>Finished runs are listed here so you can compare policies. They are kept in this browser only.</p></div>
        )}
      </section>

      <section className="ml-section card" aria-labelledby="models-h">
        <div className="card-head"><h2 id="models-h">Model registry</h2></div>
        <div className="empty registry-empty">
          <p className="strong">No models yet</p>
          <p>Trained policies will be exported to ONNX in <code>public/models/</code> and listed here with their evaluation against the baselines above.</p>
        </div>
      </section>
    </div>
  );
}

/** Links that replay one game of this run on the Play page, with animations. */
function WatchLinks({ run, levelId }) {
  const won = run.results.find((r) => r.status === 'won');
  const lost = run.results.find((r) => r.status === 'lost');
  if (!won && !lost) return null;
  const href = (r) => `#/play?level=${levelId}&bot=${run.policy}&seed=${r.seed}`;
  return (
    <div className="watch">
      <span className="muted small">Watch a game from this run</span>
      {won && <a className="btn ghost small" href={href(won)}>▶ A win · seed {won.seed} · {won.turns} turns</a>}
      {lost && <a className="btn ghost small" href={href(lost)}>▶ A loss · seed {lost.seed}</a>}
    </div>
  );
}

function Kpi({ label, value, sub }) {
  return (
    <div className="kpi">
      <div className="kpi-label">{label}</div>
      <div className="kpi-value">{value}</div>
      <div className="kpi-sub">{sub}</div>
    </div>
  );
}

function Spec({ k, v, note }) {
  return (
    <div className="spec-row">
      <dt>{k}</dt>
      <dd>
        <b>{v}</b>
        <span>{note}</span>
      </dd>
    </div>
  );
}

/** Where each game ended: how much of the goal was still left. 0 = won. */
function Histogram({ results, goal }) {
  const [hover, setHover] = useState(null);
  const bins = useMemo(() => {
    const out = [{ label: 'Won', lo: 0, hi: 0, n: 0 }];
    for (let lo = 1; lo <= goal; lo += BIN) out.push({ label: `${lo}–${Math.min(goal, lo + BIN - 1)}`, lo, hi: Math.min(goal, lo + BIN - 1), n: 0 });
    results.forEach((r) => {
      const b = r.goalLeft === 0 ? out[0] : out[Math.ceil(r.goalLeft / BIN)];
      if (b) b.n++;
    });
    return out;
  }, [results, goal]);
  const max = Math.max(1, ...bins.map((b) => b.n));
  const total = results.length;

  return (
    <figure className="hist">
      <figcaption>
        <span className="strong">Goal left when the game ended</span>
        <span className="muted small"> · games per bucket</span>
      </figcaption>
      <div className="hist-plot" onMouseLeave={() => setHover(null)}>
        <div className="hist-grid" aria-hidden="true">
          <span style={{ bottom: '100%' }}><i>{max}</i></span>
          <span style={{ bottom: '50%' }}><i>{Math.round(max / 2)}</i></span>
          <span style={{ bottom: '0%' }}><i>0</i></span>
        </div>
        <div className="hist-bars">
          {bins.map((b, i) => (
            <div
              key={b.label}
              className={`hist-col ${hover === i ? 'hover' : ''}`}
              onMouseEnter={() => setHover(i)}
              onFocus={() => setHover(i)}
              tabIndex={0}
              aria-label={`${b.label === 'Won' ? 'Won' : `${b.label} left`}: ${b.n} games`}
            >
              <div className="hist-bar" style={{ height: `${(b.n / max) * 100}%` }} />
              {hover === i && (
                <div className={`tip ${i > bins.length - 3 ? 'left' : ''}`} role="tooltip">
                  <b>{b.label === 'Won' ? 'Won' : `${b.label} left`}</b>
                  <span>{b.n} games · {pct(b.n / total)}</span>
                </div>
              )}
            </div>
          ))}
        </div>
      </div>
      <div className="hist-x" aria-hidden="true">
        {bins.map((b) => (
          <span key={b.label}>{b.label}</span>
        ))}
      </div>
    </figure>
  );
}
