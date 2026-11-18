// Node-side level loading (bench, capture, and later the ML bridge).
import { readdirSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildLevel } from '../src/game/level.js';

const ref = resolve(fileURLToPath(new URL('../reference', import.meta.url)));
const readJson = (p) => JSON.parse(readFileSync(p, 'utf8'));

/** All level files in reference/levels/, sorted by id. */
export const loadLevelFiles = () =>
  readdirSync(resolve(ref, 'levels'))
    .filter((f) => f.endsWith('.json'))
    .map((f) => readJson(resolve(ref, 'levels', f)))
    .sort((a, b) => a.id - b.id);

/** Built level by id (default: the latest, i.e. highest id, same as the app). */
export function loadLevel(id) {
  const files = loadLevelFiles();
  const json = id == null ? files[files.length - 1] : files.find((l) => l.id === Number(id));
  if (!json) throw new Error(`No level ${id} in reference/levels/ (have: ${files.map((l) => l.id).join(', ')})`);
  return buildLevel(json);
}
