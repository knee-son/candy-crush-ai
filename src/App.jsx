import { useEffect, useMemo, useState } from 'react';
import Game from './components/Game.jsx';
import MLOps from './pages/MLOps.jsx';
import { POLICIES } from './ai/bots.js';
import { DEFAULT_LEVEL } from './levels.js';
import './App.css';

const PAGES = [
  { id: 'play', label: 'Play' },
  { id: 'mlops', label: 'MLOps' },
];

/** Routes: #/play, #/mlops, and #/play?bot=greedy&seed=1 for a bot replay of one seeded game. */
const readRoute = () => {
  const [path, query = ''] = window.location.hash.replace(/^#\/?/, '').split('?');
  const page = PAGES.some((p) => p.id === path) ? path : 'play';
  const q = new URLSearchParams(query);
  const policy = q.get('bot');
  const seed = Number(q.get('seed'));
  const botKey = page === 'play' && POLICIES[policy] && seed > 0 ? `${policy}:${seed >>> 0}` : '';
  return { page, botKey };
};

export default function App() {
  const [round, setRound] = useState(0);
  const [route, setRoute] = useState(readRoute);
  const { page, botKey } = route;
  // Keep a page mounted once visited, so a game in progress or a running evaluation survives a tab switch.
  const [visited, setVisited] = useState(() => new Set([readRoute().page]));

  useEffect(() => {
    const onHash = () => {
      const r = readRoute();
      setRoute((cur) => (cur.page === r.page && cur.botKey === r.botKey ? cur : r));
      setVisited((v) => (v.has(r.page) ? v : new Set(v).add(r.page)));
    };
    window.addEventListener('hashchange', onHash);
    return () => window.removeEventListener('hashchange', onHash);
  }, []);

  useEffect(() => {
    document.title = `${page === 'play' ? (botKey ? 'Replay' : 'Play') : 'MLOps'} · Swirl Swap`;
  }, [page, botKey]);

  const bot = useMemo(() => {
    if (!botKey) return null;
    const [policy, seed] = botKey.split(':');
    return { policy, seed: Number(seed) };
  }, [botKey]);

  return (
    <div className="app">
      <header className="topbar">
        <a className="brand" href="#/play">
          <span className="brand-mark" aria-hidden="true" />
          <span className="brand-name">Swirl Swap</span>
          <span className="brand-level">Level {DEFAULT_LEVEL.id}</span>
        </a>
        <nav className="tabs" aria-label="Pages">
          {PAGES.map((p) => (
            <a key={p.id} href={`#/${p.id}`} className={`tab ${page === p.id ? 'on' : ''}`} aria-current={page === p.id ? 'page' : undefined}>
              {p.label}
            </a>
          ))}
        </nav>
      </header>

      <div className="page page-play" hidden={page !== 'play'}>
        <Game key={`${botKey}-${round}`} levelJson={DEFAULT_LEVEL} bot={bot} onRestart={() => setRound((r) => r + 1)} />
      </div>
      {visited.has('mlops') && (
        <div className="page page-mlops" hidden={page !== 'mlops'}>
          <MLOps levelJson={DEFAULT_LEVEL} />
        </div>
      )}
    </div>
  );
}
