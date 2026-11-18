import { useMemo } from 'react';
import { buildLevel } from '../game/level.js';
import { GoalIcon } from '../components/Pieces.jsx';
import { CANDY_SWATCH } from '../components/palette.js';
import { GOAL_LABELS, levelFeatures } from '../levelInfo.js';
import './levels.css';

/** Every level file, newest first, with a small map of its board. */
export default function Levels({ levels, currentId }) {
  const built = useMemo(
    () =>
      levels
        .map((json) => {
          try {
            return { json, level: buildLevel(json) };
          } catch (e) {
            return { json, error: e.message };
          }
        })
        .reverse(),
    [levels],
  );
  const latest = levels[levels.length - 1]?.id;

  return (
    <div className="levels">
      <header className="lv-head">
        <p className="eyebrow">{levels.length} levels</p>
        <h1>Levels</h1>
        <p className="lede">Pick a level to play, or watch the bot have a go first.</p>
      </header>
      <ul className="lv-grid">
        {built.map(({ json, level, error }) => (
          <li key={json.id} className={`lv-card ${json.id === currentId ? 'current' : ''}`}>
            {error ? (
              <div className="lv-error">
                <h2>Level {json.id}</h2>
                <p>This file does not load: {error}</p>
              </div>
            ) : (
              <LevelCard level={level} json={json} latest={json.id === latest} current={json.id === currentId} />
            )}
          </li>
        ))}
      </ul>
    </div>
  );
}

function LevelCard({ level, json, latest, current }) {
  const features = levelFeatures(level);
  return (
    <>
      <a className="lv-thumb" href={`#/play?level=${level.number}`} aria-label={`Play level ${level.number}`}>
        <MiniBoard level={level} />
      </a>
      <div className="lv-body">
        <div className="lv-title">
          <h2>Level {level.number}</h2>
          {latest && <span className="lv-tag latest">Latest</span>}
          {current && <span className="lv-tag">Playing</span>}
        </div>
        {json.source?.theme && <p className="lv-theme">{json.source.theme}</p>}
        <div className="lv-facts">
          <span><b>{level.moves}</b> moves</span>
          <span className="lv-colors" title={level.colors.join(', ')}>
            {level.colors.map((c) => (
              <i key={c} style={{ background: CANDY_SWATCH[c] }} />
            ))}
          </span>
        </div>
        <ul className="lv-goals">
          {level.objectives.map((o) => (
            <li key={o.kind}>
              <GoalIcon kind={o.kind} size={20} /> {o.count} {GOAL_LABELS[o.kind]}
            </li>
          ))}
        </ul>
        {features.length > 0 && (
          <ul className="lv-features">
            {features.map((f) => (
              <li key={f.id} title={f.rule}>{f.label}</li>
            ))}
          </ul>
        )}
        <div className="lv-actions">
          <a className="btn" href={`#/play?level=${level.number}`}>Play</a>
          <a className="btn ghost" href={`#/play?level=${level.number}&bot=greedy&seed=1`}>Watch the bot play</a>
        </div>
      </div>
    </>
  );
}

/** A flat map of the starting board: one square per cell, coloured by what is in it. */
function MiniBoard({ level }) {
  const spawnerAt = (x, y) => level.spawners.get(x)?.y === y;
  return (
    <div className="mini" style={{ gridTemplateColumns: `repeat(${level.W}, 1fr)`, aspectRatio: `${level.W} / ${level.H}` }} aria-hidden="true">
      {level.cells.flatMap((row, y) =>
        row.map((c, x) => {
          if (c.void) return <span key={`${x},${y}`} className="m-void" />;
          const cls = ['m-cell'];
          if (c.jelly) cls.push(`m-jelly${c.jelly}`);
          if (spawnerAt(x, y)) cls.push('m-spawn');
          let inner = null;
          if (c.blocker?.kind === 'swirl') inner = <b className={`m-swirl m-s${c.blocker.layers}`} />;
          else if (c.blocker?.kind === 'dark_spiral') inner = <b className="m-dark" />;
          else if (c.blocker?.kind === 'gum_machine') inner = <b className="m-gum" />;
          else if (c.candy?.color) inner = <b className="m-candy" style={{ background: CANDY_SWATCH[c.candy.color] }} />;
          else if (c.candy) inner = <b className="m-candy m-any" />;
          return (
            <span key={`${x},${y}`} className={cls.join(' ')}>
              {inner}
              {c.honey > 0 && <b className="m-honey" style={{ opacity: 0.35 + c.honey * 0.2 }} />}
            </span>
          );
        }),
      )}
    </div>
  );
}
