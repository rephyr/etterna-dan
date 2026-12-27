// One player's Etterna, osu! and Quaver plays together.
import type { Score } from "../etterna/xml.ts";
import { osuAccuracy, type OsuAccuracy } from "./accuracy.ts";
import { rate, type Chart, type Result } from "./player.ts";

/** The song's name without case, spaces, signs and "(TV Size)"-like endings */
const bare = (s: string) => s.toLowerCase().normalize("NFKC").replace(/\s*[([][^)\]]*[)\]]\s*$/, "").replace(/[^\p{L}\p{N}]/gu, "");

/**
 * osu! charts that are also among the Etterna ones, so that a chart played in both games counts once:
 * the same song name, note counts within 5% and dans within 0.4 at the same rate. The games share no
 * chart ids, so this is a good guess, not proof.
 */
export function sameCharts(etterna: Score[], osu: Score[], chart: (key: string) => Chart | undefined): Map<string, string> {
  const songs = new Map<string, Set<string>>();
  for (const s of etterna) { const n = bare(s.title ?? s.song); if (n) songs.set(n, (songs.get(n) ?? new Set()).add(s.chart)); }
  const same = new Map<string, string>();
  for (const s of osu) {
    const mine = chart(s.chart);
    const dan = mine?.at(s.rate)?.dan;
    if (!mine || dan == null) continue;
    let near = 0.4;
    for (const key of songs.get(bare(s.title ?? s.song)) ?? []) {
      const other = chart(key);
      const theirs = other?.at(s.rate)?.dan;
      if (!other || theirs == null || Math.abs(other.notes - mine.notes) > 0.05 * mine.notes) continue;
      const off = Math.abs(theirs - dan);
      if (off <= near) { near = off; same.set(s.chart, key); }
    }
  }
  return same;
}

/** osu! and Quaver plays: their judgements are what the accuracy is made of */
export const exactOsu = (osu: Score[]): [string, OsuAccuracy][] => osu.map((s) => [s.id, osuAccuracy(s.judges)]);

/** `both` is every game together */
export interface Combined { both: Result; etterna: Result; osu: Result; quaver: Result }

export function combine(etterna: Score[], osu: Score[], chart: (key: string) => Chart | undefined, exact: Map<string, OsuAccuracy>, quaver: Score[] = []): Combined {
  const all = new Map([...exact, ...exactOsu(osu), ...exactOsu(quaver)]);
  const same = sameCharts(etterna, osu, chart);
  if (quaver.length) for (const [key, other] of sameCharts([...etterna, ...osu], quaver, chart)) same.set(key, same.get(other) ?? other);
  return { both: rate([...etterna, ...osu, ...quaver], chart, all, same), quaver: rate(quaver, chart, all), etterna: rate(etterna, chart, all), osu: rate(osu, chart, all) };
}
