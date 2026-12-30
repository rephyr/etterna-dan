// A result as a link: everything is in the part after #, so no server ever sees it.
import type { Ladder, Play, Result } from "../calc/player.ts";
import { LN_SKILLS, RICE_SKILLS, barFor } from "../calc/player.ts";

const PLAYS = 6, NAME = 60;

type Packed = [1, string, number | null, (number | null)[], number[], number | null, (number | null)[], number[], (string | number | null)[][], (string | null)[]?];

const base64 = {
  to: (b: Uint8Array) => btoa(Array.from(b, (c) => String.fromCharCode(c)).join("")).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, ""),
  from: (s: string) => Uint8Array.from(atob(s.replace(/-/g, "+").replace(/_/g, "/")), (c) => c.charCodeAt(0)),
};
const through = async (b: Uint8Array, t: CompressionStream | DecompressionStream) =>
  new Uint8Array(await new Response(new Blob([b as BlobPart]).stream().pipeThrough(t as unknown as TransformStream<Uint8Array, Uint8Array>)).arrayBuffer());
const cut = (s: string) => (s.length > NAME ? `${s.slice(0, NAME - 1)}…` : s);

export async function pack(name: string, r: Result): Promise<string> {
  const best = r.plays.filter((p) => p.status === "counts").sort((a, b) => b.dan! - a.dan!).slice(0, PLAYS);
  const dans = (l: Ladder) => [l.dan, l.skills.map((s) => s.dan), l.skills.map((s) => s.have)] as const;
  const data: Packed = [1, cut(name), ...dans(r.rice), ...dans(r.ln), best.map((p) => [
    cut(p.score.song), cut(p.score.pack), p.score.rate, p.score.osu ? null : Math.round(p.score.wife * 1e4), Math.round(p.osu * 1e4),
    Math.round(p.chartDan! * 100), Math.round(p.dan! * 100), p.side!, p.skills.join(","),
  ]), [r.rice.course?.name ?? null, r.ln.course?.name ?? null]] as unknown as Packed;
  return base64.to(await through(new TextEncoder().encode(JSON.stringify(data)), new CompressionStream("deflate-raw")));
}

export async function unpack(text: string): Promise<{ name: string; result: Result } | null> {
  if (text.length > 6000) return null;
  try {
    const d = JSON.parse(new TextDecoder().decode(await through(base64.from(text), new DecompressionStream("deflate-raw")))) as Packed;
    if (d[0] !== 1) return null;
    const dan = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? Math.max(0.5, Math.min(20.5, v)) : null);
    const ladder = (side: "rc" | "ln", at: 2 | 5): Ladder => ({
      side, dan: dan(d[at]), ...(typeof d[9]?.[side === "ln" ? 1 : 0] === "string" && dan(d[at]) != null ? { course: { name: cut(d[9][side === "ln" ? 1 : 0]!), dan: dan(d[at])! } } : {}),
      skills: (side === "ln" ? LN_SKILLS : RICE_SKILLS).map((id, i) => ({ id, dan: dan(d[at + 1 as 3][i]), have: Number(d[at + 2 as 4][i]) || 0, need: 20, floor: null })),
    });
    const plays = d[8].slice(0, PLAYS).map((p, i): Play => {
      const [song, pack, rate, wife, osu, chartDan, worth, side, skills] = p;
      const s = side === "ln" ? "ln" : "rc";
      return {
        status: "counts", side: s, skills: String(skills).split(",").filter((k) => (s === "ln" ? LN_SKILLS : RICE_SKILLS).includes(k)),
        chartDan: dan(Number(chartDan) / 100), dan: dan(Number(worth) / 100), osu: Number(osu) / 1e4, bar: barFor(s), exact: false,
        score: { id: `s${i}`, chart: `s${i}`, song: String(song), pack: String(pack), steps: "", rate: Number(rate) || 100, when: "", wife: wife == null ? NaN : Number(wife) / 1e4, osu: wife == null || undefined, judges: [0, 0, 0, 0, 0, 0], passed: true, valid: true },
      };
    });
    return { name: cut(String(d[1])), result: { plays, rice: ladder("rc", 2), ln: ladder("ln", 5), unknown: [] } };
  } catch { return null; }
}
