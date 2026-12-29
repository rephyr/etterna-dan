import type { Profile } from "../etterna/xml.ts";
import { toProfile, type OsuPlayer, type OsuRating } from "../osu/scores.ts";
import { toProfile as toQuaverProfile, type QuaverPlayer } from "../quaver/scores.ts";
import type { Actions, Connect, Entry, Shown } from "../ui/contract.ts";

/** Address of the Worker (board/) that keeps the leaderboard and asks osu! for scores, set when building */
const URL_ = (import.meta.env.VITE_BOARD as string | undefined)?.replace(/\/$/, "");

async function ask<T>(path: string, init?: RequestInit): Promise<T> {
  let r: Response;
  try { r = await fetch(URL_ + path, init); } catch { throw new Error("The site's server didn't answer. Try again later."); }
  const body = (await r.json().catch(() => null)) as (T & { error?: string }) | null;
  if (!r.ok || !body) throw new Error(body?.error ?? "The site's server has a problem. Try again later.");
  return body;
}

const PASS = "osu-login", BIO = "etterna-login", SECRET = "bio-secret";
const kept = (key: string) => ({ get: () => { try { return localStorage.getItem(key); } catch { return null; } }, set: (v: string | null) => { try { v ? localStorage.setItem(key, v) : localStorage.removeItem(key); } catch { /* private window */ } } });
const pass = kept(PASS), bioPass = kept(BIO), bioSecret = kept(SECRET);
/** The name in a pass; the server checks that the pass is real */
function nameIn(p: string | null): string | null {
  try {
    const { name, until } = JSON.parse(decodeURIComponent(atob(p!.split(".")[0])));
    return until > Date.now() ? String(name) : null;
  } catch { return null; }
}
let secretNow = "";
function secret(): string {
  secretNow ||= bioSecret.get() ?? "";
  if (!/^[0-9a-f]{32}$/.test(secretNow)) bioSecret.set((secretNow = Array.from(crypto.getRandomValues(new Uint8Array(16)), (b) => b.toString(16).padStart(2, "0")).join("")));
  return secretNow;
}
const post = <T>(path: string, body: object) => ask<T>(path, { method: "POST", body: JSON.stringify(body) });

/** Takes the login osu! came back with out of the address. True when there was one. */
export function takeLogin(): boolean {
  const m = /^#osu=(.+)$/.exec(location.hash);
  if (!m) return false;
  if (m[1] !== "no") pass.set(decodeURIComponent(m[1]));
  history.replaceState(null, "", location.pathname + location.search);
  return true;
}

const passes = (games: Shown = "both") => ({ osu: games === "etterna" ? undefined : pass.get(), etterna: games === "osu" ? undefined : bioPass.get() });
const connect: Connect = {
  account: () => ({ osu: nameIn(pass.get()), etterna: nameIn(bioPass.get()) }),
  login() { location.href = `${URL_}/osu/login?to=${encodeURIComponent(location.origin + location.pathname)}`; },
  logout() { pass.set(null); bioPass.set(null); },
  code: (name) => post("/connect/code", { name, secret: secret() }),
  async check(name) { bioPass.set((await post<{ pass: string }>("/connect/check", { name, secret: secret() })).pass); },
  join: (games) => post("/connect/join", passes(games)),
  plays: (maps, own) => post("/connect/plays", { osu: pass.get(), maps, own }),
  undo: () => post("/connect/undo", passes()),
  leave: () => post("/connect/leave", passes()),
};

export const board: Actions["board"] = URL_ ? {
  connect: import.meta.env.VITE_OSU ? connect : undefined,
  list: () => ask<Entry[]>("/players", { cache: "no-cache" }),
  osu: !!import.meta.env.VITE_OSU,
  renew: (name, game) => post<Entry>("/players", { name, game }),
} : undefined;

/** VITE_OSU says the Worker has its osu! key */
export const readOsu = URL_ && import.meta.env.VITE_OSU ? async (name: string): Promise<{ profile: Profile; known: OsuRating[] }> => {
  const player = await ask<OsuPlayer>(`/osu?name=${encodeURIComponent(name.trim())}`);
  return { profile: toProfile(player), known: player.known ?? [] };
} : undefined;

/** VITE_QUAVER says the Worker has its Quaver key. The server rates the charts: `missing` are still to come. */
export const readQuaver = URL_ && import.meta.env.VITE_QUAVER ? async (name: string): Promise<{ profile: Profile; known: OsuRating[]; missing: number }> => {
  const player = await ask<QuaverPlayer>(`/quaver?name=${encodeURIComponent(name.trim())}`);
  return { profile: toQuaverProfile(player), known: player.known ?? [], missing: player.missing };
} : undefined;

/** osu.direct, a public mirror, lets a visitor have 25 charts at once and 120 a minute */
let ready = 25, since = 0;
async function turn() {
  for (;;) {
    const now = performance.now();
    if (since) ready = Math.min(25, ready + ((now - since) / 1000) * 1.55);
    since = now;
    if (ready >= 1) { ready--; return; }
    await new Promise((r) => setTimeout(r, ((1 - ready) / 1.55) * 1000 + 20));
  }
}
const mirror = async (id: string) => { await turn(); return fetch(`https://osu.direct/api/osu/${id}`); };
const server = (id: string) => fetch(`${URL_}/osu/chart/${id}`);

/** `key` is "osu" and the beatmap's id. Tries the mirror first, or the site's server first, then the other. */
export async function osuChart(key: string, mirrorFirst: boolean): Promise<File | null> {
  if (!/^osu\d+$/.test(key)) return null; // never uploaded to osu!
  for (const get of mirrorFirst ? [mirror, server] : [server, mirror]) {
    const text = await get(key.slice(3)).then((r) => (r.ok ? r.text() : ""), () => "");
    if (text.startsWith("osu file format") || text.startsWith("\ufeffosu file format")) return new File([text], `${key}.osu`);
  }
  return null;
}
