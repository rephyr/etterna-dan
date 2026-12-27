// A leaderboard entry from nothing but a name: scores and country come from
// EtternaOnline and the dan is worked out here, so a visitor can't send a made-up one.
import { rate } from "../web/src/calc/player.ts";
import type { Table } from "../web/src/calc/table.ts";
import { readOnline } from "../web/src/etterna/online.ts";
import type { Entry } from "../web/src/ui/contract.ts";

export async function verify(name: string, table: Table): Promise<Entry> {
  const p = await readOnline(name, true);
  const r = rate(p.scores, (key) => table.get(key));
  if (r.rice.dan == null) throw new Error(`${p.name} has no dan yet: it takes 4 plays that count, each on a different chart.`);
  return { name: p.name, country: p.country, dan: r.rice.dan, skills: r.rice.skills.map((s) => s.dan), scores: p.scores.length, unknown: r.unknown.length, at: Date.now() };
}
