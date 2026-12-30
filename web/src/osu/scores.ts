// osu!mania plays in the shape the rest of the site uses.
import { osuAccuracy, type Judges } from "../calc/accuracy.ts";
import { coursePass } from "../calc/courses.ts";
import { codeOf, RICE_SKILLS, type Play } from "../calc/player.ts";
import type { RateRow } from "../calc/table.ts";
import type { Profile, Score } from "../etterna/xml.ts";

/** One play as the Worker passes it on: beatmap, title, difficulty, artist, rate in percent, when, 320 to miss, 1 when a mod changes the play, 1 when it is the player's own word (unranked maps), and MODS */
export type OsuPlay = [number, string, string, string, number, string, Judges, 0 | 1, (0 | 1)?, number?];
/** Mods that leave the play good but matter: added up */
export const HR = 1, NOFAIL = 2;
/** What the server rates a play's chart at */
export const ratedAt = (p: OsuPlay): [number, number] => [p[0], codeOf({ rate: p[4], hr: !!((p[9] ?? 0) & HR) })];
/** A play on an unranked map as the browser sends it: beatmap, rate in percent, when, 320 to miss, mods as above */
export type OwnPlay = [number, number, string, Judges, number?];
/** A chart rate the server has already worked out: beatmap, rate in percent (1000 more with HR), notes, eligible, the rest as in the chart table, and the chart's print */
export type OsuRating = [number, number, number, boolean, RateRow, string?];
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
    const j = s.statistics, has = (name: string) => s.mods.some((m) => m.acronym === name);
    const mods = (has("HR") ? HR : 0) + (has("NF") ? NOFAIL : 0);
    return [s.beatmap.id, s.beatmapset.title, s.beatmap.version, s.beatmapset.artist, Math.round(rate * 100), s.ended_at,
      [j.perfect ?? 0, j.great ?? 0, j.good ?? 0, j.ok ?? 0, j.meh ?? 0, j.miss ?? 0], s.mods.every((m) => FINE.has(m.acronym)) ? 0 : 1, ...((mods ? [0, mods] : []) as [0?, number?])];
  });
}

/** The top 200 with the plays osu! confirmed one by one: the best of each chart and rate, and never a changed one over one that counts */
export function withChecked(top: OsuPlay[], checked: OsuPlay[]): OsuPlay[] {
  const best = new Map<string, OsuPlay>();
  const worth = (p: OsuPlay) => osuAccuracy(p[6]).stable - p[7];
  for (const p of [...top, ...checked]) {
    const key = ratedAt(p).join("-"), other = best.get(key);
    if (!other || worth(p) > worth(other)) best.set(key, p);
  }
  return [...best.values()];
}

/** Passed dan courses, best first */
const passed = (plays: Play[], ranked: boolean) => plays.filter((p) => !p.second && p.score.ranked === ranked && coursePass(p.score)).sort((a, b) => coursePass(b.score)!.dan - coursePass(a.score)!.dan);

/** Whether a play is accurate enough to be worth anything: from 91% */
export const canCount = (p: OsuPlay) => !p[7] && Math.max(...Object.values(osuAccuracy(p[6]))) >= 0.905;

/** Maps worth asking osu! about for the leaderboard: the best plays of each skill on ranked and loved charts, best first */
export function mapsToCheck(plays: Play[], each = 36): number[] {
  const fit = plays.filter((p) => p.dan != null && p.side === "rc" && p.score.ranked && /^osu\d+$/.test(p.score.chart)).sort((a, b) => b.dan! - a.dan!);
  const per = RICE_SKILLS.map((id) => [...new Set(fit.filter((p) => p.skills.includes(id)).map((p) => Number(p.score.chart.slice(3))))].slice(0, each));
  return [...new Set([...passed(plays, true).map((p) => Number(p.score.chart.slice(3))), ...Array.from({ length: each }, (_, i) => per.flatMap((l) => l[i] ?? [])).flat()])];
}

/** The best plays of each skill on unranked maps osu! knows, one a map. osu! keeps no scores for them, so they are sent as they are. */
export function ownPlays(plays: Play[], each = 36): OwnPlay[] {
  const fit = plays.filter((p) => p.dan != null && p.side === "rc" && p.status !== "repeat" && p.score.ranked === false && /^osu\d+$/.test(p.score.chart)).sort((a, b) => b.dan! - a.dan!);
  const best = new Set(RICE_SKILLS.flatMap((id) => fit.filter((p) => p.skills.includes(id)).slice(0, each)));
  // one play for each map and rate
  const list = new Map<string, OwnPlay>();
  for (const { score: s } of [...passed(plays, false), ...best]) {
    const mods = (s.hr ? HR : 0) + (s.nofail ? NOFAIL : 0), key = `${s.chart}-${s.rate}`;
    if (!list.has(key)) list.set(key, [Number(s.chart.slice(3)), s.rate, s.when, s.judges, ...((mods ? [mods] : []) as [number?])]);
  }
  return [...list.values()];
}

/** Those plays as the server takes them: anything that isn't a possible play is left out */
export function readOwn(sent: unknown, most: number): OwnPlay[] {
  const whole = (v: unknown, max: number) => Number.isInteger(v) && (v as number) >= 0 && (v as number) <= max;
  const list = (Array.isArray(sent) ? sent.slice(0, most) : []).filter((p): p is OwnPlay => Array.isArray(p) && whole(p[0], 1e9) && p[0] > 0 && [75, 100, 150].includes(p[1]) && Array.isArray(p[3]) && p[3].length === 6 && p[3].every((n) => whole(n, 50_000)) && (p[4] == null || whole(p[4], HR + NOFAIL)));
  return [...new Map(list.map((p): [string, OwnPlay] => [`${p[0]}-${p[1]}`, [p[0], p[1], typeof p[2] === "string" && /^\d{4}-\d\d-\d\d \d\d:\d\d:\d\d$/.test(p[2]) ? p[2] : "", p[3], ...((p[4] ? [p[4]] : []) as [number?])]])).values()];
}

/** Such a play with osu!'s own details of the map; null when the map isn't an unranked 4K one */
export function ownPlay([id, rate, when, judges, mods]: OwnPlay, map: (ApiScore["beatmap"] & { ranked?: number; beatmapset: ApiScore["beatmapset"] }) | undefined): OsuPlay | null {
  // 1 ranked, 2 approved, 4 loved: osu! has the scores of those
  if (!map || map.mode !== "mania" || map.convert || map.cs !== 4 || map.ranked == null || [1, 2, 4].includes(map.ranked)) return null;
  return [id, map.beatmapset.title, map.version, map.beatmapset.artist, rate, when, judges, 0, 1, ...((mods ? [mods] : []) as [number?])];
}

/** osu!'s answers about one player on one map, with the map's own details put back in; nothing for a chart that isn't 4K mania */
export function checkedPlays(map: Omit<ApiScore["beatmap"], "convert"> & { convert?: boolean; beatmapset: ApiScore["beatmapset"] } | undefined, scores: Omit<ApiScore, "beatmap" | "beatmapset">[]): OsuPlay[] {
  return map ? withChecked([], compact(scores.map((s) => ({ ...s, beatmap: map, beatmapset: map.beatmapset })))) : [];
}

export const osuAvatar = (id: number) => `https://a.ppy.sh/${id}`;

export function toProfile(p: Pick<OsuPlayer, "name" | "plays"> & Partial<OsuPlayer>): Profile {
  if (!p.plays.length) throw new Error(`${p.name} has no 4K plays in their osu!mania top 200.`);
  return {
    name: p.name, country: p.country, ...(p.id ? { avatar: osuAvatar(p.id) } : {}),
    scores: p.plays.map(([id, title, version, artist, rate, when, judges, changed, own, mods = 0]): Score => ({
      id: `osu${id}-${rate}${mods & HR ? "h" : ""}`, chart: `osu${id}`, song: `${title} ${version.startsWith("[") ? version : `[${version}]`}`, pack: artist, steps: "", rate, when: when.replace("T", " ").replace("Z", ""),
      wife: NaN, judges, passed: true, valid: !changed, osu: true, title, ...(own ? { own: true } : {}), ...(mods & HR ? { hr: true } : {}), ...(mods & NOFAIL ? { nofail: true } : {}),
    })),
  };
}
