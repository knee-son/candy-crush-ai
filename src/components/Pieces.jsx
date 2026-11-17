// Piece artwork. Plain candies are PNGs (reference/assets, scaled to 160 px in src/assets/candies);
// specials draw their extras (stripes, wrapper) over the image with SVG. Fish and blockers are SVG.
// The images are inlined as data URIs and defined once in <SvgDefs>, so each candy is a <use> and
// sim/capture.js still writes a self-contained page.
import { PALETTE } from './palette.js';
import blue from '../assets/candies/candy-blue.png?inline';
import orange from '../assets/candies/candy-orange.png?inline';
import green from '../assets/candies/candy-green.png?inline';
import purple from '../assets/candies/candy-purple.png?inline';

const IMAGES = { blue, orange, green, purple };

export function SvgDefs() {
  return (
    <svg width="0" height="0" style={{ position: 'absolute' }} aria-hidden="true">
      <defs>
        {Object.entries(PALETTE).map(([name, [hi, mid, lo]]) => (
          <radialGradient key={name} id={`g-${name}`} cx="38%" cy="32%" r="75%">
            <stop offset="0%" stopColor={hi} />
            <stop offset="45%" stopColor={mid} />
            <stop offset="100%" stopColor={lo} />
          </radialGradient>
        ))}
        {Object.entries(IMAGES).map(([name, src]) => (
          <image key={name} id={`img-${name}`} href={src} width="100" height="100" />
        ))}
        {/* The candy's own alpha, so stripes stay inside its silhouette. */}
        {Object.keys(IMAGES).map((name) => (
          <mask key={name} id={`m-${name}`} style={{ maskType: 'alpha' }}>
            <use href={`#img-${name}`} />
          </mask>
        ))}
        <pattern id="stripe-h" width="100" height="16" patternUnits="userSpaceOnUse">
          <rect width="100" height="7" fill="rgba(255,255,255,0.85)" />
        </pattern>
        <pattern id="stripe-v" width="16" height="100" patternUnits="userSpaceOnUse">
          <rect width="7" height="100" fill="rgba(255,255,255,0.85)" />
        </pattern>
      </defs>
    </svg>
  );
}

export function Candy({ candy }) {
  if (candy.special === 'bomb') {
    return (
      <div className="bomb">
        <div className="bomb-core" />
      </div>
    );
  }
  const { color, special } = candy;
  if (special === 'fish') {
    return (
      <svg viewBox="0 0 100 100" className="candy-svg fish">
        <g fill={`url(#g-${color})`} stroke={PALETTE[color][2]} strokeWidth="3" strokeLinejoin="round">
          <path d="M66 50 L94 26 Q86 50 94 74 Z" />
          <path d="M40 30 Q50 14 62 30 Z" />
          <ellipse cx="44" cy="52" rx="34" ry="25" />
        </g>
        <path d="M58 36 Q66 52 58 68" fill="none" stroke={PALETTE[color][2]} strokeWidth="3" strokeLinecap="round" />
        <ellipse cx="36" cy="40" rx="12" ry="6" fill="rgba(255,255,255,0.55)" />
        <circle cx="27" cy="50" r="7" fill="#fff" />
        <circle cx="25.5" cy="50" r="3.5" fill="#1c1530" />
      </svg>
    );
  }
  const wrapped = special === 'wrap' || special === 'armed';
  return (
    <svg viewBox="0 0 100 100" className={`candy-svg ${special === 'armed' ? 'armed' : ''}`}>
      {wrapped && <rect x="4" y="4" width="92" height="92" rx="22" className="wrap-paper" />}
      <g transform={wrapped ? 'translate(50 50) scale(0.78) translate(-50 -50)' : undefined}>
        <use href={`#img-${color}`} />
        {(special === 'h' || special === 'v') && (
          <rect width="100" height="100" fill={`url(#stripe-${special})`} mask={`url(#m-${color})`} />
        )}
      </g>
    </svg>
  );
}

// Swirl shading by layer:
// 1 = all white; 2 = top-right + bottom-left quarters red; 3 = all quarters red;
// 4 = top-right + bottom-left a much deeper red; 5 = all quarters deeper red.
const SWIRL_TONES = {
  white: { fill: '#ffffff', edge: '#e6c8d1' },
  red: { fill: '#f47592', edge: '#d14a6c' },
  deep: { fill: '#c4153d', edge: '#86092a' },
};
const PETAL = 'M50 50 C40 34 46 13 66 9 C82 6 94 17 92 32 C90 46 73 54 50 50 Z';

function quarterTones(layers) {
  const diag = layers >= 4 ? 'deep' : layers >= 2 ? 'red' : 'white'; // top-right & bottom-left
  const anti = layers >= 5 ? 'deep' : layers >= 3 ? 'red' : 'white'; // top-left & bottom-right
  // SVG rotations are clockwise: 0 = top-right, 90 = bottom-right, 180 = bottom-left, 270 = top-left
  return [[0, diag], [90, anti], [180, diag], [270, anti]];
}

function SwirlArt({ layers }) {
  return (
    <svg viewBox="0 0 100 100">
      <rect x="5" y="5" width="90" height="90" rx="22" fill="#fdf3f6" stroke="#e6c8d1" strokeWidth="2" />
      {quarterTones(layers).map(([rot, tone]) => (
        <g key={rot} transform={`rotate(${rot} 50 50)`}>
          <path d={PETAL} fill={SWIRL_TONES[tone].fill} stroke={SWIRL_TONES[tone].edge} strokeWidth="2.5" strokeLinejoin="round" />
          <path d="M62 17 C71 12 82 14 86 23" fill="none" stroke="rgba(255,255,255,0.75)" strokeWidth="4" strokeLinecap="round" />
        </g>
      ))}
      <circle cx="50" cy="50" r="5" fill="#fff" stroke="#e6c8d1" strokeWidth="2" />
    </svg>
  );
}

export function Blocker({ blocker }) {
  if (blocker.kind === 'swirl') {
    return (
      <div className="blocker" title={`${blocker.layers} layer${blocker.layers > 1 ? 's' : ''}`}>
        <SwirlArt layers={Math.min(blocker.layers, 5)} />
      </div>
    );
  }
  return (
    <div className="blocker">
      <svg viewBox="0 0 100 100">
        <rect x="6" y="6" width="88" height="88" rx="18" fill="#17161d" />
        {[34, 25, 16].map((r) => (
          <rect key={r} x={50 - r} y={50 - r} width={r * 2} height={r * 2} rx={r / 2.4} fill="none" stroke="#4a4858" strokeWidth="3" />
        ))}
        <circle cx="50" cy="50" r="6" fill="#f4f4f8" />
      </svg>
    </div>
  );
}

export function SwirlIcon({ size = 28 }) {
  return (
    <span style={{ width: size, height: size, display: 'inline-block' }} aria-hidden="true">
      <SwirlArt layers={3} />
    </span>
  );
}
