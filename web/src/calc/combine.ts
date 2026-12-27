// One player's Etterna and osu! plays together.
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
  for (const s of etterna) { const n = bare(s.song); if (n) songs.set(n, (songs.get(n) ?? new Set()).add(s.chart)); }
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

export const exactOsu = (osu: Score[]): [string, OsuAccuracy][] => osu.map((s) => [s.id, osuAccuracy(s.judges)]);

export interface Combined { both: Result; etterna: number | null; osu: number | null; osuSkills: (number | null)[] }

export function combine(etterna: Score[], osu: Score[], chart: (key: string) => Chart | undefined, exact: Map<string, OsuAccuracy>): Combined {
  const all = new Map([...exact, ...exactOsu(osu)]);
  const o = rate(osu, chart, all).rice;
  return { both: rate([...etterna, ...osu], chart, all, sameCharts(etterna, osu, chart)), etterna: rate(etterna, chart, all).rice.dan, osu: o.dan, osuSkills: o.skills.map((s) => s.dan) };
}
