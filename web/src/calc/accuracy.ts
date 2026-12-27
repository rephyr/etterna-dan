// Etterna judgements to osu!mania accuracy at OD 8.
// Etterna judges at 22.5 / 45 / 90 / 135 / 180 ms (J4), osu!stable at 16 / 40 / 73 / 103 / 127 ms.

/** J4 counts: Marvelous, Perfect, Great, Good, Bad, Miss */
export type Judges = [number, number, number, number, number, number];
export interface OsuAccuracy { stable: number; v2: number }

const OSU = [16.5, 40.5, 73.5, 103.5, 127.5];
const STABLE = [300, 300, 200, 100, 50, 0];
const V2 = [305, 300, 200, 100, 50, 0];

function fromCounts(counts: number[]): OsuAccuracy {
  const total = counts.reduce((a, b) => a + b, 0);
  const sum = (points: number[]) => counts.reduce((a, n, i) => a + n * points[i], 0);
  return total ? { stable: sum(STABLE) / (300 * total), v2: sum(V2) / (305 * total) } : { stable: 0, v2: 0 };
}

const mix = (at: number, slope: number, spread: number, least: number) => Math.max(least, at - slope * spread);

/**
 * From the judgement counts alone. osu!'s windows end inside Etterna's, so each
 * Etterna window is split by the share of its hits that fall before the osu! end.
 * Shares measured on 4400 full replays of one player: 0.11 points off (rms), no bias.
 */
export function accuracyFromJudges(judges: Judges): OsuAccuracy {
  const [w1, w2, w3, w4, w5, miss] = judges;
  const loose = w1 ? w2 / w1 : 1; // how much spills out of the Marvelous window
  const wide = w1 + w2 ? w3 / (w1 + w2) : 1;
  const max = w1 * mix(0.965, 0.6, loose, 0.75);
  const great = w2 * mix(0.962, 0.17, loose, 0.82);
  const good = w3 * mix(0.912, 0.1, wide, 0.76);
  const ok = w4 * 0.39, meh = w4 * 0.885;
  return fromCounts([max, w1 - max + great, w2 - great + good, w3 - good + ok, meh - ok, w4 - meh + w5 + miss]);
}

/** From a ReplaysV2 file: every hit's own offset. `null` when the file isn't a full replay. */
export function accuracyFromReplay(text: string): (OsuAccuracy & { notes: number }) | null {
  const counts = [0, 0, 0, 0, 0, 0];
  let notes = 0;
  for (const line of text.split("\n")) {
    const c = line.charCodeAt(0);
    if (c < 48 || c > 57) continue; // H: a dropped hold, M: a mine
    const part = line.split(" ");
    if (part.length < 3 || part[3] === "4") continue;
    const ms = Math.abs(Number(part[1])) * 1000;
    if (!Number.isFinite(ms)) return null;
    let i = 0;
    while (i < 5 && ms > OSU[i]) i++;
    counts[i]++;
    notes++;
  }
  return notes ? { ...fromCounts(counts), notes } : null;
}

/** From a play's own osu! judgements: 320, 300, 200, 100, 50, miss */
export function osuAccuracy([max, j300, j200, j100, j50, miss]: number[]): OsuAccuracy {
  const n = max + j300 + j200 + j100 + j50 + miss || 1;
  const low = 200 * j200 + 100 * j100 + 50 * j50;
  return { stable: (300 * (max + j300) + low) / (300 * n), v2: (305 * max + 300 * j300 + low) / (305 * n) };
}
