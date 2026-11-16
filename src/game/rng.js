// Seeded random number generator (mulberry32). Same seed -> same sequence, so games can be replayed.
// An rng here is just a function returning a float in [0, 1), the same shape as Math.random.

export function makeRng(seed = 1) {
  let a = seed >>> 0;
  const rng = () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  // Lets a search bot copy the generator mid-game and try a different future.
  rng.getState = () => a;
  rng.setState = (s) => { a = s >>> 0; };
  return rng;
}

export const randInt = (rng, n) => Math.floor(rng() * n);
export const pick = (rng, arr) => arr[randInt(rng, arr.length)];

/** In-place Fisher-Yates shuffle. */
export function shuffleInPlace(rng, arr) {
  for (let i = arr.length - 1; i > 0; i--) {
    const j = randInt(rng, i + 1);
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}
