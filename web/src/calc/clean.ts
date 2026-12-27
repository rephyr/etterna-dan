// The accuracy leaderboard: a dan for how hard and how clean a player's runs are, the spread of their hits, and grades.
import type { Score } from "../etterna/xml.ts";
import { countOver } from "./labels.ts";
import { rate, RICE_SKILLS, type Chart, type Play, type Result, type Skill } from "./player.ts";

/** Etterna's own grades, as shares of the most points a chart gives */
export const AAA = 0.997, AAAA = 0.99955, AAAAA = 0.999935;
/** Runs from here up count as clean */
export const CLEAN = 0.99;
const BEST = 20, LEAST = 4;
/** A run on fewer notes can be tight by luck, so it isn't in the tightest ones */
const NOTES = 200;

export interface Clean {
  /** Difficulty and accuracy together: mean worth of the 20 best clean runs, one a chart; null with fewer than 4 */
  dan: number | null;
  /** The same for jack, tech, speed and stamina charts alone, and last the pure accuracy of the 20 most accurate charts */
  skills: (number | null)[];
  /** How many of those 20 are worth a higher dan than their mean */
  over?: number;
  /** The run worth the most */
  top: { song: string; rate: number; wife: number; dan: number } | null;
  /** Charts with each grade or better, at any rate; the ones this site doesn't know are in it too */
  aaa: number; aaaa: number; aaaaa: number;
  /** EtternaOnline's numbers for the most accurate runs, one a chart; the server measures these from their replays */
  tight?: number[];
  /** Mean spread of the hits in those runs in ms (unstable rate is ten times this), and how many are measured */
  spread?: { ms: number | null; have: number; need: number };
}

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

/**
 * The dan of an accuracy alone, however hard the chart: AAA is 5, AAAA 12 and AAAAA 19. The grades are the same factor apart
 * in what is missing from 100%, so it goes evenly between them. 99% comes to about 1. The top is where Justice is, whose 20 best are all over 99.994%.
 */
export const pureOf = (wife: number) => Math.min(20.5, Math.max(1, 5 + (7 * Math.log((1 - AAA) / Math.max(1e-9, 1 - wife))) / Math.log((1 - AAA) / (1 - AAAA))));

const charts = (scores: Score[]) => new Set(scores.map((s) => s.chart)).size;
const notesIn = (s: Score) => s.judges.reduce((a, b) => a + b, 0);

/** The 20 best of these on different charts, best first */
function best(runs: { score: Score; dan: number }[]) {
  const per = new Map<string, { score: Score; dan: number }>();
  for (const r of runs) if (r.dan > (per.get(r.score.chart)?.dan ?? -Infinity)) per.set(r.score.chart, r);
  return [...per.values()].sort((a, b) => b.dan - a.dan).slice(0, BEST);
}
const round = (v: number) => Math.round(v * 100) / 100;
const mean = (list: { dan: number }[]) => (list.length < LEAST ? null : round(list.reduce((sum, r) => sum + r.dan, 0) / list.length));

/** With the spread of the most accurate runs instead of their numbers, as far as they are measured */
export function measured({ tight, ...rest }: Clean, spreads: Map<number, number>): Clean {
  if (!tight) return rest;
  const ms = tight.flatMap((id) => spreads.get(id) ?? []);
  return { ...rest, spread: { ms: ms.length < LEAST ? null : round(ms.reduce((a, b) => a + b, 0) / ms.length), have: ms.length, need: tight.length } };
}

/** Dans are of rice charts only */
export function clean(scores: Score[], chart: (key: string) => Chart | undefined): Clean {
  const runs = [...new Map(scores.map((s) => [s.id, s])).values()].filter((s) => s.passed && s.valid && s.wife >= CLEAN);
  const rated = rate(runs, chart).plays.flatMap((p) => (p.dan == null || p.chartDan == null || p.side !== "rc" ? [] : [{ score: p.score, skills: p.skills, dan: worthOf(p.chartDan, p.score.wife, notesIn(p.score)) }]));
  const over = (least: number) => charts(runs.filter((s) => s.wife >= least));
  const tight = new Map<string, Score>();
  for (const s of runs) if (s.online && notesIn(s) >= NOTES && s.wife > (tight.get(s.chart)?.wife ?? 0)) tight.set(s.chart, s);
  const all = best(rated), top = all[0];
  return {
    dan: mean(all),
    skills: [...RICE_SKILLS.map((id) => mean(best(rated.filter((r) => r.skills.includes(id))))), mean(best(rated.filter((r) => notesIn(r.score) >= NOTES).map((r) => ({ ...r, dan: pureOf(r.score.wife) }))))],
    over: countOver(all.map((r) => r.dan), mean(all)),
    top: top ? { song: top.score.song, rate: top.score.rate, wife: top.score.wife, dan: round(top.dan) } : null,
    aaa: over(AAA), aaaa: over(AAAA), aaaaa: over(AAAAA),
    tight: [...tight.values()].sort((a, b) => b.wife - a.wife).slice(0, BEST).map((s) => s.online!),
  };
}

/** The accuracy dan with every run it is made from, in the shape of a dan, for the player's own page. The numbers are the same as `clean`'s. */
export function cleanResult(scores: Score[], chart: (key: string) => Chart | undefined): Result {
  const runs = [...new Map(scores.map((s) => [s.id, s])).values()].filter((s) => s.wife >= CLEAN);
  const { plays, ln, unknown } = rate(runs, chart);
  const per = new Map<string, Play>();
  const mine = plays.filter((p) => p.side !== "ln");
  for (const p of mine) {
    if (p.dan == null || p.chartDan == null) continue;
    p.dan = worthOf(p.chartDan, p.score.wife, notesIn(p.score));
    const other = per.get(p.score.chart);
    if (other && other.dan! >= p.dan) { p.status = "repeat"; continue; }
    if (other) other.status = "repeat";
    p.status = "outside";
    per.set(p.score.chart, p);
  }
  const list = [...per.values()].sort((a, b) => b.dan! - a.dan!);
  const of = (all: Play[]) => { const top = all.slice(0, BEST); return { top, dan: mean(top as { dan: number }[]) }; };
  const skills = RICE_SKILLS.map((id): Skill => {
    const { top, dan } = of(list.filter((p) => p.skills.includes(id)));
    return { id, dan, have: top.length, need: BEST, floor: top.length < BEST ? null : top[top.length - 1].dan };
  });
  // the most accurate run on a chart isn't always the one worth the most
  const tight = new Map<string, Play>();
  for (const p of mine) if (p.dan != null && notesIn(p.score) >= NOTES && p.score.wife > (tight.get(p.score.chart)?.score.wife ?? 0)) tight.set(p.score.chart, p);
  for (const p of tight.values()) p.pure = pureOf(p.score.wife);
  const pure = [...tight.values()].map((p) => p.pure!).sort((a, b) => b - a).slice(0, BEST);
  skills.push({ id: "pure", dan: mean(pure.map((dan) => ({ dan }))), have: pure.length, need: BEST, floor: pure.length < BEST ? null : pure[BEST - 1] });
  const all = of(list);
  for (const p of all.top) p.status = "counts";
  const over = (least: number) => charts(runs.filter((s) => s.passed && s.valid && s.wife >= least));
  return { plays: mine, rice: { side: "rc", dan: all.dan, skills }, ln: { ...ln, dan: null }, unknown, grades: { aaa: over(AAA), aaaa: over(AAAA), aaaaa: over(AAAAA) } };
}
