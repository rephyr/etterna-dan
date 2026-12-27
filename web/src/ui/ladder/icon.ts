// The dan icons: a dark shape with a bright edge. The shape changes at 6, Alpha and Zeta.
import { danName, JUSTICE, type Side } from "../../calc/labels.ts";
import { s } from "./dom.ts";
import { GLYPHS } from "./glyphs.ts";
import { tint } from "./scale.ts";

const GREEK = [..."αβγδεζηθικ"];
const corners = (n: number, r: number) => Array.from({ length: n }, (_, i) => { const a = ((i / n) * 2 - 0.5) * Math.PI; return [50 + r * Math.cos(a), 50 + r * Math.sin(a)].map((v) => v.toFixed(1)); });
const points = (n: number, r: number) => corners(n, r).map((c) => c.join()).join(" ");

let made = 0;
/** The tier over Kappa: a star with every dan's colour in its edge */
function justiceIcon(small: boolean): SVGElement {
  const svg = s("svg", { viewBox: "0 0 100 100", class: small ? "icon small justice" : "icon justice", "aria-hidden": "true" });
  const id = `justice-${made++}`, edge = small ? 7 : 4.5;
  const colours = s("linearGradient", { id, x1: 0, y1: 0, x2: 1, y2: 1 });
  [1, 6, 10, 13, 16, 18].forEach((dan, i, all) => { const stop = s("stop", { offset: i / (all.length - 1) }); tint(stop, dan, "rc"); colours.append(stop); });
  const star = Array.from({ length: 16 }, (_, i) => corners(16, i % 2 ? 37 : 49 - edge / 2)[i].join()).join(" ");
  svg.append(colours, s("polygon", { points: star, class: "plate", "stroke-width": edge, style: `stroke:url(#${id})` }));
  if (!small) svg.append(s("polygon", { points: points(8, 31), class: "inner", style: `stroke:url(#${id})` }));
  svg.append(s("path", { d: GLYPHS.J, class: "glyph", transform: `translate(50 50) scale(${small ? 0.46 : 0.34})` }));
  return svg;
}

/** `small` is for beside text: a thicker edge, a bigger letter and no fine lines */
export function danIcon(dan: number, side: Side, small = false, names?: string[]): SVGElement {
  const { level } = danName(dan, side, names);
  if (level === JUSTICE) return justiceIcon(small);
  const tier = Math.min(3, Math.floor((level - 1) / 5)), n = [4, 6, 8, 10][tier];
  const glyph = side === "rc" && level > 10 ? GREEK[level - 11] : String(level);
  const svg = s("svg", { viewBox: "0 0 100 100", class: small ? "icon small" : "icon", "aria-hidden": "true" });
  tint(svg, level, side);
  const edge = small ? 7 : 4.5;
  svg.append(s("polygon", { points: points(n, 48 - edge / 2), class: "plate", "stroke-width": edge }));
  if (!small && tier >= 2) svg.append(s("polygon", { points: points(n, 36), class: "inner" }));
  if (!small && tier === 3) for (const [cx, cy] of corners(n, 45)) svg.append(s("circle", { cx, cy, r: 4, class: "stud" }));
  const size = (small ? [0.42, 0.52, 0.56, 0.56] : [0.32, 0.4, 0.38, 0.36])[tier];
  svg.append(s("path", { d: GLYPHS[glyph], class: "glyph", transform: `translate(50 50) scale(${size})` }));
  return svg;
}
