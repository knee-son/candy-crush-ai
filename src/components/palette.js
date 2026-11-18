// Candy colours: [highlight, body, edge]
export const PALETTE = {
  blue: ['#9fd8ff', '#2f7cf6', '#163f9e'],
  orange: ['#ffe08a', '#ff9418', '#c4500a'],
  green: ['#b9ff9a', '#2ec43c', '#13761f'],
  purple: ['#f3b6ff', '#b13cf0', '#5e1795'],
  yellow: ['#fff3a0', '#ffd21a', '#c48a00'],
  red: ['#ffb3a8', '#ef2b2b', '#9c0f14'],
};

export const CANDY_SWATCH = Object.fromEntries(Object.entries(PALETTE).map(([k, v]) => [k, v[1]]));
