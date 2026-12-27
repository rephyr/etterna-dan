// The accuracy leaderboards: overall, tightest hits, hardest AAAs and grades.
import type { Score } from "../etterna/xml.ts";
import { rate, RICE_SKILLS, type Chart } from "./player.ts";

/** Etterna's own grades, as shares of the most points a chart gives */
export const AAA = 0.997, AAAA = 0.99955, AAAAA = 0.999935;
/** Runs from here up count as clean */
export const CLEAN = 0.99;
const BEST = 20, LEAST = 4;
/** A run on fewer notes can be tight by luck, so it isn't in the tightest ones */
const NOTES = 200;

export interface Top { song: string; rate: number; wife: number; dan: number }
/** All of a player's clean runs, or the ones on charts of one skill */
export interface Part {
  /** Mean dan of the 20 hardest charts with a AAA; null with fewer than 4 */
  dan: number | null;
  /** The hardest AAA the site can rate */
  top: Top | null;
  /** Charts with each grade or better, at any rate; the ones this site doesn't know are in it too */
  aaa: number; aaaa: number; aaaaa?: number;
  /** Difficulty and accuracy together: mean worth of the 20 best clean runs, and the best of them */
  all?: { dan: number | null; top: Top | null };
  /** EtternaOnline's numbers for the tightest runs, one a chart; the server measures these from their replays */
  tight?: number[];
  /** Mean spread of the hits in those runs in ms (unstable rate is ten times this), and how many are measured */
  spread?: { ms: number | null; have: number; need: number };
}
export interface Clean extends Part { /** By skill, as in the dan: jack (chordjack too), tech, speed, stamina */ skills?: Record<string, Part> }

// Etterna's points for a hit (wife3, judge 4), as a share of the most
const erf = (x: number) => { const t = 1 / (1 + 0.3275911 * x); return 1 - (((((1.061405429 * t - 1.453152027) * t) + 1.421413741) * t - 0.284496736) * t + 0.254829592) * t * Math.exp(-x * x); };
const points = (ms: number) => (ms <= 5 ? 1 : ms <= 65 ? erf((65 - ms) / 22.7) : ms <= 180 ? ((ms - 65) * -2.75) / 115 : -2.75);
/** [accuracy, spread]: what hits spread that far around the beat add up to, from loose to tight */
const CURVE = Array.from({ length: 291 }, (_, i): [number, number] => {
  const spread = 60 - i * 0.2;
  let sum = 0, all = 0;
  for (let ms = 0; ms <= 250; ms += 0.5) { const share = Math.exp((-ms * ms) / (2 * spread * spread)) * (ms ? 2 : 1); sum += share * points(ms); all += share; }
  return [sum / all, spread];
});
/** The spread of the hits in ms that gives this accuracy; misses make it wider */
export function spreadOf(wife: number): number {
  if (wife <= CURVE[0][0]) return CURVE[0][1];
  for (let i = 1; i < CURVE.length; i++) {
    const [a1, s1] = CURVE[i], [a0, s0] = CURVE[i - 1];
    if (wife <= a1) return a1 === a0 ? s1 : s0 + ((s1 - s0) * (wife - a0)) / (a1 - a0);
  }
  return CURVE[CURVE.length - 1][1];
}

/**
 * Dans a spread is worth on top of the chart's own: how much easier a chart has to be before the same player hits it that tight.
 * Measured on 9,500 runs of 15 players from 12 to 17 dan. Players stop getting tighter at about 7 ms however easy the chart is, so it stops there.
 */
const WORTH: [number, number][] = [[6.5, 9.9], [7.5, 7.75], [9, 5.9], [11, 4.45], [12.75, 3.25], [14.5, 2.3], [16.7, 1.65], [19.5, 0.85], [23, 0]];
export function worthOf(dan: number, wife: number, notes: number): number {
  const spread = spreadOf(wife) * (1 + 1 / Math.sqrt(2 * Math.max(1, notes))); // less sure on a short chart
  if (spread <= WORTH[0][0]) return dan + WORTH[0][1];
  for (let i = 1; i < WORTH.length; i++) {
    const [s1, w1] = WORTH[i], [s0, w0] = WORTH[i - 1];
    if (spread <= s1) return dan + w0 + ((w1 - w0) * Math.log(spread / s0)) / Math.log(s1 / s0);
  }
  return dan;
}

const charts = (scores: Score[]) => new Set(scores.map((s) => s.chart)).size;
const notesIn = (s: Score) => s.judges.reduce((a, b) => a + b, 0);

/** Each chart's best run by `value`, best first */
function best(runs: { score: Score; dan: number }[], value: (r: { score: Score; dan: number }) => number): { dan: number | null; top: Top | null } {
  const per = new Map<string, { score: Score; dan: number }>();
  for (const r of runs) { const dan = value(r); if (dan > (per.get(r.score.chart)?.dan ?? -Infinity)) per.set(r.score.chart, { score: r.score, dan }); }
  const list = [...per.values()].sort((a, b) => b.dan - a.dan).slice(0, BEST), round = (v: number) => Math.round(v * 100) / 100;
  return {
    dan: list.length < LEAST ? null : round(list.reduce((sum, r) => sum + r.dan, 0) / list.length),
    top: list.length ? { song: list[0].score.song, rate: list[0].score.rate, wife: list[0].score.wife, dan: round(list[0].dan) } : null,
  };
}

/** Every run a part is made from, with the spread of the tightest ones once they are measured */
export const measured = (part: Part, spreads: Map<number, number>): Part => {
  if (!part.tight) return part;
  const { tight, ...rest } = part, ms = tight.flatMap((id) => spreads.get(id) ?? []);
  return { ...rest, spread: { ms: ms.length < LEAST ? null : Math.round((ms.reduce((a, b) => a + b, 0) / ms.length) * 100) / 100, have: ms.length, need: tight.length } };
};
export const allMeasured = ({ skills, ...all }: Clean, spreads: Map<number, number>): Clean =>
  ({ ...measured(all, spreads), ...(skills && { skills: Object.fromEntries(Object.entries(skills).map(([id, p]) => [id, measured(p, spreads)])) }) });
/** The runs whose replays are needed, each once */
export const toMeasure = (c: Clean): number[] => [...new Set([c, ...Object.values(c.skills ?? {})].flatMap((p) => p.tight ?? []))];

/** Dans are of rice charts only */
export function clean(scores: Score[], chart: (key: string) => Chart | undefined): Clean {
  const runs = [...new Map(scores.map((s) => [s.id, s])).values()].filter((s) => s.passed && s.valid && s.wife >= CLEAN);
  const rated = rate(runs, chart).plays.flatMap((p) => (p.dan == null || p.chartDan == null || p.side !== "rc" ? [] : [{ score: p.score, dan: p.chartDan, skills: p.skills }]));
  const skills = RICE_SKILLS.map((id) => { const list = rated.filter((r) => r.skills.includes(id)); return [id, partOf(list.map((r) => r.score), list)]; });
  return { ...partOf(runs, rated), skills: Object.fromEntries(skills) };
}

function partOf(runs: Score[], rated: { score: Score; dan: number }[]): Part {
  const over = (least: number) => runs.filter((s) => s.wife >= least);
  const tight = new Map<string, Score>();
  for (const s of runs) if (s.online && notesIn(s) >= NOTES && s.wife > (tight.get(s.chart)?.wife ?? 0)) tight.set(s.chart, s);
  return {
    ...best(rated.filter((r) => r.score.wife >= AAA), (r) => r.dan),
    aaa: charts(over(AAA)), aaaa: charts(over(AAAA)), aaaaa: charts(over(AAAAA)),
    all: best(rated, (r) => worthOf(r.dan, r.score.wife, notesIn(r.score))),
    tight: [...tight.values()].sort((a, b) => b.wife - a.wife).slice(0, BEST).map((s) => s.online!),
  };
}
