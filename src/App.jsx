import { useEffect, useMemo, useState } from 'react';
import Game from './components/Game.jsx';
import { SvgDefs } from './components/Pieces.jsx';
import MLOps from './pages/MLOps.jsx';
import Levels from './pages/Levels.jsx';
import { POLICIES } from './ai/bots.js';
import { DEFAULT_LEVEL, LEVELS, levelById } from './levels.js';
import './App.css';

const PAGES = [
  { id: 'play', label: 'Play' },
  { id: 'levels', label: 'Levels' },
  { id: 'mlops', label: 'MLOps' },
];

/**
 * Routes: #/play, #/levels, #/mlops. On Play, ?level=150 picks the level (default: the latest) and
 * ?bot=greedy&seed=1 replays one seeded bot game on it.
 */
const readRoute = () => {
  const [path, query = ''] = window.location.hash.replace(/^#\/?/, '').split('?');
  const page = PAGES.some((p) => p.id === path) ? path : 'play';
  const q = new URLSearchParams(query);
  const policy = q.get('bot');
  const seed = Number(q.get('seed'));
  const botKey = page === 'play' && POLICIES[policy] && seed > 0 ? `${policy}:${seed >>> 0}` : '';
  const levelId = levelById(q.get('level'))?.id ?? null;
  return { page, botKey, levelId };
};

export default function App() {
  const [round, setRound] = useState(0);
  const [route, setRoute] = useState(readRoute);
  const { page, botKey } = route;
  // The level stays picked when you leave Play for another page and come back.
  const [levelId, setLevelId] = useState(() => readRoute().levelId ?? DEFAULT_LEVEL.id);
  const levelJson = levelById(levelId) ?? DEFAULT_LEVEL;
  // Keep a page mounted once visited, so a game in progress or a running evaluation survives a tab switch.
  const [visited, setVisited] = useState(() => new Set([readRoute().page]));

  useEffect(() => {
    const onHash = () => {
      const r = readRoute();
      setRoute((cur) => (cur.page === r.page && cur.botKey === r.botKey && cur.levelId === r.levelId ? cur : r));
      if (r.levelId != null) setLevelId(r.levelId);
      setVisited((v) => (v.has(r.page) ? v : new Set(v).add(r.page)));
    };
    window.addEventListener('hashchange', onHash);
    return () => window.removeEventListener('hashchange', onHash);
  }, []);

  useEffect(() => {
    const name = { play: botKey ? 'Replay' : 'Play', levels: 'Levels', mlops: 'MLOps' }[page];
    document.title = `${name} · Level ${levelJson.id} · Swirl Swap`;
  }, [page, botKey, levelJson.id]);

  const bot = useMemo(() => {
    if (!botKey) return null;
    const [policy, seed] = botKey.split(':');
    return { policy, seed: Number(seed) };
  }, [botKey]);

  const tabHref = (id) => (id === 'levels' ? '#/levels' : `#/${id}?level=${levelJson.id}`);

  return (
    <div className="app">
      {/* Piece artwork defined once for every page (Play, Levels' goal icons). */}
      <SvgDefs />
      <header className="topbar">
        <a className="brand" href={tabHref('play')}>
          <span className="brand-mark" aria-hidden="true" />
          <span className="brand-name">Swirl Swap</span>
          <span className="brand-level">Level {levelJson.id}</span>
        </a>
        <nav className="tabs" aria-label="Pages">
          {PAGES.map((p) => (
            <a key={p.id} href={tabHref(p.id)} className={`tab ${page === p.id ? 'on' : ''}`} aria-current={page === p.id ? 'page' : undefined}>
              {p.label}
            </a>
          ))}
        </nav>
      </header>

      <div className="page page-play" hidden={page !== 'play'}>
        <Game
          key={`${levelJson.id}-${botKey}-${round}`}
          levelJson={levelJson}
          bot={bot}
          onRestart={() => setRound((r) => r + 1)}
        />
      </div>
      {visited.has('levels') && (
        <div className="page page-levels" hidden={page !== 'levels'}>
          <Levels levels={LEVELS} currentId={levelJson.id} />
        </div>
      )}
      {visited.has('mlops') && (
        <div className="page page-mlops" hidden={page !== 'mlops'}>
          {/* Keyed by level: switching levels stops a running evaluation and starts the page fresh. */}
          <MLOps key={levelJson.id} levelJson={levelJson} levels={LEVELS} />
        </div>
      )}
    </div>
  );
}
