export type Side = "rc" | "ln";
export const RICE = ["1", "2", "3", "4", "5", "6", "7", "8", "9", "10", "Alpha", "Beta", "Gamma", "Delta", "Epsilon", "Zeta", "Eta", "Theta", "Iota", "Kappa"];
export const LN_TOP = 17;
/** Names of the accuracy dans: the same for now, their own ones go here */
export const ACCURACY = RICE;

/** How many of the plays that make a dan are worth a higher one: a Gamma's Deltas */
export const countOver = (plays: number[], dan: number | null) => (dan == null ? 0 : plays.filter((d) => danName(d, "rc").level > danName(dan, "rc").level).length);

/** Pure accuracy has a tier above Kappa, for players whose best runs average AAAAA. Named after the one who does it. */
export const JUSTICE = 21;
export const PURE = [...RICE, "Justice"];

export interface DanName { level: number; name: string; /** "--", "-", "", "+" or "++" */ step: string }

/** 12.85 is Gamma-: the nearest level, and how far from its middle */
export function danName(dan: number, side: Side, names = RICE): DanName {
  const level = Math.max(1, Math.min(side === "ln" ? LN_TOP : names.length, Math.round(dan)));
  const off = Math.round((dan - level) * 1e6) / 1e6;
  const step = level === JUSTICE ? "" : off < -0.3 ? "--" : off < -0.1 ? "-" : off < 0.1 ? "" : off < 0.3 ? "+" : "++";
  return { level, step, name: side === "ln" ? `LN ${level}` : names[level - 1] };
}
