import { DurableObject } from "cloudflare:workers";
// @ts-ignore: wrangler gives .bin files as an ArrayBuffer
import charts from "../web/public/calc/charts.bin";
import { ACC_SKILLS, measured } from "../web/src/calc/clean.ts";
import { gunzip, Table } from "../web/src/calc/table.ts";
import { canCount, checkedPlays, compact, ownPlay, ratedAt, readOwn, withChecked, type OsuPlay, type OsuPlayer } from "../web/src/osu/scores.ts";
import { compact as compactQuaver, type QuaverPlayer } from "../web/src/quaver/scores.ts";
import type { Entry } from "../web/src/ui/contract.ts";
import { readBio, readSpread } from "../web/src/etterna/online.ts";
import { chartFile, Rater } from "./rater.ts";
import { osuEntry, verify, verifyBoth } from "./verify.ts";

export { Rater };

export interface Env { BOARD: DurableObjectNamespace<Board>; RATER: DurableObjectNamespace<Rater>; SITES: string; ADMIN_KEY?: string; /** osu! OAuth client, for its public API */ OSU_ID?: string; OSU_SECRET?: string; /** Another host to ask, for tests */ OSU_HOST?: string; /** Quaver application, for its chart files */ QUAVER_SECRET?: string; QUAVER_HOST?: string }
type Answer = { status: number; body: unknown };

const MINUTE = 60_000;
/** EtternaOnline allows 60 requests a minute and a player takes up to 11; replays take 16 */
const PER_MINUTE = 4, WAITING = 6, PER_VISITOR = 20, FRESH = 5 * MINUTE;
/** osu! asks apps to stay under 60 requests a minute; a player takes 3 */
const OSU_PER_MINUTE = 15;
/** A player takes 5 of Quaver's 100 requests a minute; its charts take most of the others */
const QUAVER_PER_MINUTE = 7, QUAVER_PAGES = 4;
/** Looks at a player whose charts are being rated before what is there is taken: hours, for a long queue */
const LOOKS = 1000;
/** Maps from a player's own list: how many at a time and how often osu! is asked, how many a player can send and have, and tries for each */
const CHECKS = 4, CHECKS_EVERY = 10_000, CHECK_TRIES = 3, SENT = 150, KEPT = 600;
/** How often each osu! player on the board is asked for new plays (osu! lists those of the last 24 hours), and the least time between two players */
const TRACK_EVERY = 4 * 60 * MINUTE, TRACK_GAP = 10_000;
/** Replays measured at a time, how often, and how often one is tried */
const REPLAYS = 4, REPLAYS_EVERY = 15_000, REPLAY_TRIES = 3;

export class Board extends DurableObject<Env> {
  private table: Promise<Table> | null = null;
  private queue: Promise<unknown> = Promise.resolve();
  private waiting = 0;
  private started: number[] = [];
  private visitors = new Map<string, number[]>();
  private osuStarted: number[] = [];
  private osuKept = new Map<string, { at: number; player: OsuPlayer }>();
  private quaverStarted: number[] = [];
  private quaverKept = new Map<string, { at: number; player: OsuPlayer }>();
  private token: { value: string; until: number } | null = null;

  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    ctx.storage.sql.exec("CREATE TABLE IF NOT EXISTS players (name TEXT PRIMARY KEY COLLATE NOCASE, at INTEGER NOT NULL, entry TEXT NOT NULL)");
    // tries counts the looks at a link whose osu! charts aren't all rated yet; NULL when it's finished
    ctx.storage.sql.exec("CREATE TABLE IF NOT EXISTS links (etterna TEXT PRIMARY KEY COLLATE NOCASE, osu_id INTEGER NOT NULL UNIQUE, osu_name TEXT NOT NULL, tries INTEGER)");
    // players who joined with an osu! name alone; tries as above
    ctx.storage.sql.exec("CREATE TABLE IF NOT EXISTS osu_players (id INTEGER PRIMARY KEY, name TEXT NOT NULL COLLATE NOCASE, at INTEGER NOT NULL, entry TEXT NOT NULL, tries INTEGER)");
    // spreads of the tightest runs, from their replays; ms is NULL until measured, place is where it stands in its player's list
    ctx.storage.sql.exec("CREATE TABLE IF NOT EXISTS replays (id INTEGER PRIMARY KEY, name TEXT NOT NULL COLLATE NOCASE, ms REAL, tries INTEGER NOT NULL DEFAULT 0, place INTEGER NOT NULL DEFAULT 0)");
    // maps outside an osu! player's top 200 that they say they played, and what osu! says about it; todo is 1 until osu! is asked
    ctx.storage.sql.exec("CREATE TABLE IF NOT EXISTS checks (osu_id INTEGER, map INTEGER, plays TEXT NOT NULL DEFAULT '[]', todo INTEGER NOT NULL DEFAULT 1, tries INTEGER NOT NULL DEFAULT 0, PRIMARY KEY (osu_id, map)) WITHOUT ROWID");
    // plays on unranked maps from a player's own scores.db; todo is 1 until osu! has told what the map is
    ctx.storage.sql.exec("CREATE TABLE IF NOT EXISTS owns (osu_id INTEGER, map INTEGER, rate INTEGER, play TEXT NOT NULL, todo INTEGER NOT NULL DEFAULT 1, tries INTEGER NOT NULL DEFAULT 0, PRIMARY KEY (osu_id, map, rate)) WITHOUT ROWID");
    // the best play on each chart and rate that osu! listed as recent, and when each player was last asked about
    ctx.storage.sql.exec("CREATE TABLE IF NOT EXISTS saved (osu_id INTEGER, map INTEGER, rate INTEGER, play TEXT NOT NULL, PRIMARY KEY (osu_id, map, rate)) WITHOUT ROWID");
    ctx.storage.sql.exec("CREATE TABLE IF NOT EXISTS tracked (osu_id INTEGER PRIMARY KEY, at INTEGER NOT NULL)");
    ctx.storage.sql.exec("CREATE TABLE IF NOT EXISTS removed (name TEXT PRIMARY KEY COLLATE NOCASE)");
    void ctx.blockConcurrencyWhile(async () => { if ((await ctx.storage.getAlarm()) == null) await ctx.storage.setAlarm(Date.now() + 1000); });
  }

  list(): Entry[] {
    const sql = this.ctx.storage.sql;
    const spreads = new Map(sql.exec("SELECT id, ms FROM replays WHERE ms IS NOT NULL").toArray().map((r) => [r.id as number, r.ms as number]));
    return sql.exec("SELECT entry FROM players UNION ALL SELECT entry FROM osu_players").toArray().map((r) => {
      const entry = JSON.parse(r.entry as string) as Entry;
      // rows from before accuracy had Etterna's skillsets get it when they are worked out again
      return { ...entry, acc: entry.acc?.skills?.length === ACC_SKILLS.length ? measured(entry.acc, spreads) : undefined };
    });
  }

  private replaysAt = 0;
  /** Measures a few of the replays that are waiting. A replay never changes, so each is asked for once. */
  private async measure() {
    const sql = this.ctx.storage.sql;
    if (Date.now() < this.replaysAt + REPLAYS_EVERY) return;
    const some = sql.exec("SELECT id, name FROM replays WHERE ms IS NULL AND tries < ? ORDER BY tries, place LIMIT ?", REPLAY_TRIES, REPLAYS).toArray() as { id: number; name: string }[];
    if (!some.length) return;
    this.replaysAt = Date.now();
    for (const { id, name } of some) {
      const ms = await readSpread(name, id).catch((e) => { console.error(String(e)); return null; });
      sql.exec("UPDATE replays SET ms = ?, tries = tries + 1 WHERE id = ?", ms, id);
    }
  }

  /** Maps a logged in osu! player has scores on outside their top 200. Only the numbers come from them: the scores are asked from osu!. Unranked maps have no scores there, so those plays are taken as they are. */
  async check(pass: unknown, maps: unknown, sent: unknown, visitor: string): Promise<Answer> {
    const who = await this.whoIs(pass);
    if (!who) return { status: 401, body: { error: "Log in with osu! again." } };
    const list = Array.isArray(maps) ? [...new Set(maps)].filter((m): m is number => Number.isInteger(m) && m > 0 && m < 1e9).slice(0, SENT) : [];
    const own = readOwn(sent, SENT);
    if (!list.length && !own.length) return { status: 400, body: { error: "There are no 4K plays in those files that osu! has the charts of." } };
    const sql = this.ctx.storage.sql;
    // they need a row first; making one also counts the visitor's try
    const has = sql.exec("SELECT 1 FROM links WHERE osu_id = ? UNION ALL SELECT 1 FROM osu_players WHERE id = ?", who.id, who.id).toArray().length;
    if (has ? this.tooMany(visitor) : false) return { status: 429, body: { error: "That's a lot of tries. Try again in ten minutes." } };
    if (!has) { const row = await this.joinOsu(who, visitor); if (row.status !== 200) return row; }
    let room = KEPT - Number(sql.exec("SELECT COUNT(*) AS n FROM checks WHERE osu_id = ?", who.id).one().n);
    // pressed again while they are being asked: the ones already answered stay answered
    const busy = sql.exec("SELECT 1 FROM checks WHERE osu_id = ? AND todo = 1 LIMIT 1", who.id).toArray().length > 0;
    for (const map of list) {
      const there = sql.exec("SELECT 1 FROM checks WHERE osu_id = ? AND map = ?", who.id, map).toArray().length;
      if (there) busy || sql.exec("UPDATE checks SET todo = 1, tries = 0 WHERE osu_id = ? AND map = ?", who.id, map);
      else if (room-- > 0) sql.exec("INSERT INTO checks (osu_id, map) VALUES (?, ?)", who.id, map);
    }
    if (own.length) {
      sql.exec("DELETE FROM owns WHERE osu_id = ?", who.id);
      for (const p of own) sql.exec("INSERT INTO owns (osu_id, map, rate, play) VALUES (?, ?, ?, ?)", who.id, p[0], p[1], JSON.stringify(p));
    }
    await this.ctx.storage.setAlarm(Date.now() + 1000);
    const todo = Number(sql.exec("SELECT COUNT(*) AS n FROM checks WHERE todo = 1").one().n);
    return { status: 200, body: { maps: list.length, own: own.length, minutes: Math.max(1, Math.ceil((todo / CHECKS) * (CHECKS_EVERY / MINUTE))) } };
  }

  private trackedAt = 0;
  /** The osu! player who was asked about longest ago, and when their turn is */
  private nextTracked(): { id: number; due: number } | null {
    const one = this.ctx.storage.sql.exec("SELECT p.id, COALESCE(t.at, 0) AS at FROM (SELECT osu_id AS id FROM links UNION SELECT id FROM osu_players) p LEFT JOIN tracked t ON t.osu_id = p.id ORDER BY at LIMIT 1").toArray()[0];
    return one ? { id: one.id as number, due: Math.max((one.at as number) + TRACK_EVERY, this.trackedAt + TRACK_GAP) } : null;
  }

  /** Saves one player's new plays. Only what beats the play already saved is kept, and only what can count. */
  private async track() {
    const sql = this.ctx.storage.sql, one = this.nextTracked();
    if (!this.env.OSU_ID || !one || one.due > Date.now()) return;
    this.trackedAt = Date.now();
    // also when osu! doesn't answer, so one player can't hold up the others
    sql.exec("INSERT OR REPLACE INTO tracked (osu_id, at) VALUES (?, ?)", one.id, Date.now());
    try {
      const found: OsuPlay[] = [];
      for (let offset = 0; offset < 300; offset += 100) {
        const page = (await this.askOsu(`users/${one.id}/scores/recent?mode=mania&include_fails=0&limit=100&offset=${offset}`)) ?? [];
        found.push(...compact(page));
        if (page.length < 100) break;
      }
      let better = false;
      // they may have left the board while osu! was answering
      if (!sql.exec("SELECT 1 FROM links WHERE osu_id = ? UNION ALL SELECT 1 FROM osu_players WHERE id = ?", one.id, one.id).toArray().length) return;
      for (const play of withChecked([], found.filter(canCount))) {
        const [map, rate] = ratedAt(play);
        const old = sql.exec("SELECT play FROM saved WHERE osu_id = ? AND map = ? AND rate = ?", one.id, map, rate).toArray()[0];
        if (old && withChecked([JSON.parse(old.play as string)], [play])[0] !== play) continue;
        sql.exec("INSERT OR REPLACE INTO saved (osu_id, map, rate, play) VALUES (?, ?, ?, ?)", one.id, map, rate, JSON.stringify(play));
        better = true;
      }
      if (better) this.checked(one.id);
    } catch (error) { console.error(String(error)); }
  }

  private checkedAt = 0;
  /** Asks osu! about a few of those maps; when a player's last one is done, their dan is worked out again */
  private async checkSome() {
    const sql = this.ctx.storage.sql;
    if (Date.now() < this.checkedAt + CHECKS_EVERY) return;
    const mine = sql.exec("SELECT osu_id FROM owns WHERE todo = 1 ORDER BY tries LIMIT 1").toArray()[0];
    if (mine) return this.checkOwn(mine.osu_id as number);
    const first = sql.exec("SELECT osu_id FROM checks WHERE todo = 1 ORDER BY tries LIMIT 1").toArray()[0];
    if (!first) return;
    this.checkedAt = Date.now();
    const id = first.osu_id as number;
    const maps = sql.exec("SELECT map FROM checks WHERE osu_id = ? AND todo = 1 ORDER BY tries LIMIT ?", id, CHECKS).toArray().map((r) => r.map as number);
    try {
      const { beatmaps } = await this.askOsu(`beatmaps?${maps.map((m) => `ids[]=${m}`).join("&")}`);
      for (const map of maps) {
        const about = beatmaps.find((b: any) => b.id === map && b.mode === "mania" && b.cs === 4);
        // null when the map has no leaderboard
        const found = about && (await this.askOsu(`beatmaps/${map}/scores/users/${id}/all?ruleset=mania`));
        sql.exec("UPDATE checks SET plays = ?, todo = 0 WHERE osu_id = ? AND map = ?", JSON.stringify(checkedPlays(about, found?.scores ?? [])), id, map);
      }
    } catch (error) {
      console.error(String(error));
      for (const map of maps) sql.exec("UPDATE checks SET tries = tries + 1, todo = CASE WHEN tries + 1 >= ? THEN 0 ELSE todo END WHERE osu_id = ? AND map = ? AND todo = 1", CHECK_TRIES, id, map);
    }
    this.checked(id);
  }

  /** What osu! says the maps of a player's unranked plays are: the title comes from there, and ranked ones aren't taken this way */
  private async checkOwn(id: number) {
    const sql = this.ctx.storage.sql;
    this.checkedAt = Date.now();
    const some = sql.exec("SELECT map, rate, play FROM owns WHERE osu_id = ? AND todo = 1 LIMIT 50", id).toArray() as { map: number; rate: number; play: string }[];
    try {
      const { beatmaps } = await this.askOsu(`beatmaps?${[...new Set(some.map((s) => s.map))].map((m) => `ids[]=${m}`).join("&")}`);
      for (const s of some) {
        const play = ownPlay(JSON.parse(s.play), beatmaps.find((b: any) => b.id === s.map));
        if (play) sql.exec("UPDATE owns SET play = ?, todo = 0 WHERE osu_id = ? AND map = ? AND rate = ? AND play = ?", JSON.stringify(play), id, s.map, s.rate, s.play);
        else sql.exec("DELETE FROM owns WHERE osu_id = ? AND map = ? AND rate = ? AND play = ?", id, s.map, s.rate, s.play);
      }
    } catch (error) {
      console.error(String(error));
      sql.exec("UPDATE owns SET tries = tries + 1 WHERE osu_id = ? AND todo = 1", id);
      sql.exec("DELETE FROM owns WHERE osu_id = ? AND todo = 1 AND tries >= ?", id, CHECK_TRIES);
    }
    this.checked(id);
  }

  /** Works the player's dan out again when nothing of theirs is waiting for osu! any more */
  private checked(id: number) {
    const sql = this.ctx.storage.sql;
    if (sql.exec("SELECT 1 FROM checks WHERE osu_id = ? AND todo = 1 UNION ALL SELECT 1 FROM owns WHERE osu_id = ? AND todo = 1 LIMIT 1", id, id).toArray().length) return;
    this.plays.delete(id);
    this.osuKept.clear();
    sql.exec("UPDATE links SET tries = 0 WHERE osu_id = ?", id);
    sql.exec("UPDATE osu_players SET tries = 0 WHERE id = ?", id);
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

  /** Puts an osu! player on the board, or on the way there: the dan follows when their charts are rated */
  private async joinOsu(who: { id: number; name: string }, visitor: string): Promise<Answer> {
    const sql = this.ctx.storage.sql;
    const kept = sql.exec("SELECT entry FROM osu_players WHERE id = ? AND at > ?", who.id, Date.now() - FRESH).toArray()[0];
    if (kept) return { status: 200, body: JSON.parse(kept.entry as string) };
    const found = await this.osu(who.name, visitor);
    if (found.status !== 200) return found;
    const player = found.body as OsuPlayer;
    if (player.id !== who.id) return { status: 422, body: { error: "Your osu! name has changed. Log out and log in again." } };
    if (sql.exec("SELECT 1 FROM removed WHERE name = ?", `osu:${player.id}`).toArray().length) return { status: 422, body: { error: `${player.name} was removed from the leaderboard.` } };
    // someone who connected both accounts has one row
    const link = sql.exec("SELECT etterna FROM links WHERE osu_id = ?", player.id).toArray()[0];
    if (link) return this.join(link.etterna as string, visitor);
    try {
      const { known, missing } = await this.rater().ratings(player.plays.map(ratedAt));
      const entry = osuEntry(player, known, missing > 0);
      if (!missing && entry.dan == null) return { status: 422, body: { error: `${player.name} has no dan yet: it takes 4 plays that count, each on a different chart.` } };
      if (missing) {
        // keep showing the last dan until the new one is ready
        const old = sql.exec("SELECT entry FROM osu_players WHERE id = ?", player.id).toArray()[0];
        if (old) { const before = JSON.parse(old.entry as string) as Entry; entry.dan = entry.osu!.dan = before.dan; entry.skills = entry.osu!.skills = before.skills; }
        await this.ctx.storage.setAlarm(Date.now() + 1000);
      }
      this.saveOsu(player.id, entry, missing ? 0 : null);
      return { status: 200, body: entry };
    } catch (error) { return { status: 422, body: { error: (error as Error).message } }; }
  }

  private saveOsu(id: number, entry: Entry, tries: number | null) {
    this.ctx.storage.sql.exec("INSERT OR REPLACE INTO osu_players (id, name, at, entry, tries) VALUES (?, ?, ?, ?, ?)", id, entry.name, entry.at, JSON.stringify(entry), tries);
  }

  private rater() { return this.env.RATER.get(this.env.RATER.idFromName("rater")); }

  /** Plays of the players being rated, so looking again doesn't ask osu! again */
  private plays = new Map<number, { at: number; player: OsuPlayer }>();
  private async playsOf(id: number): Promise<OsuPlayer> {
    for (const [k, v] of this.plays) if (v.at < Date.now() - 30 * MINUTE) this.plays.delete(k);
    const kept = this.plays.get(id);
    if (kept) return kept.player;
    const player = await this.best(id);
    this.plays.set(id, { at: Date.now(), player });
    return player;
  }

  /** Counts a visitor's try. Addresses stay in memory and are forgotten after ten minutes. */
  private tooMany(visitor: string): boolean {
    if (visitor === "owner") return false;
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
      const player = await this.best(`@${encodeURIComponent(name)}`);
      if (!player) return { status: 404, body: { error: `osu! has no player called ${name}.` } };
      player.known = (await this.env.RATER.get(this.env.RATER.idFromName("rater")).ratings(player.plays.map(ratedAt))).known;
      this.osuKept.set(id, { at: now, player });
      return { status: 200, body: player };
    } catch (error) {
      console.error(error);
      return { status: 502, body: { error: "osu! didn't answer. Try again in a minute." } };
    }
  }

  /** A Quaver player's best 200 plays in 4K. Asked again while charts are being rated: the plays are kept, so only the ratings are new. */
  async quaver(name: string, visitor: string): Promise<Answer> {
    if (!this.env.QUAVER_SECRET) return { status: 503, body: { error: "Quaver names aren't set up on this site yet." } };
    const now = Date.now(), id = name.toLowerCase();
    for (const [k, v] of this.quaverKept) if (v.at < now - 30 * MINUTE) this.quaverKept.delete(k);
    let player = this.quaverKept.get(id)?.player;
    if (!player) {
      if (this.tooMany(visitor)) return { status: 429, body: { error: "That's a lot of names. Try again in ten minutes." } };
      this.quaverStarted = this.quaverStarted.filter((t) => t > now - MINUTE);
      if (this.quaverStarted.length >= QUAVER_PER_MINUTE) return { status: 503, body: { error: "Many players are asking right now. Try again in a minute." } };
      this.quaverStarted.push(now);
      try {
        const found = await this.askQuaver(`user/${encodeURIComponent(name)}`);
        if (!found?.user) return { status: 404, body: { error: `Quaver has no player called ${name}.` } };
        const { id: who, username, country } = found.user;
        const pages = await Promise.all(Array.from({ length: QUAVER_PAGES }, (_, page) => this.askQuaver(`user/${who}/scores/1/best?page=${page}`)));
        player = { id: who, name: username, country: country && country !== "XX" ? country : null, plays: compactQuaver(pages.flatMap((p) => p?.scores ?? [])) };
        for (const k of [id, username.toLowerCase()]) this.quaverKept.set(k, { at: now, player });
      } catch (error) {
        console.error(String(error));
        return { status: 502, body: { error: "Quaver didn't answer. Try again in a minute." } };
      }
    }
    // plays that can't count aren't worth a download
    const { known, missing } = await this.rater().ratings(player.plays.filter((p) => !p[7] && p[4] >= 70).map((p) => [-p[0], p[4]]));
    return { status: 200, body: { ...player, known, missing } satisfies QuaverPlayer };
  }

  private async askQuaver(path: string): Promise<any> {
    const r = await fetch(`${this.env.QUAVER_HOST ?? "https://api.quavergame.com"}/v2/${path}`, { headers: { "user-agent": "etterna-dan", accept: "application/json" } });
    if (r.status === 404) return null;
    if (!r.ok) throw new Error(`Quaver ${path.split("/")[0]}: ${r.status}`);
    return r.json();
  }

  /** An osu! player's 4K plays in their top 200 and the ones checked one by one, by id or by "@name" */
  private async best(who: number): Promise<OsuPlayer>;
  private async best(who: string): Promise<OsuPlayer | null>;
  private async best(who: number | string): Promise<OsuPlayer | null> {
    const user = await this.askOsu(`users/${who}/mania`);
    if (!user) { if (typeof who === "number") throw new Error(`osu! has no player ${who}`); return null; }
    const pages = await Promise.all([0, 100].map((offset) => this.askOsu(`users/${user.id}/scores/best?mode=mania&limit=100&offset=${offset}`)));
    const checked = this.ctx.storage.sql.exec("SELECT plays FROM checks WHERE osu_id = ?", user.id).toArray().flatMap((r) => JSON.parse(r.plays as string) as OsuPlay[]);
    const saved = this.ctx.storage.sql.exec("SELECT play FROM saved WHERE osu_id = ?", user.id).toArray().map((r) => JSON.parse(r.play as string) as OsuPlay);
    const own = this.ctx.storage.sql.exec("SELECT play FROM owns WHERE osu_id = ? AND todo = 0", user.id).toArray().map((r) => JSON.parse(r.play as string) as OsuPlay);
    return { id: user.id, name: user.username, country: user.country_code ?? null, plays: withChecked(compact(pages.flatMap((p) => p ?? [])), [...checked, ...saved, ...own]) };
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
    const link = this.ctx.storage.sql.exec("SELECT osu_name FROM links WHERE etterna = ?", entry.name).toArray()[0];
    if (link) {
      // keep showing the last combined dan until the new one is ready
      const old = this.ctx.storage.sql.exec("SELECT entry FROM players WHERE name = ?", entry.name).toArray()[0];
      const before: Entry | null = old ? JSON.parse(old.entry as string) : null;
      entry.both = before?.both;
      entry.osu = { name: link.osu_name as string, dan: before?.osu?.dan ?? null, skills: before?.osu?.skills, waiting: true };
      this.ctx.storage.sql.exec("UPDATE links SET tries = 0 WHERE etterna = ?", entry.name);
      await this.ctx.storage.setAlarm(Date.now() + 1000);
    }
    this.save(entry);
    if ((await this.ctx.storage.getAlarm()) == null) await this.ctx.storage.setAlarm(Date.now() + 1000);
    return entry;
  }

  private save(entry: Entry) {
    this.ctx.storage.sql.exec("INSERT OR REPLACE INTO players (name, at, entry) VALUES (?, ?, ?)", entry.name, entry.at, JSON.stringify(entry));
    (entry.acc?.tight ?? []).forEach((id, i) => this.ctx.storage.sql.exec("INSERT OR IGNORE INTO replays (id, name, place) VALUES (?, ?, ?)", id, entry.name, i));
  }

  /** Finishes players whose osu! charts were still being rated: one connected player and one osu! player each time */
  async alarm() {
    const sql = this.ctx.storage.sql;
    await this.checkSome();
    await this.track();
    const link = sql.exec("SELECT etterna, osu_id, tries FROM links WHERE tries IS NOT NULL ORDER BY tries LIMIT 1").toArray()[0] as { etterna: string; osu_id: number; tries: number } | undefined;
    if (link) {
      try {
        const osu = await this.playsOf(link.osu_id);
        const { known, missing } = await this.rater().ratings(osu.plays.map(ratedAt));
        if (missing && link.tries < LOOKS) sql.exec("UPDATE links SET tries = tries + 1 WHERE etterna = ?", link.etterna);
        else {
          const table = await (this.table ??= gunzip(new Blob([charts])).then((b) => new Table(b)));
          const row = sql.exec("SELECT entry FROM players WHERE name = ? AND at > ?", link.etterna, Date.now() - 10 * MINUTE).toArray()[0];
          const entry = await verifyBoth(link.etterna, osu, known, table, row && (JSON.parse(row.entry as string) as Entry).acc);
          // it may have been disconnected or taken off the board while this ran
          if (sql.exec("SELECT 1 FROM links WHERE etterna = ? AND osu_id = ?", link.etterna, link.osu_id).toArray().length) {
            this.save(entry);
            sql.exec("UPDATE links SET tries = NULL, osu_name = ? WHERE etterna = ?", osu.name, link.etterna);
          }
        }
      } catch (error) {
        console.error(String(error));
        // give up after a while; the player can add their name again
        const over = link.tries > LOOKS;
        sql.exec("UPDATE links SET tries = ? WHERE etterna = ?", over ? null : link.tries + LOOKS / 5, link.etterna);
        const row = over && sql.exec("SELECT entry FROM players WHERE name = ?", link.etterna).toArray()[0];
        if (row) { const entry = JSON.parse(row.entry as string) as Entry; if (entry.osu) entry.osu.waiting = false; this.save(entry); }
      }
    }
    const one = sql.exec("SELECT id, tries FROM osu_players WHERE tries IS NOT NULL ORDER BY tries LIMIT 1").toArray()[0] as { id: number; tries: number } | undefined;
    if (one) {
      const here = () => sql.exec("SELECT 1 FROM osu_players WHERE id = ?", one.id).toArray().length > 0;
      try {
        const osu = await this.playsOf(one.id);
        const { known, missing } = await this.rater().ratings(osu.plays.map(ratedAt));
        if (missing && one.tries < LOOKS) sql.exec("UPDATE osu_players SET tries = tries + 1 WHERE id = ?", one.id);
        else {
          const entry = osuEntry(osu, known, false);
          if (entry.dan == null) sql.exec("DELETE FROM osu_players WHERE id = ?", one.id);
          else if (here()) this.saveOsu(one.id, entry, null);
        }
      } catch (error) {
        console.error(String(error));
        if (one.tries > LOOKS) sql.exec("DELETE FROM osu_players WHERE id = ?", one.id);
        else sql.exec("UPDATE osu_players SET tries = tries + ? WHERE id = ?", LOOKS / 5, one.id);
      }
    }
    await this.measure();
    const left = Number(sql.exec("SELECT (SELECT COUNT(*) FROM links WHERE tries IS NOT NULL) + (SELECT COUNT(*) FROM osu_players WHERE tries IS NOT NULL) AS n").one().n);
    const unmeasured = sql.exec("SELECT 1 FROM replays WHERE ms IS NULL AND tries < ? LIMIT 1", REPLAY_TRIES).toArray().length;
    const unchecked = sql.exec("SELECT 1 FROM checks WHERE todo = 1 UNION ALL SELECT 1 FROM owns WHERE todo = 1 LIMIT 1").toArray().length;
    const next = [...(left ? [Date.now() + 10_000 / left] : []), ...(unmeasured ? [this.replaysAt + REPLAYS_EVERY] : []), ...(unchecked ? [this.checkedAt + CHECKS_EVERY] : []), ...(this.env.OSU_ID ? [this.nextTracked()?.due ?? []].flat() : [])];
    if (next.length) await this.ctx.storage.setAlarm(Math.max(Date.now() + 1000, Math.min(...next)));
  }

  // Accounts. Logging in with osu! gives the browser a signed note saying which osu! account it is.
  // The same key makes the code a player puts in their EtternaOnline bio, so nothing has to be kept.

  private async sign(text: string): Promise<string> {
    let secret = await this.ctx.storage.get<string>("key");
    if (!secret) await this.ctx.storage.put("key", (secret = [...crypto.getRandomValues(new Uint8Array(32))].map((b) => b.toString(16).padStart(2, "0")).join("")));
    const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
    return [...new Uint8Array(await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(text)))].map((b) => b.toString(16).padStart(2, "0")).join("");
  }

  private async whoIs(pass: unknown): Promise<{ id: number; name: string } | null> {
    const [body, mark, rest] = typeof pass === "string" && pass.length < 1000 ? pass.split(".") : [];
    if (!body || !mark || rest !== undefined) return null;
    if (!same(await this.sign(`pass:${body}`), mark)) return null;
    const { id, name, until } = JSON.parse(decodeURIComponent(atob(body)));
    return until > Date.now() ? { id, name } : null;
  }

  /** Turns the code osu! sent back after a login into a pass; the osu! token itself is thrown away */
  async login(code: string, callback: string): Promise<string | null> {
    const host = this.env.OSU_HOST ?? "https://osu.ppy.sh";
    const r = await fetch(`${host}/oauth/token`, { method: "POST", headers: { "content-type": "application/json", accept: "application/json" }, body: JSON.stringify({ client_id: Number(this.env.OSU_ID), client_secret: this.env.OSU_SECRET, code, grant_type: "authorization_code", redirect_uri: callback }) });
    if (!r.ok) { console.error(`osu! login: ${r.status}`); return null; }
    const { access_token } = (await r.json()) as { access_token: string };
    const me = await fetch(`${host}/api/v2/me/mania`, { headers: { authorization: `Bearer ${access_token}`, accept: "application/json" } });
    if (!me.ok) return null;
    const { id, username } = (await me.json()) as { id: number; username: string };
    const body = btoa(encodeURIComponent(JSON.stringify({ id, name: username, until: Date.now() + 30 * 86400_000 })));
    return `${body}.${await this.sign(`pass:${body}`)}`;
  }

  /** The same for an EtternaOnline account, proven with a code in its bio */
  private async whoIsEtterna(pass: unknown): Promise<string | null> {
    const [body, mark, rest] = typeof pass === "string" && pass.length < 1000 ? pass.split(".") : [];
    if (!body || !mark || rest !== undefined || !same(await this.sign(`etterna:${body}`), mark)) return null;
    const { name, until } = JSON.parse(decodeURIComponent(atob(body)));
    return until > Date.now() ? name : null;
  }

  /**
   * step "code": what to put in the EtternaOnline bio. "check": look for it there, and give a pass.
   * The code is made from a secret only this browser has, so seeing it in someone's bio is no use.
   */
  async bio(step: string, name: string, secret: string, visitor: string): Promise<Answer> {
    if (this.tooMany(visitor)) return { status: 429, body: { error: "That's a lot of tries. Try again in ten minutes." } };
    try {
      const player = await readBio(name);
      const code = `dan-${(await this.sign(`bio:${secret}:${player.name}`)).slice(0, 10)}`;
      if (step === "code") return { status: 200, body: { name: player.name, code } };
      if (!player.bio.includes(code)) return { status: 422, body: { error: `The code isn't in ${player.name}'s bio yet. Save the bio and try again.` } };
      const body = btoa(encodeURIComponent(JSON.stringify({ name: player.name, until: Date.now() + 30 * 86400_000 })));
      return { status: 200, body: { name: player.name, pass: `${body}.${await this.sign(`etterna:${body}`)}` } };
    } catch (error) { return { status: 422, body: { error: (error as Error).message } }; }
  }

  /** What a logged in player does with their own row. "join": add or update it, one row for both when both are proven. "undo": take the games apart. "leave": off the board. */
  async own(step: string, osuPass: unknown, etternaPass: unknown, visitor: string): Promise<Answer> {
    const osu = await this.whoIs(osuPass), etterna = await this.whoIsEtterna(etternaPass);
    if (!osu && !etterna) return { status: 401, body: { error: "Log in again." } };
    const sql = this.ctx.storage.sql;
    const link = (osu && sql.exec("SELECT etterna, osu_id FROM links WHERE osu_id = ?", osu.id).toArray()[0]) || (etterna && sql.exec("SELECT etterna, osu_id FROM links WHERE etterna = ?", etterna).toArray()[0]);
    if (step === "join") {
      if (osu && etterna) return link && link.osu_id === osu.id && String(link.etterna).toLowerCase() === etterna.toLowerCase() ? this.join(etterna, visitor) : this.tie(etterna, osu, visitor);
      if (etterna) return this.join(etterna, visitor);
      return link ? this.join(link.etterna as string, visitor) : this.joinOsu(osu!, visitor);
    }
    if (link) {
      sql.exec("DELETE FROM links WHERE osu_id = ?", link.osu_id);
      if (step === "leave") { sql.exec("DELETE FROM players WHERE name = ?", link.etterna); sql.exec("DELETE FROM replays WHERE name = ?", link.etterna); }
      else this.forgetOsu(link.etterna as string);
    }
    if (step === "leave") {
      const id = osu?.id ?? (link ? link.osu_id : null);
      if (id) { sql.exec("DELETE FROM osu_players WHERE id = ?", id); sql.exec("DELETE FROM checks WHERE osu_id = ?", id); sql.exec("DELETE FROM owns WHERE osu_id = ?", id); sql.exec("DELETE FROM saved WHERE osu_id = ?", id); sql.exec("DELETE FROM tracked WHERE osu_id = ?", id); }
      if (etterna) { sql.exec("DELETE FROM players WHERE name = ?", etterna); sql.exec("DELETE FROM replays WHERE name = ?", etterna); }
    }
    return { status: 200, body: { ok: true } };
  }

  /** Anyone may have a row that is already there worked out again, but only its player can add one */
  async renew(name: string, game: "etterna" | "osu", visitor: string): Promise<Answer> {
    const sql = this.ctx.storage.sql;
    if (game === "etterna" && sql.exec("SELECT 1 FROM players WHERE name = ?", name).toArray().length) return this.join(name, visitor);
    if (game === "osu") {
      const row = sql.exec("SELECT id, name FROM osu_players WHERE name = ? UNION ALL SELECT osu_id, osu_name FROM links WHERE osu_name = ? COLLATE NOCASE", name, name).toArray()[0];
      if (row) return this.joinOsu({ id: row.id as number, name: row.name as string }, visitor);
    }
    return { status: 403, body: { error: "Players add themselves to the leaderboard by logging in. Reload the page if you don't see how." } };
  }

  /** Makes the two accounts one row. One Etterna account and one osu! account at most: the newest wins. */
  private async tie(etterna: string, osu: { id: number; name: string }, visitor: string): Promise<Answer> {
    const sql = this.ctx.storage.sql;
    // the Etterna row first: when that fails, nothing has changed
    const row = await this.join(etterna, visitor);
    if (row.status !== 200) return row;
    const old = sql.exec("SELECT etterna FROM links WHERE osu_id = ? AND etterna != ?", osu.id, etterna).toArray()[0];
    sql.exec("DELETE FROM links WHERE osu_id = ? OR etterna = ?", osu.id, etterna);
    if (old) this.forgetOsu(old.etterna as string);
    sql.exec("INSERT INTO links (etterna, osu_id, osu_name, tries) VALUES (?, ?, ?, 0)", etterna, osu.id, osu.name);
    sql.exec("DELETE FROM osu_players WHERE id = ?", osu.id); // one row for both
    const entry: Entry = { ...(row.body as Entry), both: undefined, osu: { name: osu.name, dan: null, waiting: true } };
    this.save(entry);
    await this.ctx.storage.setAlarm(Date.now() + 1000);
    return { status: 200, body: entry };
  }

  /** The owner's way to connect two rows that are already on the board, or to take them apart again */
  async tieByHand(etterna: string, osu: string | null): Promise<Answer> {
    const sql = this.ctx.storage.sql;
    const row = sql.exec("SELECT name FROM players WHERE name = ?", etterna).toArray()[0];
    if (!row) return { status: 404, body: { error: `${etterna} isn't on the board.` } };
    if (osu == null) {
      sql.exec("DELETE FROM links WHERE etterna = ?", etterna);
      this.forgetOsu(etterna);
      return { status: 200, body: { ok: true } };
    }
    const other = sql.exec("SELECT id, name FROM osu_players WHERE name = ?", osu).toArray()[0];
    if (!other) return { status: 404, body: { error: `${osu} isn't on the board with an osu! name.` } };
    return this.tie(row.name as string, { id: other.id as number, name: other.name as string }, "owner");
  }

  private forgetOsu(etterna: string) {
    const row = this.ctx.storage.sql.exec("SELECT entry FROM players WHERE name = ?", etterna).toArray()[0];
    if (!row) return;
    const { osu, both, ...entry } = JSON.parse(row.entry as string) as Entry;
    this.save(entry);
  }

  /** Takes an osu! player off the board for good */
  removeOsu(name: string) {
    const row = this.ctx.storage.sql.exec("SELECT id FROM osu_players WHERE name = ?", name).toArray()[0];
    if (!row) return;
    this.ctx.storage.sql.exec("DELETE FROM osu_players WHERE id = ?", row.id);
    this.ctx.storage.sql.exec("DELETE FROM checks WHERE osu_id = ?", row.id);
    for (const t of ["owns", "saved", "tracked"]) this.ctx.storage.sql.exec(`DELETE FROM ${t} WHERE osu_id = ?`, row.id);
    this.ctx.storage.sql.exec("INSERT OR IGNORE INTO removed (name) VALUES (?)", `osu:${row.id}`);
  }

  remove(name: string) {
    this.ctx.storage.sql.exec("DELETE FROM replays WHERE name = ?", name);
    this.ctx.storage.sql.exec("DELETE FROM players WHERE name = ?", name);
    for (const t of ["checks", "owns", "saved", "tracked"]) this.ctx.storage.sql.exec(`DELETE FROM ${t} WHERE osu_id IN (SELECT osu_id FROM links WHERE etterna = ?)`, name);
    this.ctx.storage.sql.exec("DELETE FROM links WHERE etterna = ?", name);
    this.ctx.storage.sql.exec("INSERT OR IGNORE INTO removed (name) VALUES (?)", name);
  }
}

/** Compares without telling by time how much was right */
function same(a: string, b: string): boolean {
  let off = a.length ^ b.length;
  for (let i = 0; i < a.length; i++) off |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return !off;
}

/**
 * /osu/login?to=<page on one of our sites> sends the visitor to osu!, which sends them back here with a code.
 * The cookie makes sure the login that comes back is the one this browser started.
 */
async function login(request: Request, env: Env): Promise<Response> {
  const url = new URL(request.url);
  const here = `${url.origin}/osu/login`;
  const go = (to: string, cookie: string) => new Response(null, { status: 302, headers: { location: to, "set-cookie": `login=${cookie}; Path=/osu/login; HttpOnly; Secure; SameSite=Lax`, "cache-control": "no-store", "referrer-policy": "no-referrer" } });
  const page = (text: string | null): URL | null => {
    try { const u = new URL(text ?? ""); u.hash = ""; return env.SITES.split(",").includes(u.origin) ? u : null; } catch { return null; }
  };
  const start = page(url.searchParams.get("to"));
  if (start && env.OSU_ID) {
    const state = crypto.randomUUID();
    const to = new URL(`${env.OSU_HOST ?? "https://osu.ppy.sh"}/oauth/authorize`);
    to.search = new URLSearchParams({ client_id: env.OSU_ID, redirect_uri: here, response_type: "code", scope: "identify", state }).toString();
    return go(to.href, `${state}~${encodeURIComponent(start.href)}; Max-Age=600`);
  }
  const [state, back] = /(?:^|; )login=([^;]+)/.exec(request.headers.get("cookie") ?? "")?.[1].split("~") ?? [];
  const to = page(back ? decodeURIComponent(back) : null);
  if (!to || !state || state !== url.searchParams.get("state")) return new Response("This login is too old. Go back to Etterna Dan and try again.", { status: 400 });
  const code = url.searchParams.get("code");
  const pass = code && (await env.BOARD.get(env.BOARD.idFromName("board")).login(code, here));
  to.hash = pass ? `osu=${encodeURIComponent(pass)}` : "osu=no";
  return go(to.href, "; Max-Age=0");
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const { pathname, searchParams } = new URL(request.url);
    const origin = request.headers.get("origin") ?? "";
    const allowed = env.SITES.split(",").includes(origin);
    const headers: Record<string, string> = { "access-control-allow-origin": allowed ? origin : env.SITES.split(",")[0], vary: "origin", "x-content-type-options": "nosniff" };
    const send = (status: number, body: unknown, more = {}) => Response.json(body, { status, headers: { ...headers, ...more } });
    const visitor = request.headers.get("cf-connecting-ip") ?? "";
    if (pathname === "/osu/login") return login(request, env);
    if (/^\/connect\/(code|check|join|undo|leave|plays)$/.test(pathname) && request.method === "POST") {
      if (!allowed) return send(403, { error: "This is for the Etterna Dan site." });
      const text = await request.text();
      let ask: { maps?: unknown; own?: unknown; osu?: unknown; etterna?: unknown; name?: unknown; secret?: unknown } | null = null;
      try { ask = text.length < (pathname === "/connect/plays" ? 20_000 : 3000) ? JSON.parse(text) : null; } catch { /* answered below */ }
      if (!ask) return send(400, { error: "Reload the page and try again." });
      const step = pathname.slice(9), stub = env.BOARD.get(env.BOARD.idFromName("board"));
      if (step === "code" || step === "check") {
        const name = typeof ask.name === "string" ? ask.name.trim() : "";
        if (!name || name.length > 80) return send(400, { error: "Type an EtternaOnline name." });
        if (typeof ask.secret !== "string" || !/^[0-9a-f]{32}$/.test(ask.secret)) return send(400, { error: "Reload the page and try again." });
        const { status, body } = await stub.bio(step, name, ask.secret, visitor);
        return send(status, body);
      }
      if (step === "plays") {
        const { status, body } = await stub.check(ask.osu, ask.maps, ask.own, visitor);
        return send(status, body);
      }
      const { status, body } = await stub.own(step, ask.osu, ask.etterna, visitor);
      return send(status, body);
    }
    if (pathname === "/quaver") {
      if (!allowed || request.method !== "GET") return send(403, { error: "This is for the Etterna Dan site." });
      const name = (searchParams.get("name") ?? "").trim();
      if (!name || name.length > 80) return send(400, { error: "Type a Quaver name." });
      const { status, body } = await env.BOARD.get(env.BOARD.idFromName("board")).quaver(name, visitor);
      return send(status, body);
    }
    if (pathname.startsWith("/osu")) {
      if (!allowed || request.method !== "GET") return send(403, { error: "This is for the Etterna Dan site." });
      const chart = /^\/osu\/chart\/(\d{1,9})$/.exec(pathname)?.[1];
      if (chart) {
        const r = await chartFile(chart);
        if (!r.ok) return send(502, { error: "osu! didn't give the chart." });
        return new Response(r.body, { headers: { ...headers, "content-type": "text/plain; charset=utf-8", "cache-control": "public, max-age=2592000" } });
      }
      const name = (searchParams.get("name") ?? "").trim();
      if (pathname !== "/osu" || !name || name.length > 80) return send(400, { error: "Type an osu! name." });
      const { status, body } = await env.BOARD.get(env.BOARD.idFromName("board")).osu(name, visitor);
      return send(status, body);
    }
    // the owner connects two rows, or with no osu name takes them apart:
    // curl -X POST -H "authorization: Bearer <ADMIN_KEY>" ".../link?name=...&osu=..."
    if (pathname === "/link" && request.method === "POST") {
      if (!env.ADMIN_KEY || request.headers.get("authorization") !== `Bearer ${env.ADMIN_KEY}`) return send(403, { error: "Not allowed." });
      const { status, body } = await env.BOARD.get(env.BOARD.idFromName("board")).tieByHand(searchParams.get("name") ?? "", searchParams.get("osu"));
      return send(status, body);
    }
    if (pathname !== "/players") return send(404, { error: "Nothing here." });
    const board = env.BOARD.get(env.BOARD.idFromName("board"));

    if (request.method === "GET") return send(200, await board.list(), { "cache-control": "public, max-age=30" });
    // the owner adds an EtternaOnline player: curl -X POST -H "authorization: Bearer <ADMIN_KEY>" ".../players?name=..."
    if (request.method === "POST" && searchParams.get("name")) {
      if (!env.ADMIN_KEY || request.headers.get("authorization") !== `Bearer ${env.ADMIN_KEY}`) return send(403, { error: "Not allowed." });
      const { status, body } = await board.join(searchParams.get("name")!.trim(), "owner");
      return send(status, body);
    }
    if (request.method === "POST") {
      if (!allowed) return send(403, { error: "Players are added from the Etterna Dan site." });
      const text = await request.text();
      let name: unknown, game: unknown;
      try { if (text.length < 1000) ({ name, game } = JSON.parse(text)); } catch { /* answered below */ }
      if (typeof name !== "string" || !name.trim() || name.length > 80) return send(400, { error: `Type an ${game === "osu" ? "osu!" : "EtternaOnline"} name.` });
      const { status, body } = await board.renew(name.trim(), game === "osu" ? "osu" : "etterna", visitor);
      return send(status, body);
    }
    // the owner's way to take someone off, for good:
    // curl -X DELETE -H "authorization: Bearer <ADMIN_KEY>" ".../players?name=..."
    if (request.method === "DELETE") {
      if (!env.ADMIN_KEY || request.headers.get("authorization") !== `Bearer ${env.ADMIN_KEY}`) return send(403, { error: "Not allowed." });
      if (searchParams.get("osu")) await board.removeOsu(searchParams.get("osu")!);
      else await board.remove(searchParams.get("name") ?? "");
      return send(200, { ok: true });
    }
    return send(405, { error: "Not allowed." });
  },
};
