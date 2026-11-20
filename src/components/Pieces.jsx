// Piece artwork. Plain candies are PNGs (reference/assets, scaled to 160 px in src/assets/candies);
// specials draw their extras (stripes, wrapper) over the image with SVG. Wrapped blue, orange, green
// and purple have their own PNGs (candy-<color>-wrap.png). Fish and the dark spiral are SVG.
// Match pops and the cannon are PNGs too (160 px copies in src/assets/fx), and so are the five
// meringue swirl layers (alpha-trimmed, squared 160 px copies in src/assets/blockers).
// Art that has no generated PNG yet (yellow and red candies and pops, jelly, honey, the gum machine,
// bubblegum) uses the simple SVG placeholders in reference/assets/*.svg; swap the import for a PNG
// copy once one is made.
// The images are inlined as data URIs and defined once in <SvgDefs>, so each candy is a <use> and
// sim/capture.js still writes a self-contained page.
import { PALETTE } from './palette.js';
import blue from '../assets/candies/candy-blue.png?inline';
import orange from '../assets/candies/candy-orange.png?inline';
import green from '../assets/candies/candy-green.png?inline';
import purple from '../assets/candies/candy-purple.png?inline';
import wrapBlue from '../assets/candies/candy-blue-wrap.png?inline';
import wrapOrange from '../assets/candies/candy-orange-wrap.png?inline';
import wrapGreen from '../assets/candies/candy-green-wrap.png?inline';
import wrapPurple from '../assets/candies/candy-purple-wrap.png?inline';
import yellow from '../../reference/assets/candy-yellow.svg?inline';
import red from '../../reference/assets/candy-red.svg?inline';
import popBlue from '../assets/fx/fx-pop-blue.png?inline';
import popOrange from '../assets/fx/fx-pop-orange.png?inline';
import popGreen from '../assets/fx/fx-pop-green.png?inline';
import popPurple from '../assets/fx/fx-pop-purple.png?inline';
import popYellow from '../../reference/assets/fx-pop-yellow.svg?inline';
import popRed from '../../reference/assets/fx-pop-red.svg?inline';
import cannon from '../assets/fx/cannon.png?inline';
import swirl1 from '../assets/blockers/swirl-1.png?inline';
import swirl2 from '../assets/blockers/swirl-2.png?inline';
import swirl3 from '../assets/blockers/swirl-3.png?inline';
import swirl4 from '../assets/blockers/swirl-4.png?inline';
import swirl5 from '../assets/blockers/swirl-5.png?inline';
import jelly1 from '../../reference/assets/jelly-1.svg?inline';
import jelly2 from '../../reference/assets/jelly-2.svg?inline';
import honey1 from '../../reference/assets/honey-1.svg?inline';
import honey2 from '../../reference/assets/honey-2.svg?inline';
import honey3 from '../../reference/assets/honey-3.svg?inline';
import gumMachine from '../../reference/assets/gum-machine.svg?inline';
import bubblegum from '../../reference/assets/bubblegum.svg?inline';

const IMAGES = { blue, orange, green, purple, yellow, red };
// Wrapped candies with their own art; other colours draw the wrapper over the plain candy.
const WRAPS = { blue: wrapBlue, orange: wrapOrange, green: wrapGreen, purple: wrapPurple };
const POPS = { blue: popBlue, orange: popOrange, green: popGreen, purple: popPurple, yellow: popYellow, red: popRed };
const SWIRLS = [swirl1, swirl2, swirl3, swirl4, swirl5]; // index = layers - 1
const JELLY = [jelly1, jelly2];
const HONEY = [honey1, honey2, honey3];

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
        {Object.entries(POPS).map(([name, src]) => (
          <image key={name} id={`pop-${name}`} href={src} width="100" height="100" />
        ))}
        {Object.entries(WRAPS).map(([name, src]) => (
          <image key={name} id={`wrap-${name}`} href={src} width="100" height="100" />
        ))}
        <image id="img-cannon" href={cannon} width="100" height="100" />
        {/* Trimmed to the tile's edge and stretched to a square; fills the whole box (blockers sit tighter than candies). */}
        {SWIRLS.map((src, i) => (
          <image key={i} id={`swirl-${i + 1}`} href={src} width="100" height="100" />
        ))}
        {JELLY.map((src, i) => (
          <image key={i} id={`jelly-${i + 1}`} href={src} width="100" height="100" />
        ))}
        {HONEY.map((src, i) => (
          <image key={i} id={`honey-${i + 1}`} href={src} width="100" height="100" />
        ))}
        <image id="img-gum-machine" href={gumMachine} width="100" height="100" />
        <image id="img-bubblegum" href={bubblegum} width="100" height="100" />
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
  if (wrapped && WRAPS[color]) {
    return (
      <svg viewBox="0 0 100 100" className={`candy-svg ${special === 'armed' ? 'armed' : ''}`}>
        <use href={`#wrap-${color}`} />
      </svg>
    );
  }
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

/** Sugar-crystal burst for a matched candy; a plain glow for a colour without art. */
export function PopArt({ color }) {
  if (!POPS[color]) return <div className="pop-glow" style={{ '--fx-color': PALETTE[color]?.[1] ?? '#ff9ab9' }} />;
  return (
    <svg viewBox="0 0 100 100">
      <use href={`#pop-${color}`} />
    </svg>
  );
}

/**
 * The candy cannon above a spawner column, its mouth at the bottom of its box. `drops` lists the
 * special kinds it fires ('striped', 'fish', 'wrap'); each gets a small badge on the barrel.
 */
export function CannonArt({ drops = [] }) {
  return (
    <svg viewBox="0 0 100 100" preserveAspectRatio="xMidYMax meet">
      <use href="#img-cannon" />
      {drops.map((kind, i) => (
        <g key={kind} transform={`translate(${50 + (i - (drops.length - 1) / 2) * 30} 40)`}>
          <circle r="15" fill="#fff" stroke="#1d7f8c" strokeWidth="3" />
          <CannonBadge kind={kind} />
        </g>
      ))}
    </svg>
  );
}

/** Tiny icon of what a cannon drops, drawn around (0, 0) inside a 30 px badge. */
function CannonBadge({ kind }) {
  if (kind === 'fish') {
    return (
      <g fill="#e0559e">
        <ellipse cx="-2" cy="0" rx="7" ry="5" />
        <path d="M4 0 L10 -5 L10 5 Z" />
        <circle cx="-5" cy="-1" r="1.4" fill="#fff" />
      </g>
    );
  }
  if (kind === 'wrap') {
    return <rect x="-8" y="-8" width="16" height="16" rx="4" fill="#b13cf0" stroke="#f3b6ff" strokeWidth="2" strokeDasharray="4 2" />;
  }
  return (
    <g>
      <circle r="9" fill="#e0559e" />
      <path d="M-4 -8 V8 M2 -9 V9" stroke="#fff" strokeWidth="2.6" />
    </g>
  );
}

/** Jelly under a cell: 1 = light blue sheet, 2 = deeper violet. */
export function JellyArt({ layers }) {
  return (
    <svg viewBox="0 0 100 100">
      <use href={`#jelly-${Math.max(1, Math.min(layers, JELLY.length))}`} />
    </svg>
  );
}

/** Honey over a cell: darker and thicker with more layers. */
export function HoneyArt({ layers }) {
  return (
    <svg viewBox="0 0 100 100">
      <use href={`#honey-${Math.max(1, Math.min(layers, HONEY.length))}`} />
    </svg>
  );
}

export function BubblegumArt() {
  return (
    <svg viewBox="0 0 100 100">
      <use href="#img-bubblegum" />
    </svg>
  );
}

// Meringue swirl, one image per layer count: 1 white, 2 half pink, 3 pink, 4 half cherry, 5 cherry.
function SwirlArt({ layers }) {
  return (
    <svg viewBox="0 0 100 100">
      <use href={`#swirl-${Math.max(1, Math.min(layers, SWIRLS.length))}`} />
    </svg>
  );
}

export function Blocker({ blocker }) {
  if (blocker.kind === 'swirl') {
    return (
      <div className="blocker" title={`${blocker.layers} layer${blocker.layers > 1 ? 's' : ''}`}>
        <SwirlArt layers={blocker.layers} />
      </div>
    );
  }
  if (blocker.kind === 'gum_machine') {
    return (
      <div className="blocker" title="Gum machine: each hit releases a bubblegum">
        <svg viewBox="0 0 100 100">
          <use href="#img-gum-machine" />
        </svg>
      </div>
    );
  }
  return (
    <div className="blocker">
      <svg viewBox="0 0 100 100">
        <rect x="1" y="1" width="98" height="98" rx="18" fill="#17161d" />
        {[34, 25, 16].map((r) => (
          <rect key={r} x={50 - r} y={50 - r} width={r * 2} height={r * 2} rx={r / 2.4} fill="none" stroke="#4a4858" strokeWidth="3" />
        ))}
        <circle cx="50" cy="50" r="6" fill="#f4f4f8" />
      </svg>
    </div>
  );
}

export function SwirlIcon({ size = 28 }) {
  return <GoalIcon kind="swirl" size={size} />;
}

/** Icon for an objective kind: 'swirl', 'jelly' or 'bubblegum'. */
export function GoalIcon({ kind, size = 28 }) {
  return (
    <span className="goal-icon" style={{ width: size, height: size, display: 'inline-block', flex: 'none' }} aria-hidden="true">
      {kind === 'jelly' ? <JellyArt layers={2} /> : kind === 'bubblegum' ? <BubblegumArt /> : <SwirlArt layers={3} />}
    </span>
  );
}
