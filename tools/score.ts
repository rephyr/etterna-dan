// Rates one Etterna profile from the command line, with its replays.
//   node tools/score.ts <etterna folder> [profile id] [out.json]
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { accuracyFromReplay } from "../web/src/calc/accuracy.ts";
import { danName } from "../web/src/calc/labels.ts";
import { history, rate, type Chart } from "../web/src/calc/player.ts";
import { RATES } from "../web/src/calc/table.ts";
import { readEtternaXml } from "../web/src/etterna/xml.ts";

const [root, id = "00000000", out] = process.argv.slice(2);
const profile = readEtternaXml(readFileSync(`${root}/Save/LocalProfiles/${id}/Etterna.xml`, "utf8"));
const charts = new Map<string, Chart>();
for (const l of readFileSync(new URL("../local/charts.jsonl", import.meta.url), "utf8").split("\n")) {
  if (!l) continue;
  const c = JSON.parse(l);
  charts.set(c.key, { notes: c.notes, eligible: c.eligible, at: (r) => {
    const q = c.rates[RATES.indexOf(r)];
    return q ? { dan: q[0], side: q[1], tiles: q[2] ? q[2].split(",") : [], vibro: !!q[3], vibroShare: q[4] } : null;
  } });
}
const exact = new Map(profile.scores.flatMap((s) => {
  const f = `${root}/Save/ReplaysV2/${s.id}`;
  const a = existsSync(f) ? accuracyFromReplay(readFileSync(f, "utf8")) : null;
  return a && a.notes === s.judges.reduce((x, y) => x + y, 0) ? [[s.id, a] as const] : [];
}));
const show = (d: number | null, side: "rc" | "ln") => { if (d == null) return "-"; const n = danName(d, side); return `${n.name}${n.step} (${d.toFixed(2)})`; };
for (const [what, r] of [["XML only", rate(profile.scores, (k) => charts.get(k))], ["with replays", rate(profile.scores, (k) => charts.get(k), exact)]] as const) {
  console.log(`${profile.name}, ${profile.scores.length} scores, ${what}: rice ${show(r.rice.dan, "rc")}, LN ${show(r.ln.dan, "ln")}`);
  for (const l of [r.rice, r.ln]) console.log("  " + l.skills.map((s) => `${s.id} ${show(s.dan, l.side)} ${s.have}/${s.need}`).join("   "));
  const n: Record<string, number> = {};
  for (const p of r.plays) n[p.status] = (n[p.status] ?? 0) + 1;
  console.log("  ", JSON.stringify(n));
  if (what === "with replays") {
    for (const p of r.plays.filter((p) => p.status === "counts").sort((a, b) => b.dan! - a.dan!).slice(0, 14))
      console.log(`  ${show(p.dan, p.side!).padEnd(17)} chart ${p.chartDan!.toFixed(2)}  osu ${(p.osu * 100).toFixed(2)}  wife ${(p.score.wife * 100).toFixed(2)}  ${p.score.rate / 100}x  ${p.skills}  ${p.score.song} (${p.score.pack})`);
    if (out) writeFileSync(out, JSON.stringify({ name: profile.name, result: r, history: history(r) }));
  }
}
