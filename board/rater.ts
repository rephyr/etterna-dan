// Works out the dans of osu! charts, a few at a time, and remembers them for everyone.
import { DurableObject } from "cloudflare:workers";
// @ts-ignore: wrangler gives .wasm files as compiled modules
import calc from "../web/public/calc/sm-dan.wasm";
// @ts-ignore
import mina723 from "../web/public/calc/minacalc-72.3.wasm";
// @ts-ignore
import mina740 from "../web/public/calc/minacalc-74.0.wasm";
// @ts-ignore
import mina750 from "../web/public/calc/minacalc-75.0.wasm";
import { Engine } from "../web/src/calc/engine.ts";
import type { OsuRating } from "../web/src/osu/scores.ts";
import type { Env } from "./worker.ts";

const AT_ONCE = 12, TRIES = 3, QUEUE = 4000;

export class Rater extends DurableObject<Env> {
  private engine: Engine | null = null;

  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    ctx.storage.sql.exec("CREATE TABLE IF NOT EXISTS ratings (map INTEGER, rate INTEGER, rating TEXT NOT NULL, PRIMARY KEY (map, rate)) WITHOUT ROWID");
    ctx.storage.sql.exec("CREATE TABLE IF NOT EXISTS wanted (map INTEGER, rate INTEGER, tries INTEGER NOT NULL DEFAULT 0, PRIMARY KEY (map, rate)) WITHOUT ROWID");
  }

  /** The ratings it has, and how many are still to come. Missing ones are put in the queue. */
  async ratings(list: [number, number][]): Promise<{ known: OsuRating[]; missing: number }> {
    const sql = this.ctx.storage.sql;
    const known: OsuRating[] = [];
    let missing = 0;
    let queued = Number(sql.exec("SELECT COUNT(*) AS n FROM wanted").one().n);
    for (const [map, rate] of list) {
      const r = sql.exec("SELECT rating FROM ratings WHERE map = ? AND rate = ?", map, rate).toArray()[0];
      if (r) { known.push(JSON.parse(r.rating as string)); continue; }
      const waiting = sql.exec("SELECT tries FROM wanted WHERE map = ? AND rate = ?", map, rate).toArray()[0];
      if (waiting && Number(waiting.tries) >= TRIES) continue; // can't be downloaded: nobody should wait for it
      missing++;
      if (!waiting && queued < QUEUE) { sql.exec("INSERT INTO wanted (map, rate) VALUES (?, ?)", map, rate); queued++; }
    }
    if (missing && (await this.ctx.storage.getAlarm()) == null) await this.ctx.storage.setAlarm(Date.now());
    return { known, missing };
  }

  async alarm() {
    const sql = this.ctx.storage.sql;
    const jobs = sql.exec("SELECT map, rate FROM wanted WHERE tries < ? ORDER BY tries LIMIT ?", TRIES, AT_ONCE).toArray() as { map: number; rate: number }[];
    if (!jobs.length) return;
    this.engine ??= new Engine({ calc, mina: { 723: mina723, 740: mina740, 750: mina750 } });
    for (const { map, rate } of jobs) {
      try {
        const r = await chartFile(map);
        if (!r.ok) throw new Error(`chart ${map}: ${r.status}`);
        const c = this.engine.rateOsu(new Uint8Array(await r.arrayBuffer()), [rate]);
        const q = c.rates[0];
        const rating: OsuRating = [map, rate, c.notes, c.eligible, [q.dan, q.side ?? "", q.tiles.join(","), q.vibro ? 1 : 0, q.vibroShare]];
        sql.exec("INSERT OR REPLACE INTO ratings (map, rate, rating) VALUES (?, ?, ?)", map, rate, JSON.stringify(rating));
        sql.exec("DELETE FROM wanted WHERE map = ? AND rate = ?", map, rate);
      } catch (error) {
        console.error(String(error));
        sql.exec("UPDATE wanted SET tries = tries + 1 WHERE map = ? AND rate = ?", map, rate);
      }
    }
    if (sql.exec("SELECT 1 FROM wanted WHERE tries < ? LIMIT 1", TRIES).toArray().length) await this.ctx.storage.setAlarm(Date.now() + 500);
  }
}

export const chartFile = (map: number | string) =>
  fetch(`https://osu.ppy.sh/osu/${map}`, { headers: { "user-agent": "etterna-dan" }, cf: { cacheEverything: true, cacheTtlByStatus: { "200-299": 30 * 86400, "300-599": 0 } } } as RequestInit);
