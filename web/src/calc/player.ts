// A player's dan from their plays, by Mania Tracker's rules (algorithms/player/
// dan-clears.ts and dan-credit.ts): a pass credits the chart's dan, more or less
// of it by accuracy, and each skill is the mean of its 20 best charts.

import type { Score } from "../etterna/xml.ts";
import { accuracyFromJudges, type OsuAccuracy } from "./accuracy.ts";
import { bestCourse, type Course } from "./courses.ts";
import { countOver, type Side } from "./labels.ts";

export interface ChartRate { dan: number | null; side: Side; tiles: string[]; vibro: boolean; vibroShare: number; /** The other half of a rice and LN hybrid, where it counts too */ other?: { dan: number; tiles: string[] } }
export interface Chart { notes: number; eligible: boolean; /** The same for every upload and rate edit of a chart */ print?: string; /** By `codeOf` */ at(code: number): ChartRate | null }
/** The rate a play's chart is rated at, in percent, and 1000 more with HR */
export const codeOf = (s: Pick<Score, "rate" | "hr">) => s.rate + (s.hr ? 1000 : 0);

export const RICE_SKILLS = ["jack", "tech", "speed", "stamina"];
export const LN_SKILLS = ["lnhybrid", "lntechnical", "lnwalls", "lnspeed"];

/** Why a play does or doesn't move the dan */
export type Status =
  | "counts"        // one of the best 20 of a skill
  | "outside"       // credited, but 20 better ones exist
  | "repeat"        // another play of the same chart credits more
  | "low"           // accuracy more than 5 points (rice) or 6 (LN) under the bar
  | "failed" | "unfinished" | "invalid"
  | "vibro" | "rate" | "unrated" | "unknown";

export interface Play {
  score: Score; status: Status;
  side: Side | null;
  /** Skills it files under, main one first */
  skills: string[];
  chartDan: number | null;
  /** The dan this play is worth */
  dan: number | null;
  /** On an accuracy page: its worth in each skill, and the skills it counts in */
  per?: Record<string, number>; fills?: string[];
  /** osu! accuracy at OD 8, 0 to 1 */
  osu: number;
  /** By both of osu!'s ways to count */
  accuracy?: OsuAccuracy;
  /** Accuracy a full clear needs, in the same measure; null on an accuracy page for a run too far under a AAA */
  bar: number | null;
  /** osu! accuracy comes from the replay, not from the judgement counts */
  exact: boolean;
  /** This is the other half of a hybrid, whose play is in the list as well */
  second?: boolean;
}
export interface Skill { id: string; dan: number | null; have: number; need: number; /** The least of the counted plays: a play worth more raises the skill */ floor: number | null }
export interface Ladder { side: Side; dan: number | null; skills: Skill[]; /** The passed course that sets the dan, when it is over the average */ course?: Course }
/** Plays that count and are worth a higher dan than the player's own, one a chart */
export const playsOver = (r: Result) => countOver(r.accuracy ? r.rice.skills.flatMap((s) => s.dan ?? []) : r.plays.filter((p) => p.status === "counts" && p.side === "rc" && p.dan != null).map((p) => p.dan!), r.rice.dan);

export interface Result { plays: Play[]; rice: Ladder; ln: Ladder; unknown: Score[]; /** Set when the dans are for accuracy */ accuracy?: boolean }

const WINDOW = 20, QUORUM = 4;

const line = (points: number[][], x: number) => {
  if (x <= points[0][0]) return points[0][1];
  for (let i = 1; i < points.length; i++) {
    const [x1, y1] = points[i], [x0, y0] = points[i - 1];
    if (x <= x1) return y0 + ((y1 - y0) * (x - x0)) / (x1 - x0);
  }
  return points[points.length - 1][1];
};

export const barFor = (side: Side) => (side === "ln" ? 0.97 : 0.96);

/** What accuracy adds to a chart's dan; `null` is too low to count */
export function creditOffset(accuracy: number, side: Side, jack: boolean): number | null {
  const over = accuracy - barFor(side);
  const window = side === "ln" ? 0.06 : 0.05;
  if (over < -window - 1e-9) return null;
  if (over < -1e-9) {
    const s = Math.min(1, -over / window);
    return side === "ln"
      ? line([[0, 0], [1 / 6, -0.5075], [4 / 6, -1.25], [5 / 6, -1.5], [1, -1.75]], s)
      : line([[0, 0], [0.2, -0.5075], [0.8, -1.25], [1, -1.5]], s);
  }
  if (side === "ln") return line([[0, 0], [0.01, 0], [0.015, 0.15], [0.02, 0.3], [0.025, 0.5], [0.027, 0.7]], over);
  return line([[0, 0], [0.25, 0], [0.675, 0.2], [0.75, 0.7], [0.875, 1.1], [1, 1.5]], Math.min(1, over / 0.04)) * (jack ? 0.5 : 1);
}

function judge(score: Score, chart: Chart | undefined, exact: OsuAccuracy | undefined): Play {
  const acc = exact ?? accuracyFromJudges(score.judges);
  const play: Play = { score, status: "unknown", side: null, skills: [], chartDan: null, dan: null, osu: acc.stable, bar: null, exact: !!exact, accuracy: acc };
  const is = (status: Status) => Object.assign(play, { status });
  if (!score.passed) return is("failed");
  if (!score.valid) return is("invalid");
  if (!chart) return play;
  const hits = score.judges.reduce((a, b) => a + b, 0);
  if (hits < chart.notes * 0.97) return is("unfinished");
  const at = chart.at(codeOf(score));
  if (!at) return is("rate");
  if (at.dan == null) return is("unrated");
  play.side = at.side;
  play.skills = at.tiles;
  play.chartDan = Math.max(0.5, at.dan);
  play.bar = barFor(at.side);
  if (at.side === "ln") play.osu = acc.v2;
  if (at.vibro || !chart.eligible) return is("vibro");
  const accuracy = at.vibroShare > 0 ? Math.max(0, 1 - (1 - play.osu) / (1 - at.vibroShare)) : play.osu;
  const offset = creditOffset(accuracy, at.side, at.tiles[0] === "jack");
  if (offset == null) return is("low");
  play.dan = Math.max(0.5, play.chartDan + offset);
  if (at.side === "ln") play.dan = Math.min(17.5, play.dan);
  return is("outside");
}

/** A hybrid's play on its other side; null when it isn't worth anything there */
function secondHalf(first: Play, chart: Chart | undefined): Play | null {
  const at = first.side && first.status !== "vibro" ? chart?.at(codeOf(first.score)) : null;
  if (!at?.other || at.vibroShare > 0) return null;
  const side: Side = at.side === "ln" ? "rc" : "ln", acc = first.accuracy!;
  const osu = side === "ln" ? acc.v2 : acc.stable, chartDan = Math.max(0.5, at.other.dan);
  const offset = creditOffset(osu, side, at.other.tiles[0] === "jack");
  if (offset == null) return null;
  const dan = Math.max(0.5, chartDan + offset);
  // Mania Tracker leaves a second skill of speed out here
  const skills = at.other.tiles.filter((id, i) => i === 0 || id !== "speed");
  return { ...first, status: "outside", side, skills, chartDan, dan: side === "ln" ? Math.min(17.5, dan) : dan, osu, bar: barFor(side), second: true };
}

const mean = (v: number[]) => v.reduce((a, b) => a + b, 0) / v.length;

/** Mean of the best 20, leaving out strays far under the top five */
function average(best: Play[]): { dan: number | null; counted: Play[] } {
  if (best.length < QUORUM) return { dan: null, counted: best };
  const window = best.slice(0, WINDOW);
  const cut = mean(window.slice(0, 5).map((p) => p.dan!)) - 5;
  while (window.length > QUORUM && window[window.length - 1].dan! < cut) window.pop();
  return { dan: Math.round(mean(window.map((p) => p.dan!)) * 100) / 100, counted: window };
}

function ladder(side: Side, clears: Play[], course?: Course): Ladder {
  const skills = (side === "ln" ? LN_SKILLS : RICE_SKILLS).map((id): Skill => {
    const list = clears.filter((p) => p.skills.includes(id));
    // on rice the second skill of a play adds to the mean but can't open a skill
    const main = side === "ln" ? list : list.filter((p) => p.skills[0] === id);
    const { dan, counted } = average(list);
    for (const p of counted) p.status = "counts";
    const open = main.length >= QUORUM;
    return { id, dan: open ? dan : null, have: Math.min(WINDOW, main.length), need: WINDOW, floor: open && counted.length >= WINDOW ? counted[counted.length - 1].dan : null };
  });
  const all = average(clears);
  if (side === "ln") for (const p of all.counted) p.status = "counts";
  const rated = skills.flatMap((s) => (s.dan == null ? [] : [s.dan]));
  const dan = side === "rc" && rated.length >= 2 ? Math.round(mean(rated) * 100) / 100 : all.dan;
  return course && course.dan > (dan ?? 0) + 0.005 ? { side, skills, dan: course.dan, course } : { side, skills, dan };
}

export function rate(scores: Score[], chart: (key: string) => Chart | undefined, exact: Map<string, OsuAccuracy> = new Map(), /** Charts that are really another one, so both count once */ same: Map<string, string> = new Map()): Result {
  const plays = scores.map((s) => judge(s, chart(s.chart), exact.get(s.id)));
  const seconds = plays.flatMap((p) => secondHalf(p, chart(p.score.chart)) ?? []);
  // every upload and rate of a chart is one chart
  const one = (key: string) => { const k = same.get(key) ?? key; return chart(k)?.print || k; };
  const best = new Map<string, Play>();
  for (const p of [...plays, ...seconds]) {
    if (p.dan == null) continue;
    const slot = `${p.side}${one(p.score.chart)}`;
    const other = best.get(slot);
    if (!other || p.dan > other.dan!) {
      if (other) other.status = "repeat";
      best.set(slot, p);
    } else p.status = "repeat";
  }
  const clears = [...best.values()].sort((a, b) => b.dan! - a.dan!);
  return {
    plays: [...plays, ...seconds.filter((p) => p.status !== "repeat")],
    rice: ladder("rc", clears.filter((p) => p.side === "rc"), bestCourse(scores, "rc")),
    ln: ladder("ln", clears.filter((p) => p.side === "ln"), bestCourse(scores, "ln")),
    unknown: plays.filter((p) => p.status === "unknown").map((p) => p.score),
  };
}

export interface Day { date: string; /** Mean worth of the day's best 3 rice plays */ level: number; /** Rice dan after the day */ dan: number | null; plays: number }

/** The dan through time, one entry per day with at least 3 credited rice plays */
export function history(result: Result): Day[] {
  const days = new Map<string, Play[]>();
  for (const p of result.plays) {
    if (p.dan == null || p.side !== "rc" || !p.score.when) continue;
    const day = p.score.when.slice(0, 10);
    days.set(day, [...(days.get(day) ?? []), p]);
  }
  const best = new Map<string, Play>(), scores = result.plays.map((p) => p.score);
  const out: Day[] = [];
  for (const date of [...days.keys()].sort()) {
    const list = days.get(date)!;
    for (const p of list) if (p.dan! > (best.get(p.score.chart)?.dan ?? -1)) best.set(p.score.chart, p);
    if (list.length < 3) continue;
    const clears = [...best.values()].map((p) => ({ ...p })).sort((a, b) => b.dan! - a.dan!);
    const top = list.map((p) => p.dan!).sort((a, b) => b - a).slice(0, 3);
    out.push({ date, level: Math.round(mean(top) * 100) / 100, dan: ladder("rc", clears, bestCourse(scores, "rc", date)).dan, plays: list.length });
  }
  return out;
}
