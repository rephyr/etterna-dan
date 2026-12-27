// Scores from an EtternaOnline profile, through the site's public API.
import type { Profile, Score } from "./xml.ts";

const API = "https://api.etternaonline.com/api";
/** A page carries every song's artwork inline (about 4 KB a score, gzipped), so only the best scores are asked for */
const PAGE = 250;

interface Row {
  key: string; rate: number; datetime: string; wife: number; valid: boolean; grade: string;
  marvelous: number; perfect: number; great: number; good: number; bad: number; miss: number;
  song?: { name?: string; packs?: { name: string }[] };
  chart?: { key?: string; difficulty?: string; keys?: number };
}

export function toScore(r: Row): Score | null {
  if (!r.chart?.key || r.chart.keys !== 4) return null;
  return {
    id: r.key, chart: r.chart.key, song: r.song?.name || "Unnamed chart", pack: r.song?.packs?.[0]?.name ?? "", steps: r.chart.difficulty ?? "",
    rate: Math.round(r.rate * 100), when: r.datetime, wife: r.wife / 100,
    judges: [r.marvelous, r.perfect, r.great, r.good, r.bad, r.miss], passed: r.grade !== "F", valid: r.valid,
  };
}

const SORTS: [string, number][] = [["overall", 3], ["chordjacks", 2]];

async function ask<T>(path: string): Promise<T | null> {
  let r: Response;
  try {
    r = await fetch(`${API}/${path}`, { headers: { accept: "application/json" } });
  } catch { throw new Error("EtternaOnline didn't answer. Try again later, or open your Etterna.xml."); }
  if (r.status === 404) return null;
  if (r.status === 429) throw new Error("EtternaOnline is getting too many requests. Try again in a minute.");
  if (!r.ok) throw new Error(`EtternaOnline has a problem (error ${r.status}). Try again later, or open your Etterna.xml.`);
  return r.json() as Promise<T>;
}

interface Page { data: (Row & { user?: { username?: string } })[]; meta: { last_page: number } }
const page = (name: string, sort: string, n: number) =>
  ask<Page>(`users/${encodeURIComponent(name)}/scores?page=${n}&limit=${PAGE}&sort=-${sort}`);

/** The player's best few hundred scores. Names there are case-sensitive, so a miss is looked up in the player search. */
export async function readOnline(typed: string): Promise<Profile> {
  let name = typed.trim().replace(/^.*etternaonline\.com\/users\/([^/?#]+).*$/i, (_, n) => decodeURIComponent(n));
  let first = await page(name, "overall", 1);
  if (!first) {
    const list = await ask<{ data: { username: string }[] }>(`leaderboards/global?limit=50&filter%5Bsearch%5D=${encodeURIComponent(name)}`);
    const names = list?.data.map((u) => u.username) ?? [];
    const same = names.find((n) => n.toLowerCase() === name.toLowerCase());
    if (same) first = await page((name = same), "overall", 1);
    if (!first) throw new Error(`EtternaOnline has no player called ${name}.${names.length ? ` Close names: ${names.slice(0, 5).join(", ")}.` : ""}`);
  }
  const last = first.meta.last_page;
  // MSD rates jack plays low for their dan, so the best chordjack scores are asked for too
  const more = SORTS.flatMap(([sort, pages], i) => (i && last <= SORTS[0][1] ? [] : Array.from({ length: Math.min(pages, last) }, (_, n) => [sort, n + 1] as const))).slice(1);
  const rest = await Promise.all(more.map(([sort, n]) => page(name, sort, n)));
  const scores = new Map<string, Score>();
  for (const r of [first, ...rest].flatMap((p) => p?.data ?? [])) { const s = toScore(r); if (s) scores.set(s.id, s); }
  if (!scores.size) throw new Error(`${name} has no 4K scores on EtternaOnline.`);
  return { name: first.data[0]?.user?.username ?? name, scores: [...scores.values()] };
}
