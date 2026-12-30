// Works out the dans of osu! and Quaver charts, a few at a time, and remembers them for everyone.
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
import { toOsuFile } from "../web/src/quaver/scores.ts";
import { toRow } from "../web/src/calc/table.ts";
import type { OsuRating } from "../web/src/osu/scores.ts";
import type { Env } from "./worker.ts";

const AT_ONCE = 12, TRIES = 3, QUEUE = 4000;
/** Quaver allows 100 requests a minute; the rest are for looking up players */
const QUAVER_PER_MINUTE = 60;

export class Rater extends DurableObject<Env> {
  private engine: Engine | null = null;
  /** When Quaver charts were asked for in the last minute, and until when to leave Quaver alone */
  private asked: number[] = [];
  private pause = 0;

  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    ctx.storage.sql.exec("CREATE TABLE IF NOT EXISTS ratings (map INTEGER, rate INTEGER, rating TEXT NOT NULL, PRIMARY KEY (map, rate)) WITHOUT ROWID");
    ctx.storage.sql.exec("CREATE TABLE IF NOT EXISTS wanted (map INTEGER, rate INTEGER, tries INTEGER NOT NULL DEFAULT 0, PRIMARY KEY (map, rate)) WITHOUT ROWID");
  }

  /** How many more Quaver charts may be asked for right now */
  private room(): number {
    const now = Date.now();
    this.asked = this.asked.filter((t) => t > now - 60_000);
    return now < this.pause ? 0 : QUAVER_PER_MINUTE - this.asked.length;
  }

  /** The ratings it has, by map and rate (1000 more with HR); a Quaver map's id is negative. Also how many are still to come. Missing ones are put in the queue. */
  async ratings(list: [number, number][]): Promise<{ known: OsuRating[]; missing: number }> {
    const sql = this.ctx.storage.sql;
    const known: OsuRating[] = [];
    let missing = 0, old = false;
    let queued = Number(sql.exec("SELECT COUNT(*) AS n FROM wanted").one().n);
    for (const [map, rate] of list) {
      const r = sql.exec("SELECT rating FROM ratings WHERE map = ? AND rate = ?", map, rate).toArray()[0];
      const have = r && (JSON.parse(r.rating as string) as OsuRating);
      if (have) known.push(have);
      if (have && have.length > 5) continue;
      const waiting = sql.exec("SELECT tries FROM wanted WHERE map = ? AND rate = ?", map, rate).toArray()[0];
      if (waiting && Number(waiting.tries) >= TRIES) continue; // can't be downloaded: nobody should wait for it
      // ratings from before hybrids and prints are good until the chart is rated again: nobody waits for those
      if (have) old = true; else missing++;
      if (!waiting && queued < QUEUE) { sql.exec("INSERT INTO wanted (map, rate) VALUES (?, ?)", map, rate); queued++; }
    }
    if ((missing || old) && (await this.ctx.storage.getAlarm()) == null) await this.ctx.storage.setAlarm(Date.now());
    return { known, missing };
  }

  async alarm() {
    const sql = this.ctx.storage.sql;
    const jobs = sql.exec("SELECT map, rate FROM wanted WHERE tries < ? AND (map > 0 OR ?) ORDER BY tries LIMIT ?", TRIES, this.room() > 0 ? 1 : 0, AT_ONCE).toArray() as { map: number; rate: number }[];
    this.engine ??= new Engine({ calc, mina: { 723: mina723, 740: mina740, 750: mina750 } });
    for (const { map, rate } of jobs) {
      try {
        if (map < 0) {
          if (this.room() <= 0) continue;
          this.asked.push(Date.now());
        }
        const r = map < 0 ? await quaverFile(-map, this.env) : await chartFile(map);
        if (map < 0 && (r.status === 429 || r.status === 401)) { // too fast, or the key isn't right: not the chart's fault
          console.error(`Quaver chart: ${r.status}`);
          this.pause = Date.now() + (r.status === 429 ? 30_000 : 600_000);
          continue;
        }
        if (!r.ok) throw new Error(`chart ${map}: ${r.status}`);
        const file = map < 0 ? new TextEncoder().encode(toOsuFile(await r.text())) : new Uint8Array(await r.arrayBuffer());
        const c = this.engine.rateOsu(file, [rate]);
        const rating: OsuRating = [map, rate, c.notes, c.eligible, toRow(c.rates[0]), c.print];
        sql.exec("INSERT OR REPLACE INTO ratings (map, rate, rating) VALUES (?, ?, ?)", map, rate, JSON.stringify(rating));
        sql.exec("DELETE FROM wanted WHERE map = ? AND rate = ?", map, rate);
      } catch (error) {
        console.error(String(error));
        sql.exec("UPDATE wanted SET tries = tries + 1 WHERE map = ? AND rate = ?", map, rate);
      }
    }
    const left = (which: string) => sql.exec(`SELECT 1 FROM wanted WHERE tries < ? AND map ${which} 0 LIMIT 1`, TRIES).toArray().length > 0;
    if (left(">") || (left("<") && this.room() > 0)) await this.ctx.storage.setAlarm(Date.now() + 500);
    else if (left("<")) await this.ctx.storage.setAlarm(Math.max(this.pause, (this.asked[0] ?? 0) + 60_000, Date.now() + 1000));
  }
}

export const chartFile = (map: number | string) =>
  fetch(`https://osu.ppy.sh/osu/${map}`, { headers: { "user-agent": "etterna-dan" }, cf: { cacheEverything: true, cacheTtlByStatus: { "200-299": 30 * 86400, "300-599": 0 } } } as RequestInit);

const quaverFile = (map: number, env: Env) =>
  fetch(`${env.QUAVER_HOST ?? "https://api.quavergame.com"}/v2/download/map/${map}`, { headers: { "user-agent": "etterna-dan", "x-client-secret": env.QUAVER_SECRET ?? "" } });
