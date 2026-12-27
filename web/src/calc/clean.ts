// The accuracy dan: how hard the charts are that a player has AAAs on.
import type { Score } from "../etterna/xml.ts";
import { rate, type Chart } from "./player.ts";

/** Etterna's own grades, as shares of the most points a chart gives */
export const AAA = 0.997, AAAA = 0.99955;
const BEST = 20, LEAST = 4;

export interface Clean {
  /** Mean dan of the 20 hardest charts with a AAA; null with fewer than 4 */
  dan: number | null;
  /** Charts with a AAA, and with a AAAA, at any rate; the ones this site doesn't know are in it too */
  aaa: number; aaaa: number;
  /** The hardest AAA the site can rate */
  top: { song: string; rate: number; wife: number; dan: number } | null;
}

const charts = (scores: Score[]) => new Set(scores.map((s) => s.chart)).size;

/** Rice only. A chart is worth its own dan: the bar is the AAA, so accuracy adds nothing on top. */
export function clean(scores: Score[], chart: (key: string) => Chart | undefined): Clean {
  const aaa = scores.filter((s) => s.passed && s.valid && s.wife >= AAA);
  const best = new Map<string, { score: Score; dan: number }>();
  for (const p of rate(aaa, chart).plays) {
    if (p.dan == null || p.chartDan == null || p.side !== "rc") continue;
    if (p.chartDan > (best.get(p.score.chart)?.dan ?? 0)) best.set(p.score.chart, { score: p.score, dan: p.chartDan });
  }
  const hard = [...best.values()].sort((a, b) => b.dan - a.dan).slice(0, BEST);
  return {
    dan: hard.length < LEAST ? null : Math.round((hard.reduce((sum, p) => sum + p.dan, 0) / hard.length) * 100) / 100,
    aaa: charts(aaa), aaaa: charts(aaa.filter((s) => s.wife >= AAAA)),
    top: hard.length ? { song: hard[0].score.song, rate: hard[0].score.rate, wife: hard[0].score.wife, dan: hard[0].dan } : null,
  };
}
