// Browser-side level registry. Every reference/levels/*.json file is picked up automatically
// (and hot-reloads), so adding a level is just adding a file.
const files = import.meta.glob('../reference/levels/*.json', { eager: true, import: 'default' });

export const LEVELS = Object.values(files).sort((a, b) => a.id - b.id);
export const levelById = (id) => LEVELS.find((l) => l.id === Number(id));
export const DEFAULT_LEVEL = LEVELS[0];
