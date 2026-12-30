// Real dan courses on osu!. Passing one is worth at least its dan, by Mania Tracker's rules
// (algorithms/player/dan-courses.ts): its own uploads only, and never with NF or slowed down.
import type { Score } from "../etterna/xml.ts";
import { osuAccuracy } from "./accuracy.ts";
import type { Side } from "./labels.ts";

export interface Course { name: string; dan: number }

const REFORM = [[2259503], [2259504], [2259505], [2259506], [2259507], [2588623, 2259540], [2259541], [2259542], [2259543], [2259539],
  [2259544], [2259545], [2259548], [2259546], [2259547], [2738788, 4123991, 5236209, 4777121], [2738787]];
const REFORM_NAMES = ["1st", "2nd", "3rd", "4th", "5th", "6th", "7th", "8th", "9th", "10th", "Alpha", "Beta", "Gamma", "Delta", "Epsilon", "Zeta", "Eta"];
/** LN 17 is Kyukyoku since 29 December 2026 */
const LN = [1862813, 1862814, 1862815, 1862816, 1862832, 1862833, 1862834, 1862842, 1862843, 1862841, 1862874, 1862875, 1862876, 2332319, 2332320, 4767800, 6062693];

const COURSES = new Map<number, { side: Side; level: number; name: string }>([
  ...REFORM.flatMap((ids, i) => ids.map((id) => [id, { side: "rc" as const, level: i + 1, name: `REFORM ${REFORM_NAMES[i]}` }] as const)),
  ...LN.map((id, i) => [id, { side: "ln" as const, level: i + 1, name: `4K LN Dan ${i + 1}` }] as const),
]);

const line = (points: number[][], x: number) => {
  for (let i = 1; i < points.length; i++) {
    const [x1, y1] = points[i], [x0, y0] = points[i - 1];
    if (x <= x1) return y0 + ((y1 - y0) * (x - x0)) / (x1 - x0);
  }
  return points[points.length - 1][1];
};

/** What the accuracy adds to the course's level; null is no pass */
export function courseOffset(accuracy: number, side: Side): number | null {
  const over = accuracy - (side === "ln" ? 0.97 : 0.96);
  if (over >= -1e-9) return line([[0, 0], [0.015, 0.11], [0.02, 0.31], [0.035, 0.45]], Math.max(0, over));
  if (side === "ln" || over < -0.02 - 1e-9) return null;
  return line([[0, -0.26], [0.5, -0.29], [1, -0.5]], Math.min(1, -over / 0.02));
}

export const courseOf = (s: Score) => { const m = /^osu(\d+)$/.exec(s.chart); return m ? COURSES.get(Number(m[1])) : undefined; };

/** The course a play passes and the dan that is worth */
export function coursePass(s: Score): (Course & { side: Side }) | null {
  const c = courseOf(s);
  if (!c || !s.osu || !s.passed || !s.valid || s.nofail || s.rate < 100) return null;
  const a = osuAccuracy(s.judges);
  const offset = courseOffset(c.side === "ln" ? a.v2 : a.stable, c.side);
  return offset == null ? null : { side: c.side, name: c.name, dan: Math.round((c.level + offset) * 100) / 100 };
}

/** The best course passed on one side, up to a day when one is given */
export const bestCourse = (scores: Score[], side: Side, until = "9999"): Course | undefined =>
  scores.flatMap((s) => (s.when.slice(0, 10) <= until ? coursePass(s) ?? [] : [])).filter((c) => c.side === side).sort((a, b) => b.dan - a.dan)[0];
