// The ladder's numbers: where a dan sits, its colour, its name, the next step up.
import { danName, LN_TOP, RICE, type Side } from "../../calc/labels.ts";

export const topOf = (side: Side) => (side === "ln" ? LN_TOP : RICE.length);
/** 0 to 1 along the ladder; a dan's step reaches half a level to each side */
export const along = (dan: number, side: Side) => Math.max(0, Math.min(1, (dan - 0.5) / topOf(side)));

// mint, sky, lilac, pink, red, gold: [level, lightness, chroma, hue]
const RAMP = [[1, 0.86, 0.105, 165], [6, 0.82, 0.1, 228], [10, 0.77, 0.12, 292], [13, 0.78, 0.145, 342], [17, 0.71, 0.165, 380], [20, 0.86, 0.13, 446]];

/** Lightness, chroma and hue as CSS variables, so a stylesheet can dim them */
export function tint(el: HTMLElement | SVGElement, dan: number, side: Side) {
  const [l, c, hue] = ramp(dan, side);
  el.style.setProperty("--l", l.toFixed(3));
  el.style.setProperty("--c", c.toFixed(3));
  el.style.setProperty("--h", hue.toFixed(1));
}
function ramp(dan: number, side: Side) {
  const top = topOf(side);
  const v = Math.max(1, Math.min(20, 1 + ((dan - 1) / (top - 1)) * 19));
  let i = 1;
  while (i < RAMP.length - 1 && v > RAMP[i][0]) i++;
  const a = RAMP[i - 1], b = RAMP[i], t = (v - a[0]) / (b[0] - a[0]);
  return [1, 2, 3].map((k) => a[k] + (b[k] - a[k]) * t);
}

export const fullName = (dan: number, side: Side, names?: string[]) => { const d = danName(dan, side, names); return d.name + d.step; };

/** The next name above this dan and how far it is, or null at the very top */
export function next(dan: number, side: Side): { name: string; away: number; at: number } | null {
  const { level } = danName(dan, side);
  const now = fullName(dan, side);
  for (const off of [-0.3, -0.1, 0.1, 0.3, 0.5]) {
    const at = level + off;
    if (at <= dan) continue;
    const name = fullName(at + 1e-5, side);
    if (name !== now) return { name, at, away: Math.max(0.01, at - dan) };
  }
  return null;
}
