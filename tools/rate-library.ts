// Rates every 4K chart of an Etterna install, for the chart table the site ships.
//   node tools/rate-library.ts <etterna folder> [workers]
// Appends to local/charts.jsonl and carries on where it stopped. pack-table.ts turns that into the table.
import { DatabaseSync } from "node:sqlite";
import { appendFileSync, existsSync, readFileSync, readdirSync } from "node:fs";
import { isMainThread, parentPort, Worker, workerData } from "node:worker_threads";
import { engine } from "./node-engine.ts";
import { RATES } from "../web/src/calc/table.ts";

const OUT = new URL("../local/charts.jsonl", import.meta.url);

if (isMainThread) {
  const root = process.argv[2];
  const workers = Number(process.argv[3] ?? 8);
  const done = new Set(existsSync(OUT) ? readFileSync(OUT, "utf8").split("\n").filter(Boolean).map((l) => JSON.parse(l).key) : []);
  const profiles = `${root}/Save/LocalProfiles`;
  const played = new Set(readdirSync(profiles).flatMap((d) => existsSync(`${profiles}/${d}/Etterna.xml`)
    ? readFileSync(`${profiles}/${d}/Etterna.xml`, "utf8").match(/(?<=<Chart Key=')X[0-9a-f]{40}/g) ?? [] : []));
  const db = new DatabaseSync(`${root}/Cache/cache.db`, { readOnly: true });
  const files = new Map<string, Set<string>>();
  for (const r of db.prepare("select CHARTKEY k, STEPFILENAME f from steps where STEPSTYPE = 'dance-single'").all() as { k: string; f: string }[]) {
    if (done.has(r.k)) continue;
    done.add(r.k);
    files.set(r.f, (files.get(r.f) ?? new Set()).add(r.k));
  }
  const jobs = [...files].map(([f, k]) => ({ path: root + f, keys: [...k] }));
  // charts with scores last in the list, so they are taken first
  jobs.sort((a, b) => Number(a.keys.some((k) => played.has(k))) - Number(b.keys.some((k) => played.has(k))));
  console.log(`${jobs.length} files to rate`);
  const start = Date.now(), total = jobs.length;
  for (let i = 0; i < workers; i++) {
    const w = new Worker(new URL(import.meta.url));
    const next = () => { const job = jobs.pop(); if (job) w.postMessage(job); else w.terminate(); };
    w.on("message", (lines: string) => {
      if (lines) appendFileSync(OUT, lines);
      const n = total - jobs.length;
      if (n % 500 === 0) console.log(`${n}/${total} after ${Math.round((Date.now() - start) / 1000)} s`);
      next();
    });
    next();
  }
} else {
  const e = await engine();
  parentPort!.on("message", ({ path, keys }: { path: string; keys: string[] }) => {
    let out = "";
    try {
      const charts = e.read(readFileSync(path));
      for (const key of keys) {
        const i = charts.findIndex((c) => c.key === key);
        if (i < 0) continue;
        try {
          const r = e.rate(i, RATES);
          if (r) out += JSON.stringify({ key, notes: charts[i].notes, eligible: r.eligible, rates: r.rates.map((q) => [q.dan, q.side ?? "", q.tiles.join(","), q.vibro ? 1 : 0, +q.vibroShare.toFixed(3)]) }) + "\n";
        } catch (error) {
          console.log(`${path}: ${error}`);
          e.read(readFileSync(path));
        }
      }
    } catch (error) { console.log(`${path}: ${error}`); }
    parentPort!.postMessage(out);
  });
}
