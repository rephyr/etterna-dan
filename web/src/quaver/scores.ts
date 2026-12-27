// Quaver plays and charts in the shape the rest of the site uses.
import type { Profile, Score } from "../etterna/xml.ts";
import type { OsuPlay, OsuPlayer } from "../osu/scores.ts";

/** As an osu! player, with Quaver's map ids. In `known`, and wherever the server keeps ratings, a Quaver map's id is negative. */
export interface QuaverPlayer extends OsuPlayer { /** Charts the server still has to rate */ missing: number }

interface ApiScore {
  timestamp: string; modifiers: number; failed: boolean;
  count_marvelous: number; count_perfect: number; count_great: number; count_good: number; count_okay: number; count_miss: number;
  map: { id: number; game_mode: number; artist: string; title: string; difficulty_name: string } | null;
}

// bits of Quaver.API's ModIdentifier: the bit, and the rate in percent
const SPEEDS: [number, number][] = [
  ...[50, 60, 70, 80, 90].map((r, i): [number, number] => [1 + i, r]), ...Array.from({ length: 10 }, (_, i): [number, number] => [6 + i, 110 + i * 10]),
  ...[55, 65, 75, 85, 95].map((r, i): [number, number] => [24 + i, r]), ...Array.from({ length: 10 }, (_, i): [number, number] => [33 + i, 105 + i * 10]),
];
/** Strict, Chill, Autoplay, NoLongNotes, Randomize, Inverse, FullLN, Coop: another chart or other timing windows */
const CHANGED = [16, 17, 19, 22, 23, 29, 30, 32];

/** Keeps 4K plays, in the few fields that are needed */
export function compact(scores: ApiScore[]): OsuPlay[] {
  return scores.flatMap((s): OsuPlay[] => {
    if (!s.map || s.map.game_mode !== 1 || s.failed) return [];
    const mods = s.modifiers > 0 ? BigInt(s.modifiers) : 0n; // more than 32 bits
    const on = (bit: number) => (mods >> BigInt(bit)) & 1n;
    return [[s.map.id, s.map.title, s.map.difficulty_name, s.map.artist, SPEEDS.find(([bit]) => on(bit))?.[1] ?? 100, s.timestamp,
      [s.count_marvelous, s.count_perfect, s.count_great, s.count_good, s.count_okay, s.count_miss], CHANGED.some((bit) => on(bit)) ? 1 : 0]];
  });
}

export function toProfile(p: Pick<QuaverPlayer, "name" | "plays">): Profile {
  if (!p.plays.length) throw new Error(`${p.name} has no 4K plays on Quaver.`);
  return {
    name: p.name,
    scores: p.plays.map(([id, title, version, artist, rate, when, judges, changed]): Score => ({
      id: `qua${id}-${rate}`, chart: `qua${id}`, song: `${title} [${version}]`, pack: artist, steps: "", rate, when: when.slice(0, 19).replace("T", " "),
      wife: NaN, judges, passed: true, valid: !changed, osu: true, title,
    })),
  };
}

/**
 * A 4K .qua as the text of a .osu, which the calculator reads. Throws when it isn't one.
 * Quaver judges at 43 / 76 / 106 ms, which is osu! at OD 7, so its judgements are osu!'s for this chart.
 */
export function toOsuFile(qua: string): string {
  const notes: { StartTime: number; Lane: number; EndTime: number; mine: boolean }[] = [];
  const points: { StartTime: number; Bpm: number }[] = [];
  let part = "", mode = "", item: Record<string, unknown> | null = null, indent = 0;
  for (const line of qua.split(/\r?\n/)) {
    // only top-level parts and the items' own fields matter; key sounds and the like sit deeper
    const top = /^(\w+):\s*(.*)$/.exec(line);
    if (top) { part = top[1]; item = null; if (part === "Mode") mode = top[2].trim(); continue; }
    if (part !== "HitObjects" && part !== "TimingPoints") continue;
    const field = /^( *)(- )?(\w+):\s*(.*)$/.exec(line);
    if (!field) continue;
    const at = field[1].length;
    if (field[2] && (!item || at === indent)) {
      indent = at; // some files indent the whole list
      if (part === "HitObjects") notes.push((item = { StartTime: 0, Lane: 0, EndTime: 0, mine: false }) as never);
      else points.push((item = { StartTime: 0, Bpm: 0 }) as never);
    }
    if (!item || at + (field[2] ? 2 : 0) !== indent + 2) continue;
    const [name, value] = [field[3], field[4].trim()];
    if (name === "Type") item.mine = value === "Mine" || value === "1";
    else if (name in item) item[name] = Number(value) || 0;
  }
  if (mode !== "Keys4") throw new Error("not a 4K .qua");
  const played = notes.filter((n) => !n.mine && n.Lane >= 1 && n.Lane <= 4).sort((a, b) => a.StartTime - b.StartTime || a.Lane - b.Lane);
  if (!played.length) throw new Error("no notes in the .qua");
  const timing = points.filter((p) => p.Bpm > 0);
  if (!timing.length) timing.push({ StartTime: 0, Bpm: 120 });
  return ["osu file format v14", "", "[General]", "Mode: 3", "", "[Metadata]", "Title:x", "Artist:", "Creator:", "Version:4K", "",
    "[Difficulty]", "HPDrainRate:8", "CircleSize:4", "OverallDifficulty:7", "ApproachRate:5", "SliderMultiplier:1.4", "SliderTickRate:1", "", "[Events]", "",
    "[TimingPoints]", ...timing.map((p) => `${p.StartTime},${60000 / p.Bpm},4,2,0,100,1,0`), "",
    "[HitObjects]", ...played.map((n) => `${n.Lane * 128 - 64},192,${n.StartTime},${n.EndTime > n.StartTime ? `128,0,${n.EndTime}:0:0:0:0:` : "1,0,0:0:0:0:"}`), ""].join("\n");
}
