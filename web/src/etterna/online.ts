// Scores from an EtternaOnline profile, through the site's public API.
import type { Profile, Score } from "./xml.ts";

const API = "https://api.etternaonline.com/api";
/** A page carries every song's artwork inline (about 4 KB a score, gzipped), so only the best scores are asked for */
const PAGE = 250;

interface Row {
  id?: number; key: string; rate: number; datetime: string; wife: number; valid: boolean; grade: string;
  marvelous: number; perfect: number; great: number; good: number; bad: number; miss: number;
  song?: { name?: string; packs?: { name: string }[] };
  stream?: number; jumpstream?: number; handstream?: number; stamina?: number; jacks?: number; chordjacks?: number; technical?: number;
  chart?: { key?: string; difficulty?: string; keys?: number };
}

export function toScore(r: Row): Score | null {
  if (!r.chart?.key || r.chart.keys !== 4) return null;
  return {
    id: r.key, chart: r.chart.key, song: r.song?.name || "Unnamed chart", pack: r.song?.packs?.[0]?.name ?? "", steps: r.chart.difficulty ?? "",
    rate: Math.round(r.rate * 100), when: r.datetime, wife: r.wife / 100,
    judges: [r.marvelous, r.perfect, r.great, r.good, r.bad, r.miss], passed: r.grade !== "F", valid: r.valid, sets: [r.stream, r.jumpstream, r.handstream, r.stamina, r.jacks, r.chordjacks, r.technical].map((v) => Math.round((v ?? 0) * 100) / 100), ...(r.id ? { online: r.id } : {}),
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

interface Page { data: (Row & { user?: { username?: string; country?: string | null; avatar?: string | null } })[]; meta: { last_page: number } }
export interface Online extends Profile { /** Two-letter code from the player's profile */ country: string | null }

/** Keeps only the scores: a page is megabytes of artwork */
async function page(name: string, sort: string, n: number) {
  const p = await ask<Page>(`users/${encodeURIComponent(name)}/scores?page=${n}&limit=${PAGE}&sort=-${sort}`);
  return p && { user: p.data[0]?.user, last: p.meta.last_page, scores: p.data.flatMap((r) => toScore(r) ?? []) };
}

const tidy = (typed: string) => typed.trim().replace(/^.*etternaonline\.com\/users\/([^/?#]+).*$/i, (_, n) => decodeURIComponent(n));

/** Names there are case-sensitive, so a miss is looked up in the player search */
async function find<T>(typed: string, get: (name: string) => Promise<T | null>): Promise<{ name: string; got: T }> {
  const name = tidy(typed);
  const got = await get(name);
  if (got) return { name, got };
  const list = await ask<{ data: { username: string }[] }>(`leaderboards/global?limit=50&filter%5Bsearch%5D=${encodeURIComponent(name)}`);
  const names = list?.data.map((u) => u.username) ?? [];
  const same = names.find((n) => n.toLowerCase() === name.toLowerCase());
  const again = same && (await get(same));
  if (again) return { name: same, got: again };
  throw new Error(`EtternaOnline has no player called ${name}.${names.length ? ` Close names: ${names.slice(0, 5).join(", ")}.` : ""}`);
}

/** The player's exact name and what they wrote about themselves */
export async function readBio(typed: string): Promise<{ name: string; bio: string }> {
  const { name, got } = await find(typed, (n) => ask<{ data: { username: string; bio: string | null } }>(`users/${encodeURIComponent(n)}`));
  return { name: got.data.username ?? name, bio: got.data.bio ?? "" };
}

/** The player's most accurate scores, down to `least`. Few of them are among the hardest ones that readOnline gets. `name` as readOnline gives it. */
export async function readClean(name: string, least: number, pages = 3): Promise<Score[]> {
  const scores: Score[] = [];
  for (let n = 1; n <= pages; n++) {
    const p = await page(name, "wife", n);
    if (!p) break;
    scores.push(...p.scores.filter((s) => s.wife >= least));
    if (n >= p.last || p.scores.some((s) => s.wife < least)) break;
  }
  return scores;
}

/** The spread of a score's hits in ms (their standard deviation), from its replay. Misses aren't hits. Null when there is no replay. */
export async function readSpread(name: string, id: number): Promise<number | null> {
  const hits = await ask<[number, number, ...unknown[]][]>(`users/${encodeURIComponent(name)}/scores/${id}/replay`);
  const ms = Array.isArray(hits) ? hits.map((x) => Number(x[1])).filter((x) => Math.abs(x) < 180) : [];
  if (ms.length < 50) return null;
  const mean = ms.reduce((a, b) => a + b, 0) / ms.length;
  return Math.sqrt(ms.reduce((a, x) => a + (x - mean) ** 2, 0) / ms.length);
}

/** The player's best few hundred scores */
export async function readOnline(typed: string, oneByOne = false): Promise<Online> {
  const { name, got: first } = await find(typed, (n) => page(n, "overall", 1));
  const last = first.last;
  // MSD rates jack plays low for their dan, so the best chordjack scores are asked for too
  const more = SORTS.flatMap(([sort, pages], i) => (i && last <= SORTS[0][1] ? [] : Array.from({ length: Math.min(pages, last) }, (_, n) => [sort, n + 1] as const))).slice(1);
  const rest: Awaited<ReturnType<typeof page>>[] = [];
  if (oneByOne) for (const [sort, n] of more) rest.push(await page(name, sort, n));
  else rest.push(...(await Promise.all(more.map(([sort, n]) => page(name, sort, n)))));
  const scores = new Map<string, Score>();
  for (const s of [first, ...rest].flatMap((p) => p?.scores ?? [])) scores.set(s.id, s);
  if (!scores.size) throw new Error(`${name} has no 4K scores on EtternaOnline.`);
  return { name: first.user?.username ?? name, country: first.user?.country ?? null, avatar: first.user?.avatar ?? null, scores: [...scores.values()] };
}
