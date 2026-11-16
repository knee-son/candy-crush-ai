import { useState } from 'react';
import Game from './components/Game.jsx';
import level147 from '../reference/level_147.json';
import './App.css';

export default function App() {
  const [round, setRound] = useState(0);
  return <Game key={round} levelJson={level147} onRestart={() => setRound((r) => r + 1)} />;
}
