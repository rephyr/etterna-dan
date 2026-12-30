// Leaderboard entries from nothing but names: scores come from EtternaOnline and
// osu!, and the dans are worked out here, so a visitor can't send made-up ones.
import { ASKED, clean, type Clean } from "../web/src/calc/clean.ts";
import { combine } from "../web/src/calc/combine.ts";
import { playsOver, rate, type Chart, type Result } from "../web/src/calc/player.ts";
import { toRate, type Table } from "../web/src/calc/table.ts";
import { readClean, readOnline, type Online } from "../web/src/etterna/online.ts";
import { osuAvatar, toProfile, type OsuPlayer, type OsuRating } from "../web/src/osu/scores.ts";
import type { Entry } from "../web/src/ui/contract.ts";

async function entryOf(p: Online, table: Table, known?: Clean): Promise<Entry> {
  const r = rate(p.scores, (key) => table.get(key));
  if (r.rice.dan == null) throw new Error(`${p.name} has no dan yet: it takes 4 plays that count, each on a different chart.`);
  // the row is still good without it
  const acc = known ?? (await readClean(p.name, ASKED).then((s) => clean([...s, ...p.scores], (key) => table.get(key)), () => undefined));
  return { name: p.name, country: p.country, avatar: p.avatar, acc, dan: r.rice.dan, over: playsOver(r), skills: r.rice.skills.map((s) => s.dan), scores: p.scores.length, unknown: r.unknown.length, at: Date.now() };
}

export const verify = async (name: string, table: Table): Promise<Entry> => entryOf(await readOnline(name, true), table);

const ownIn = (r: Result) => r.plays.filter((p) => p.status === "counts" && p.side === "rc" && p.score.own).length;

/** The charts among a player's ratings, each with every rate it was played at */
function chartsOf(known: OsuRating[]): Map<string, Chart> {
  const rates = new Map<string, Map<number, OsuRating>>();
  for (const k of known) rates.set(`osu${k[0]}`, (rates.get(`osu${k[0]}`) ?? new Map()).set(k[1], k));
  return new Map([...rates].map(([key, by]) => {
    const [, , notes, eligible] = [...by.values()][0];
    return [key, { notes, eligible, print: [...by.values()].find((k) => k[5])?.[5], at: (code) => { const k = by.get(code); return k ? toRate(k[4]) : null; } }];
  }));
}

/** The entry of a player who joined with an osu! name alone */
export function osuEntry(osu: OsuPlayer, known: OsuRating[], waiting: boolean): Entry {
  const rated = chartsOf(known);
  const scores = toProfile(osu).scores;
  const r = combine([], scores, (key) => rated.get(key), new Map()).both;
  return { name: osu.name, country: osu.country, avatar: osuAvatar(osu.id), only: "osu", dan: waiting ? null : r.rice.dan, over: waiting ? 0 : playsOver(r), skills: r.rice.skills.map((s) => (waiting ? null : s.dan)), scores: scores.length, unknown: r.unknown.length, at: Date.now(), osu: { name: osu.name, dan: waiting ? null : r.rice.dan, over: waiting ? 0 : playsOver(r), skills: r.rice.skills.map((s) => (waiting ? null : s.dan)), waiting, own: waiting ? 0 : ownIn(r) } };
}

/** The entry of a player whose osu! account is connected */
export async function verifyBoth(name: string, osu: OsuPlayer, known: OsuRating[], table: Table, /** Worked out a moment ago */ acc?: Clean): Promise<Entry> {
  const p = await readOnline(name, true);
  const entry = await entryOf(p, table, acc);
  entry.avatar ??= osuAvatar(osu.id);
  if (!osu.plays.length) return { ...entry, osu: { name: osu.name, dan: null } };
  const rated = chartsOf(known);
  const c = combine(p.scores, toProfile(osu).scores, (key) => rated.get(key) ?? table.get(key), new Map());
  return { ...entry, osu: { name: osu.name, dan: c.osu.rice.dan, over: playsOver(c.osu), skills: c.osu.rice.skills.map((s) => s.dan), own: ownIn(c.osu) }, both: { dan: c.both.rice.dan ?? entry.dan, over: playsOver(c.both), skills: c.both.rice.skills.map((s) => s.dan) } };
}
