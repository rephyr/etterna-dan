// Accuracy: how hard a player's AAAs are and how tight, in Etterna's own skillsets, and pure accuracy.
import type { Score } from "../etterna/xml.ts";
import { countOver } from "./labels.ts";
import { rate, type Chart, type Play, type Result, type Skill } from "./player.ts";

/** Etterna's own grades, as shares of the most points a chart gives */
export const AAA = 0.997, AAAA = 0.99955, AAAAA = 0.999935;
/** Etterna's skillsets, in the order `Score.sets` has them */
export const SETS = ["stream", "jumpstream", "handstream", "stam", "jackspeed", "chordjack", "technical"];
/** The skillsets of jack charts. Etterna gives those a high Technical and Jumpstream too, so the site's own jack tag decides where a chart belongs; stamina is for both. */
const JACKS = ["jackspeed", "chordjack"];
/** What an accuracy dan is the average of */
export const ACC_SKILLS = [...SETS, "pure"];
/** Accuracy under this is worth nothing on nearly any chart, so those scores aren't asked for */
export const ASKED = 0.985;
const BEST = 20, LEAST = 4;

/** A player's accuracy on the leaderboard */
export interface Clean {
  /** The average of all the skills; one that is missing is 0 */
  dan: number | null;
  /** In the order of ACC_SKILLS: mean worth of the 20 best runs in each; null with fewer than 4 */
  skills: (number | null)[];
  /** How many skills are a higher dan than the average */
  over?: number;
  /** EtternaOnline's numbers for the runs in pure accuracy; the server measures these from their replays */
  tight?: number[];
  /** Mean spread of the hits in those runs in ms (unstable rate is ten times this), and how many are measured */
  spread?: { ms: number | null; have: number; need: number };
}

/** With the spread of the most accurate runs instead of their numbers, as far as they are measured */
export function measured({ tight, ...rest }: Clean, spreads: Map<number, number>): Clean {
  if (!tight) return rest;
  const ms = tight.flatMap((id) => spreads.get(id) ?? []);
  return { ...rest, spread: { ms: ms.length < LEAST ? null : mean(ms), have: ms.length, need: tight.length } };
}

// Etterna's points for a hit (wife3, judge 4), as a share of the most
const erf = (x: number) => { const t = 1 / (1 + 0.3275911 * x); return 1 - (((((1.061405429 * t - 1.453152027) * t) + 1.421413741) * t - 0.284496736) * t + 0.254829592) * t * Math.exp(-x * x); };
const points = (ms: number) => (ms <= 5 ? 1 : ms <= 65 ? erf((65 - ms) / 22.7) : ms <= 180 ? ((ms - 65) * -2.75) / 115 : -2.75);
/** [accuracy, spread]: what hits spread that far around the beat add up to, from loose to tight */
const CURVE = Array.from({ length: 298 }, (_, i): [number, number] => {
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
 * What a run's accuracy is worth over a AAA: exponential, each ms tighter is worth 31% more than the ms before it, with no
 * end to it. From 20 to 19 ms is next to nothing, from 6 to 4 ms is 8 dans. A short chart says less, so it counts for less, little by little.
 */
const curve = (times: number, per: number) => (wife: number, notes: number) => {
  const spread = spreadOf(wife - 5e-7) * (1 + 1 / Math.sqrt(2 * Math.max(1, notes))); // EtternaOnline rounds to 0.0001%
  return times * (Math.exp(-spread / per) - Math.exp(-12.75 / per)) * (1 - Math.exp(-notes / 100));
};
const gain = curve(54.7, 3.68);
/** Pure accuracy grows more evenly, 10% more each ms, so AAAA is a Beta and not a 9 */
const pureGain = curve(43.57, 10.94);
/** What a run under a AAA loses: next to nothing at 99.69%, 1.2 dans at 99.5%, 6 at 99%, and soon everything */
const loss = (wife: number) => Math.exp(Math.max(0, spreadOf(wife) - 12.75) / 2) - 1;
/** A run's worth: the chart's dan, and what the accuracy adds. It fits how much easier a chart has to be before the same player hits it that tight, on 9,500 runs of 15 players down to 6.5 ms. */
export const worthOf = (dan: number, wife: number, notes: number) => dan + 3.25 + 0.877 * gain(wife, notes) - loss(wife);
/** The dan of an accuracy alone, however hard the chart: AAA is 4, AAAA Beta, and Kappa ends at AAAAA, where Justice begins */
export const pureOf = (wife: number, notes = Infinity) => 4 + pureGain(wife, notes) - loss(wife);

const notesIn = (s: Score) => s.judges.reduce((a, b) => a + b, 0);
const round = (v: number) => Math.round(v * 100) / 100;
const mean = (list: number[]) => round(list.reduce((a, b) => a + b, 0) / list.length);

/** How much of each skillset a chart has, from 0 to 1 for the one it has most of: jack charts have the jack ones, the others the rest */
function shares(sets: number[], jack: boolean): number[] {
  const mine = SETS.map((id, i) => (id === "stam" || JACKS.includes(id) === jack ? sets[i] : 0)), most = Math.max(...mine, 0.01);
  return mine.map((v) => v / most);
}

/** The normal dan in Etterna's skillsets, in the order of SETS: mean of the 20 best charts in each, null with fewer than 4 */
export function setDans(r: Result): (number | null)[] {
  const plays = r.plays.filter((p) => p.dan != null && p.side === "rc" && p.status !== "repeat" && p.score.sets).map((p) => ({ dan: p.dan!, share: shares(p.score.sets!, p.skills[0] === "jack") }));
  return SETS.map((_, i) => {
    const top = plays.map((p) => p.dan * p.share[i]).filter((v) => v > 0).sort((a, b) => b - a).slice(0, BEST);
    return top.length < LEAST ? null : mean(top);
  });
}

/** The accuracy dan with every run it is made from, in the shape of a dan, for the player's own page */
export function cleanResult(scores: Score[], chart: (key: string) => Chart | undefined): Result {
  const runs = [...new Map(scores.map((s) => [s.id, s])).values()].filter((s) => s.wife >= ASKED && s.sets);
  const { plays, ln, unknown } = rate(runs, chart);
  const mine = plays.filter((p) => p.side !== "ln");
  for (const p of mine) {
    if (p.dan == null || p.chartDan == null) continue;
    const { sets, wife } = p.score, notes = notesIn(p.score), jack = p.skills[0] === "jack";
    const worth = worthOf(p.chartDan, wife, notes);
    if (worth <= 0) { p.status = "low"; p.dan = null; p.bar = null; continue; }
    p.status = "outside";
    p.dan = worth;
    // a run counts in the skillsets of its kind of chart, by how much of each the chart has
    const share = shares(sets!, jack);
    p.per = Object.fromEntries(SETS.map((id, i) => [id, worth * share[i]]));
    p.per.pure = Math.max(0, pureOf(wife, notes));
    const named = jack ? share.map((v, i) => (JACKS.includes(SETS[i]) ? v : 0)) : share;
    p.skills = [SETS[named.indexOf(Math.max(...named))]];
  }
  const rated = mine.filter((p) => p.per);
  const skills = ACC_SKILLS.map((id): Skill => {
    // every play counts, also more than one of the same chart
    const top = rated.filter((p) => p.per![id] > 0).sort((a, b) => b.per![id] - a.per![id]).slice(0, BEST);
    if (top.length >= LEAST) for (const p of top) { p.status = "counts"; (p.fills ??= []).push(id); }
    return { id, dan: top.length < LEAST ? null : mean(top.map((p) => p.per![id])), have: top.length, need: BEST, floor: top.length < BEST ? null : top[BEST - 1].per![id] };
  });
  // a skill with too few runs is 0, so leaving one out never helps
  const dan = skills.some((s) => s.dan != null) ? mean(skills.map((s) => s.dan ?? 0)) : null;
  return { plays: mine, rice: { side: "rc", dan, skills }, ln: { ...ln, dan: null }, unknown, accuracy: true };
}

/** The same, as the leaderboard keeps it */
export function clean(scores: Score[], chart: (key: string) => Chart | undefined): Clean {
  const { plays, rice: { dan, skills } } = cleanResult(scores, chart);
  const dans = skills.map((s) => s.dan);
  return { dan, skills: dans, over: countOver(dans.flatMap((d) => d ?? []), dan),
    tight: plays.filter((p) => p.fills?.includes("pure") && p.score.online).sort((a, b) => b.per!.pure - a.per!.pure).map((p) => p.score.online!) };
}
