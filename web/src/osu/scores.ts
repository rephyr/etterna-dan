// osu!mania plays in the shape the rest of the site uses.
import type { Judges } from "../calc/accuracy.ts";
import type { RateRow } from "../calc/table.ts";
import type { Profile, Score } from "../etterna/xml.ts";

/** One play as the Worker passes it on: beatmap, title, difficulty, artist, rate in percent, when, 320 to miss, 1 when a mod changes the play */
export type OsuPlay = [number, string, string, string, number, string, Judges, 0 | 1];
/** A chart rate the server has already worked out: beatmap, rate in percent, notes, eligible, and the rest as in the chart table */
export type OsuRating = [number, number, number, boolean, RateRow];
export interface OsuPlayer { id: number; name: string; country: string | null; plays: OsuPlay[]; known?: OsuRating[] }

/** Mods that leave the notes and the timing windows as they are, or only change the speed */
const FINE = new Set(["CL", "DT", "NC", "HT", "DC", "MR", "PF", "SD", "NF", "HD", "FI", "FL", "HR", "CO", "AC", "BR", "MU", "SV2"]);

interface ApiScore {
  mods: { acronym: string; settings?: { speed_change?: number } }[];
  statistics: Partial<Record<"perfect" | "great" | "good" | "ok" | "meh" | "miss", number>>;
  ended_at: string; passed: boolean;
  beatmap: { id: number; cs: number; version: string; convert?: boolean; mode: string };
  beatmapset: { title: string; artist: string };
}

/** Keeps 4K mania plays, in the few fields that are needed */
export function compact(scores: ApiScore[]): OsuPlay[] {
  return scores.filter((s) => s.beatmap.mode === "mania" && !s.beatmap.convert && s.beatmap.cs === 4 && s.passed !== false).map((s) => {
    let rate = 1;
    for (const m of s.mods) {
      if (m.acronym === "DT" || m.acronym === "NC") rate = m.settings?.speed_change ?? 1.5;
      if (m.acronym === "HT" || m.acronym === "DC") rate = m.settings?.speed_change ?? 0.75;
    }
    const j = s.statistics;
    return [s.beatmap.id, s.beatmapset.title, s.beatmap.version, s.beatmapset.artist, Math.round(rate * 100), s.ended_at,
      [j.perfect ?? 0, j.great ?? 0, j.good ?? 0, j.ok ?? 0, j.meh ?? 0, j.miss ?? 0], s.mods.every((m) => FINE.has(m.acronym)) ? 0 : 1];
  });
}

export const osuAvatar = (id: number) => `https://a.ppy.sh/${id}`;

export function toProfile(p: Pick<OsuPlayer, "name" | "plays"> & Partial<OsuPlayer>): Profile {
  if (!p.plays.length) throw new Error(`${p.name} has no 4K plays in their osu!mania top 200.`);
  return {
    name: p.name, country: p.country, ...(p.id ? { avatar: osuAvatar(p.id) } : {}),
    scores: p.plays.map(([id, title, version, artist, rate, when, judges, changed]): Score => ({
      id: `osu${id}-${rate}`, chart: `osu${id}`, song: `${title} ${version.startsWith("[") ? version : `[${version}]`}`, pack: artist, steps: "", rate, when: when.replace("T", " ").replace("Z", ""),
      wife: NaN, judges, passed: true, valid: !changed, osu: true, title,
    })),
  };
}
