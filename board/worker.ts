import { DurableObject } from "cloudflare:workers";
// @ts-ignore: wrangler gives .bin files as an ArrayBuffer
import charts from "../web/public/calc/charts.bin";
import { gunzip, Table } from "../web/src/calc/table.ts";
import type { Entry } from "../web/src/ui/contract.ts";
import { verify } from "./verify.ts";

interface Env { BOARD: DurableObjectNamespace<Board>; SITES: string; ADMIN_KEY?: string }
type Answer = { status: number; body: unknown };

const MINUTE = 60_000;
/** EtternaOnline allows 60 requests a minute and a player takes up to 8 */
const PER_MINUTE = 7, WAITING = 6, PER_VISITOR = 8, FRESH = 5 * MINUTE;

export class Board extends DurableObject<Env> {
  private table: Promise<Table> | null = null;
  private queue: Promise<unknown> = Promise.resolve();
  private waiting = 0;
  private started: number[] = [];
  private visitors = new Map<string, number[]>();

  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    ctx.storage.sql.exec("CREATE TABLE IF NOT EXISTS players (name TEXT PRIMARY KEY COLLATE NOCASE, at INTEGER NOT NULL, entry TEXT NOT NULL)");
    ctx.storage.sql.exec("CREATE TABLE IF NOT EXISTS removed (name TEXT PRIMARY KEY COLLATE NOCASE)");
  }

  list(): Entry[] {
    return this.ctx.storage.sql.exec("SELECT entry FROM players").toArray().map((r) => JSON.parse(r.entry as string));
  }

  async join(name: string, visitor: string): Promise<Answer> {
    const now = Date.now();
    const kept = this.ctx.storage.sql.exec("SELECT entry FROM players WHERE name = ? AND at > ?", name, now - FRESH).toArray()[0];
    if (kept) return { status: 200, body: JSON.parse(kept.entry as string) };

    // addresses are only counted, in memory, and forgotten after ten minutes
    for (const [v, t] of this.visitors) if (t.every((x) => x < now - 10 * MINUTE)) this.visitors.delete(v);
    const tries = (this.visitors.get(visitor) ?? []).filter((t) => t > now - 10 * MINUTE);
    if (tries.length >= PER_VISITOR) return { status: 429, body: { error: "That's a lot of names. Try again in ten minutes." } };
    this.started = this.started.filter((t) => t > now - MINUTE);
    if (this.waiting >= WAITING || this.started.length >= PER_MINUTE) return { status: 503, body: { error: "Many players are joining right now. Try again in a minute." } };
    this.visitors.set(visitor, [...tries, now]);
    this.started.push(now);

    this.waiting++;
    const turn = this.queue.then(() => this.add(name));
    this.queue = turn.catch(() => {});
    try { return { status: 200, body: await turn }; }
    catch (error) { return { status: 422, body: { error: (error as Error).message } }; }
    finally { this.waiting--; }
  }

  private async add(name: string): Promise<Entry> {
    const table = await (this.table ??= gunzip(new Blob([charts])).then((b) => new Table(b)));
    const entry = await verify(name, table);
    if (this.ctx.storage.sql.exec("SELECT 1 FROM removed WHERE name = ?", entry.name).toArray().length) throw new Error(`${entry.name} was removed from the leaderboard.`);
    this.ctx.storage.sql.exec("INSERT OR REPLACE INTO players (name, at, entry) VALUES (?, ?, ?)", entry.name, entry.at, JSON.stringify(entry));
    return entry;
  }

  remove(name: string) {
    this.ctx.storage.sql.exec("DELETE FROM players WHERE name = ?", name);
    this.ctx.storage.sql.exec("INSERT OR IGNORE INTO removed (name) VALUES (?)", name);
  }
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const { pathname, searchParams } = new URL(request.url);
    const origin = request.headers.get("origin") ?? "";
    const allowed = env.SITES.split(",").includes(origin);
    const headers: Record<string, string> = { "access-control-allow-origin": allowed ? origin : env.SITES.split(",")[0], vary: "origin", "x-content-type-options": "nosniff" };
    const send = (status: number, body: unknown, more = {}) => Response.json(body, { status, headers: { ...headers, ...more } });
    if (pathname !== "/players") return send(404, { error: "Nothing here." });
    const board = env.BOARD.get(env.BOARD.idFromName("board"));

    if (request.method === "GET") return send(200, await board.list(), { "cache-control": "public, max-age=30" });
    if (request.method === "POST") {
      if (!allowed) return send(403, { error: "Players are added from the Etterna Dan site." });
      const text = await request.text();
      let name: unknown;
      try { name = text.length < 1000 && JSON.parse(text).name; } catch { /* answered below */ }
      if (typeof name !== "string" || !name.trim() || name.length > 80) return send(400, { error: "Type an EtternaOnline name." });
      const { status, body } = await board.join(name.trim(), request.headers.get("cf-connecting-ip") ?? "");
      return send(status, body);
    }
    // the owner's way to take someone off, for good:
    // curl -X DELETE -H "authorization: Bearer <ADMIN_KEY>" ".../players?name=..."
    if (request.method === "DELETE") {
      if (!env.ADMIN_KEY || request.headers.get("authorization") !== `Bearer ${env.ADMIN_KEY}`) return send(403, { error: "Not allowed." });
      await board.remove(searchParams.get("name") ?? "");
      return send(200, { ok: true });
    }
    return send(405, { error: "Not allowed." });
  },
};
