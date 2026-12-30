import type { Judges } from "../calc/accuracy.ts";

export interface Score {
  /** EtternaOnline's number for the score */
  online?: number;
  id: string; chart: string; song: string; pack: string; steps: string;
  /** Percent: 110 is 1.1x */
  rate: number;
  when: string;
  /** Wife3 accuracy at J4, 0 to 1; NaN for a play from osu! */
  wife: number;
  judges: Judges;
  /** What Etterna rates the score in each of its skillsets, in the order of SETS; only from EtternaOnline */
  sets?: number[];
  passed: boolean;
  /** Etterna itself counts the score */
  valid: boolean;
  /** Played in osu!, so `judges` are osu!'s own, 320 to miss */
  osu?: boolean;
  /** An osu! song's name without the difficulty */
  title?: string;
  /** osu! star rating at this rate, when it is known */
  stars?: number;
  /** From scores.db: the chart is ranked, approved or loved, so osu! has a leaderboard for it */
  ranked?: boolean;
  /** From the player's own file on a map osu! keeps no scores for, so nobody has confirmed it */
  own?: boolean;
  /** osu! mods that matter: HR has tighter timing, and a course passed with NF is no pass */
  hr?: boolean; nofail?: boolean;
}
/** osu!mania plays in scores.db that can't be used: on charts that aren't 4K, and on charts osu!.db doesn't have */
export interface Skipped { keys: number; gone: number }
export interface Profile { name: string; scores: Score[]; /** From osu!'s own scores.db */ files?: boolean; skipped?: Skipped; /** Two-letter code */ country?: string | null; /** Address of the player's picture */ avatar?: string | null }

const ENTITIES: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'" };
const plain = (s: string) => s.replace(/&(#x?[0-9a-f]+|\w+);/gi, (all, e: string) =>
  e[0] === "#" ? String.fromCodePoint(e[1].toLowerCase() === "x" ? parseInt(e.slice(2), 16) : Number(e.slice(1))) : ENTITIES[e] ?? all);
const attribute = (tag: string, name: string) => {
  const m = new RegExp(`\\b${name}=(?:'([^']*)'|"([^"]*)")`).exec(tag);
  return plain(m?.[1] ?? m?.[2] ?? "");
};
const value = (body: string, tag: string) => {
  const from = body.indexOf(`<${tag}>`);
  if (from < 0) return "";
  const at = from + tag.length + 2;
  return body.slice(at, body.indexOf("<", at));
};

/** Reads an Etterna.xml. Throws a sentence to show when it isn't one. */
export function readEtternaXml(xml: string): Profile {
  const start = xml.indexOf("<PlayerScores");
  if (!/<Stats[\s>]/.test(xml.slice(0, 2000))) throw new Error("That file isn't an Etterna.xml.");
  const name = plain(value(xml.slice(0, 5000), "DisplayName")) || "Player";
  const scores: Score[] = [];
  if (start < 0) return { name, scores };
  let chart: Pick<Score, "chart" | "song" | "pack" | "steps"> | null = null;
  let rate = 100;
  const tags = /<Chart ([^>]*[^/])>|<ScoresAt ([^>]*)>|<Score Key=(?:'|")(\w+)(?:'|")>([\s\S]*?)<\/Score>/g;
  tags.lastIndex = start;
  for (let m; (m = tags.exec(xml)); ) {
    if (m[1]) chart = { chart: attribute(m[1], "Key"), song: attribute(m[1], "Song") || "Unnamed chart", pack: attribute(m[1], "Pack"), steps: attribute(m[1], "Steps") };
    else if (m[2]) rate = Math.round(Number(attribute(m[2], "Rate")) * 100);
    else if (chart && m[4]) {
      const body = m[4];
      const at = body.indexOf("<TNSNormalized>");
      const counts = at >= 0 ? body.slice(at) : body;
      scores.push({
        ...chart, id: m[3], rate,
        when: value(body, "DateTime"),
        wife: Number(value(body, "SSRNormPercent")) || Number(value(body, "WifeScore")) || 0,
        judges: ["W1", "W2", "W3", "W4", "W5", "Miss"].map((t) => Number(value(counts, t)) || 0) as Judges,
        passed: value(body, "Grade") !== "Failed",
        valid: value(body, "EtternaValid") !== "0",
      });
    }
  }
  return { name, scores };
}
