import { DurableObject } from "cloudflare:workers";
// @ts-ignore: wrangler gives .bin files as an ArrayBuffer
import charts from "../web/public/calc/charts.bin";
import { gunzip, Table } from "../web/src/calc/table.ts";
import { compact, type OsuPlayer } from "../web/src/osu/scores.ts";
import type { Entry } from "../web/src/ui/contract.ts";
import { verify } from "./verify.ts";

interface Env { BOARD: DurableObjectNamespace<Board>; SITES: string; ADMIN_KEY?: string; /** osu! OAuth client, for its public API */ OSU_ID?: string; OSU_SECRET?: string; /** Another host to ask, for tests */ OSU_HOST?: string }
type Answer = { status: number; body: unknown };

const MINUTE = 60_000;
/** EtternaOnline allows 60 requests a minute and a player takes up to 8 */
const PER_MINUTE = 7, WAITING = 6, PER_VISITOR = 8, FRESH = 5 * MINUTE;
/** osu! asks apps to stay under 60 requests a minute; a player takes 3 */
const OSU_PER_MINUTE = 15;

export class Board extends DurableObject<Env> {
  private table: Promise<Table> | null = null;
  private queue: Promise<unknown> = Promise.resolve();
  private waiting = 0;
  private started: number[] = [];
  private visitors = new Map<string, number[]>();
  private osuStarted: number[] = [];
  private osuKept = new Map<string, { at: number; player: OsuPlayer }>();
  private token: { value: string; until: number } | null = null;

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

    if (this.tooMany(visitor)) return { status: 429, body: { error: "That's a lot of names. Try again in ten minutes." } };
    this.started = this.started.filter((t) => t > now - MINUTE);
    if (this.waiting >= WAITING || this.started.length >= PER_MINUTE) return { status: 503, body: { error: "Many players are joining right now. Try again in a minute." } };
    this.started.push(now);

    this.waiting++;
    const turn = this.queue.then(() => this.add(name));
    this.queue = turn.catch(() => {});
    try { return { status: 200, body: await turn }; }
    catch (error) { return { status: 422, body: { error: (error as Error).message } }; }
    finally { this.waiting--; }
  }

  /** Counts a visitor's try. Addresses stay in memory and are forgotten after ten minutes. */
  private tooMany(visitor: string): boolean {
    const now = Date.now();
    for (const [v, t] of this.visitors) if (t.every((x) => x < now - 10 * MINUTE)) this.visitors.delete(v);
    const tries = (this.visitors.get(visitor) ?? []).filter((t) => t > now - 10 * MINUTE);
    if (tries.length >= PER_VISITOR) return true;
    this.visitors.set(visitor, [...tries, now]);
    return false;
  }

  /** A player's best osu!mania plays */
  async osu(name: string, visitor: string): Promise<Answer> {
    if (!this.env.OSU_ID || !this.env.OSU_SECRET) return { status: 503, body: { error: "osu! names aren't set up on this site yet." } };
    const now = Date.now();
    const id = name.toLowerCase();
    for (const [k, v] of this.osuKept) if (v.at < now - FRESH) this.osuKept.delete(k);
    const kept = this.osuKept.get(id);
    if (kept) return { status: 200, body: kept.player };
    if (this.tooMany(visitor)) return { status: 429, body: { error: "That's a lot of names. Try again in ten minutes." } };
    this.osuStarted = this.osuStarted.filter((t) => t > now - MINUTE);
    if (this.osuStarted.length >= OSU_PER_MINUTE) return { status: 503, body: { error: "Many players are asking right now. Try again in a minute." } };
    this.osuStarted.push(now);
    try {
      const user = await this.askOsu(`users/@${encodeURIComponent(name)}/mania`);
      if (!user) return { status: 404, body: { error: `osu! has no player called ${name}.` } };
      const pages = await Promise.all([0, 100].map((offset) => this.askOsu(`users/${user.id}/scores/best?mode=mania&limit=100&offset=${offset}`)));
      const player: OsuPlayer = { name: user.username, country: user.country_code ?? null, plays: compact(pages.flatMap((p) => p ?? [])) };
      this.osuKept.set(id, { at: now, player });
      return { status: 200, body: player };
    } catch (error) {
      console.error(error);
      return { status: 502, body: { error: "osu! didn't answer. Try again in a minute." } };
    }
  }

  private async askOsu(path: string): Promise<any> {
    const host = this.env.OSU_HOST ?? "https://osu.ppy.sh";
    if (!this.token || this.token.until < Date.now()) {
      const r = await fetch(`${host}/oauth/token`, { method: "POST", headers: { "content-type": "application/json", accept: "application/json" }, body: JSON.stringify({ client_id: Number(this.env.OSU_ID), client_secret: this.env.OSU_SECRET, grant_type: "client_credentials", scope: "public" }) });
      if (!r.ok) throw new Error(`osu! token: ${r.status}`);
      const t = (await r.json()) as { access_token: string; expires_in: number };
      this.token = { value: t.access_token, until: Date.now() + (t.expires_in - 300) * 1000 };
    }
    const r = await fetch(`${host}/api/v2/${path}`, { headers: { authorization: `Bearer ${this.token.value}`, accept: "application/json", "x-api-version": "20240529" } });
    if (r.status === 404) return null;
    if (r.status === 401) this.token = null;
    if (!r.ok) throw new Error(`osu! ${path.split("?")[0]}: ${r.status}`);
    return r.json();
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
    const visitor = request.headers.get("cf-connecting-ip") ?? "";
    if (pathname.startsWith("/osu")) {
      if (!allowed || request.method !== "GET") return send(403, { error: "This is for the Etterna Dan site." });
      const chart = /^\/osu\/chart\/(\d{1,9})$/.exec(pathname)?.[1];
      if (chart) {
        const r = await fetch(`https://osu.ppy.sh/osu/${chart}`, { headers: { "user-agent": "etterna-dan" }, cf: { cacheEverything: true, cacheTtlByStatus: { "200-299": 30 * 86400, "300-599": 0 } } });
        if (!r.ok) return send(502, { error: "osu! didn't give the chart." });
        return new Response(r.body, { headers: { ...headers, "content-type": "text/plain; charset=utf-8", "cache-control": "public, max-age=2592000" } });
      }
      const name = (searchParams.get("name") ?? "").trim();
      if (pathname !== "/osu" || !name || name.length > 80) return send(400, { error: "Type an osu! name." });
      const { status, body } = await env.BOARD.get(env.BOARD.idFromName("board")).osu(name, visitor);
      return send(status, body);
    }
    if (pathname !== "/players") return send(404, { error: "Nothing here." });
    const board = env.BOARD.get(env.BOARD.idFromName("board"));

    if (request.method === "GET") return send(200, await board.list(), { "cache-control": "public, max-age=30" });
    if (request.method === "POST") {
      if (!allowed) return send(403, { error: "Players are added from the Etterna Dan site." });
      const text = await request.text();
      let name: unknown;
      try { name = text.length < 1000 && JSON.parse(text).name; } catch { /* answered below */ }
      if (typeof name !== "string" || !name.trim() || name.length > 80) return send(400, { error: "Type an EtternaOnline name." });
      const { status, body } = await board.join(name.trim(), visitor);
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
