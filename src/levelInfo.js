// Plain-language facts about a built level, shared by the Play page's side panel and the Levels page.

/** How each objective kind is counted in the UI ("12 jelly", "40 swirl layers"). */
export const GOAL_LABELS = { swirl: 'swirl layers', jelly: 'jelly', bubblegum: 'bubblegum' };

/** What a level has on its board, each with a one-line rule. */
export function levelFeatures(level) {
  const cells = level.cells.flat();
  const has = (f) => cells.some(f);
  const cannons = [...level.spawners.values()];
  const out = [];
  if (cells.some((c) => c.candy?.color && c.candy.fixed)) out.push({ id: 'fixed', label: 'Fixed start', rule: 'The starting candies are set by the level, not shuffled.' });
  if (has((c) => c.jelly)) {
    const two = has((c) => c.jelly > 1);
    out.push({ id: 'jelly', label: two ? 'Jelly ×2' : 'Jelly', rule: `Clear a candy on it (or the blocker over it) to remove a layer${two ? '; violet jelly has two' : ''}.` });
  }
  if (has((c) => c.blocker?.kind === 'swirl')) out.push({ id: 'swirl', label: 'Swirls', rule: 'Lose a layer per match next to them or power hit.' });
  if (has((c) => c.honey)) out.push({ id: 'honey', label: 'Honey', rule: 'Holds what is inside. Loses a layer when a candy next to it is destroyed, or when hit.' });
  if (has((c) => c.blocker?.kind === 'dark_spiral')) out.push({ id: 'dark', label: 'Dark spirals', rule: 'One hit clears them; they stop striped beams.' });
  if (has((c) => c.blocker?.kind === 'gum_machine')) out.push({ id: 'gum', label: 'Gum machines', rule: 'Every hit releases one bubblegum. They leave once the goal is met.' });
  const kinds = [['fish', 'Fish cannons'], ['wrap', 'Wrapped cannons'], ['striped', 'Striped cannons']];
  for (const [k, label] of kinds) {
    if (cannons.some((s) => s[k])) {
      const r = level.rates[k];
      const mixed = cannons.some((s) => s[k] && s.normal);
      out.push({ id: `cannon-${k}`, label, rule: mixed ? `Drop ${r.count} every ${r.every} move${r.every > 1 ? 's' : ''} between them.` : 'Drop only this special.' });
    }
  }
  return out;
}
