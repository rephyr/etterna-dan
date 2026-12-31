import { compact as compactQuaver, toOsuFile, toProfile as toQuaverProfile } from "../web/src/quaver/scores.ts";
import assert from "node:assert/strict";
import { test } from "node:test";
import { accuracyFromJudges, accuracyFromReplay } from "../web/src/calc/accuracy.ts";
import { ACCURACY, danName, PURE } from "../web/src/calc/labels.ts";
import { creditOffset, history, rate, type Chart } from "../web/src/calc/player.ts";
import { packTable, RATES, Table, type ChartRow } from "../web/src/calc/table.ts";
import { pack, unpack } from "../web/src/app/share.ts";
import { explore, fromFiles } from "../web/src/etterna/folder.ts";
import { readEtternaXml, type Score } from "../web/src/etterna/xml.ts";
import { readClean, readOnline, readSpread } from "../web/src/etterna/online.ts";
import { AAA, AAAA, AAAAA, ACC_SKILLS, ASKED, clean, cleanResult, measured, pureOf, SETS, spreadOf, worthOf } from "../web/src/calc/clean.ts";
import { osuAccuracy } from "../web/src/calc/accuracy.ts";
import { combine } from "../web/src/calc/combine.ts";
import { readOsuFiles } from "../web/src/osu/files.ts";
import { osuDb, scoresDb, type TestChart } from "./osu-db.ts";
import { checkedPlays, compact, mapsToCheck, ownPlay, ownPlays, readOwn, toProfile, withChecked, type OsuPlay } from "../web/src/osu/scores.ts";
import { courseOffset, coursePass } from "../web/src/calc/courses.ts";
import { canCount, ratedAt } from "../web/src/osu/scores.ts";
import { explain } from "../web/src/ui/contract.ts";
import { engine } from "../tools/node-engine.ts";

const key = (n: number) => `X${n.toString(16).padStart(12, "0")}${"0".repeat(28)}`;
const xml = (scores: string, name = "Emi &amp; co") => `<?xml version="1.0"?>\n<Stats>\n<GeneralData>\n<DisplayName>${name}</DisplayName></GeneralData><Playlists><Chart Key='Xno' Pack='p' Song='s'/></Playlists>\n<PlayerScores>\n${scores}</PlayerScores></Stats>`;
const score = (o: Partial<Score>): Score => ({ id: "S1", chart: key(1), song: "s", pack: "p", steps: "Hard", rate: 100, when: "2026-01-01 10:00:00", wife: 0.95, judges: [900, 90, 10, 0, 0, 0], passed: true, valid: true, ...o });
const chart = (dan: number, tiles = ["tech"], more = {}): Chart => ({ notes: 1000, eligible: true, at: () => ({ dan, side: "rc", tiles, vibro: false, vibroShare: 0, ...more }) });

test("dan names", () => {
  assert.deepEqual(danName(12.85, "rc"), { level: 13, step: "-", name: "Gamma" });
  assert.equal(danName(9.35, "rc").step, "++");
  assert.equal(danName(12.6, "rc").step, "--");
  assert.equal(danName(25, "rc").name, "Kappa");
  assert.equal(danName(8, "ln").name, "LN 8");
});

test("credit follows Mania Tracker's anchors", () => {
  const near = (a: number | null, b: number) => assert.ok(a != null && Math.abs(a - b) < 1e-9, `${a} is not ${b}`);
  near(creditOffset(0.96, "rc", false), 0);
  near(creditOffset(1, "rc", false), 1.5);
  near(creditOffset(1, "rc", true), 0.75);
  near(creditOffset(0.95, "rc", false), -0.5075);
  near(creditOffset(0.92, "rc", false), -1.25);
  assert.equal(creditOffset(0.909, "rc", false), null);
  near(creditOffset(0.99, "ln", false), 0.3);
});

test("accuracy from counts and from a replay", () => {
  assert.equal(accuracyFromJudges([100, 0, 0, 0, 0, 0]).stable, 1);
  assert.equal(accuracyFromJudges([0, 0, 0, 0, 0, 10]).stable, 0);
  const a = accuracyFromReplay("48 0.010 0\n96 -0.050 1\n144 1.000 2\nH 144 2\nM 10 1\n192 0.110 3")!;
  assert.equal(a.notes, 4);
  assert.ok(Math.abs(a.stable - (300 + 200 + 0 + 50) / 1200) < 1e-9);
});

test("reads Etterna.xml, both kinds of quotes and entities", () => {
  const p = readEtternaXml(xml(`<Chart Key='${key(1)}' Pack="Valedumps '4'" Song='A &amp; B' Steps='Hard'>\n<ScoresAt BestGrade='Tier07' Rate='1.150'>\n<Score Key='Sab'>\n<Grade>Tier07</Grade><SSRNormPercent>0.95</SSRNormPercent><EtternaValid>1</EtternaValid><DateTime>2026-12-25 20:00:00</DateTime><TapNoteScores><Miss>9</Miss><W1>1</W1></TapNoteScores><TNSNormalized><Miss>2</Miss><W5>0</W5><W4>1</W4><W3>5</W3><W2>93</W2><W1>825</W1></TNSNormalized></Score>\n</ScoresAt></Chart>\n`));
  assert.equal(p.name, "Emi & co");
  assert.equal(p.scores.length, 1);
  assert.deepEqual(p.scores[0], { id: "Sab", chart: key(1), song: "A & B", pack: "Valedumps '4'", steps: "Hard", rate: 115, when: "2026-12-25 20:00:00", wife: 0.95, judges: [825, 93, 5, 1, 0, 2], passed: true, valid: true });
  assert.throws(() => readEtternaXml("<html>"), /isn't an Etterna.xml/);
});

test("what counts and what doesn't", () => {
  const charts = new Map(Array.from({ length: 30 }, (_, i) => [key(i), chart(5 + i / 10, i % 2 ? ["tech", "speed"] : ["jack"])]));
  charts.set(key(50), chart(18, ["jack"], { vibro: true }));
  const scores = [...charts.keys()].map((c, i) => score({ chart: c, id: `S${i}` }));
  scores.push(score({ chart: key(29), id: "worse", judges: [700, 200, 100, 0, 0, 0] }), score({ chart: key(3), id: "f", passed: false }), score({ chart: key(3), id: "q", judges: [500, 0, 0, 0, 0, 0] }), score({ chart: key(99), id: "u" }));
  const r = rate(scores, (k) => charts.get(k));
  const by = Object.fromEntries(r.plays.map((p) => [p.score.id, p.status]));
  assert.equal(by.worse, "repeat"); assert.equal(by.f, "failed"); assert.equal(by.q, "unfinished"); assert.equal(by.u, "unknown"); assert.equal(by.S30, "vibro");
  const skill = (id: string) => r.rice.skills.find((s) => s.id === id)!;
  assert.equal(skill("jack").have, 15);
  // speed only ever comes second, so it can't open
  assert.equal(skill("speed").dan, null);
  assert.equal(r.rice.dan, Math.round(((skill("jack").dan! + skill("tech").dan!) / 2) * 100) / 100);
  assert.equal(r.ln.dan, null);
  assert.equal(history(r).length, 1);
});

test("the chart table gives back what went in", () => {
  const row = (n: number): ChartRow => ({ key: key(n * 7919), notes: n + 5, eligible: n % 2 === 0, rates: RATES.map((r, j) => [j === 3 ? null : (n % 15) + r / 100, n % 9 ? "rc" : "ln", n % 3 ? "tech,speed" : "jack", j > 24 ? 1 : 0, j === 5 ? 0.2 : 0]) });
  const rows = Array.from({ length: 500 }, (_, i) => row(i));
  const t = new Table(packTable(rows));
  for (const r of rows) {
    const c = t.get(r.key)!;
    assert.equal(c.notes, r.notes);
    assert.equal(c.eligible, r.eligible);
    RATES.forEach((x, j) => {
      const got = c.at(x)!;
      if (r.rates[j][0] == null) assert.equal(got.dan, null); else assert.ok(Math.abs(got.dan! - r.rates[j][0]!) < 0.0051);
      assert.equal(got.vibro, j > 24);
      assert.equal(got.tiles.join(), r.rates[j][2]);
    });
  }
  assert.equal(t.get(key(5)), undefined);
  assert.equal(t.get(key(1)) ?? t.get("X" + "f".repeat(40)), undefined);
});

test("a shared link comes back the same, and a broken one is refused", async () => {
  const r = rate(Array.from({ length: 9 }, (_, i) => score({ chart: key(i), id: `S${i}`, song: "日本語 <b>" })), (k) => chart(10 + parseInt(k.slice(1, 13), 16) / 10));
  const text = await pack("Emi", r);
  assert.match(text, /^[\w-]+$/);
  const back = (await unpack(text))!;
  assert.equal(back.name, "Emi");
  assert.equal(back.result.rice.dan, r.rice.dan);
  assert.equal(back.result.plays.length, 6);
  assert.equal(back.result.plays[0].score.song, "日本語 <b>");
  assert.equal(await unpack(text.slice(0, 20)), null);
});

test("finds scores in any of the folders people drop", async () => {
  const file = (path: string) => Object.defineProperty(new File(["x"], path.split("/").pop()!), "webkitRelativePath", { value: path });
  const has = async (...p: string[]) => { const f = await explore(fromFiles(p.map(file))); return [f.profiles.length, !!f.replays, !!f.songs]; };
  assert.deepEqual(await has("Etterna/Save/LocalProfiles/00000000/Etterna.xml", "Etterna/Save/ReplaysV2/S1", "Etterna/Songs/p/s/a.sm"), [1, true, true]);
  assert.deepEqual(await has("Save/LocalProfiles/00000000/Etterna.xml", "Save/LocalProfiles/00000001/Etterna.xml", "Save/ReplaysV2/S1"), [2, true, false]);
  assert.deepEqual(await has("LocalProfiles/00000000/Etterna.xml"), [1, false, false]);
  assert.deepEqual(await has("00000000/Etterna.xml"), [1, false, false]);
  assert.deepEqual(await has("Songs/p/s/a.sm"), [0, false, true]);
  const f = await explore(fromFiles(["Songs/Pack/One/a.sm", "Songs/Pack/One/a.ogg", "Songs/Pack/Two/b.ssc"].map(file)));
  const names: string[] = [];
  for await (const x of f.songs!.charts("Pack")) names.push(x.name);
  assert.deepEqual(names, ["a.sm", "b.ssc"]);
});

test("rates a chart in wasm: harder when faster, and the same every time", async () => {
  const rows = Array.from({ length: 60 }, () => ["1000", "0100", "0010", "0001", "0110", "1000", "0001", "0100", "1001", "0010", "0100", "1000", "0011", "0100", "0001", "0010"].join("\n")).join("\n,\n");
  const sm = new TextEncoder().encode(`#TITLE:t;\n#OFFSET:0;\n#BPMS:0=170;\n#STOPS:;\n#NOTES:\ndance-single:\n:\nHard:\n10:\n0,0,0,0,0:\n${rows}\n;`);
  const e = await engine();
  const [c] = e.read(sm);
  assert.equal(c.type, "dance-single");
  assert.match(c.key, /^X[0-9a-f]{40}$/);
  const a = e.rate(0, [100, 130])!;
  assert.ok(a.rates[1].dan! > a.rates[0].dan! + 1, JSON.stringify(a.rates));
  assert.deepEqual(e.rate(0, [100, 130]), a);
});

test("EtternaOnline: any capitals, one row per score, 4K only, clear errors", async (t) => {
  const row = (n: number, o = {}) => ({ key: `S${n}`, rate: 1.15, datetime: "2026-01-01 10:00:00", wife: 95.5, valid: true, grade: "A", marvelous: 9, perfect: 8, great: 7, good: 6, bad: 5, miss: 4, song: { name: "s", packs: [{ name: "p" }] }, chart: { key: key(n), difficulty: "Hard", keys: 4 }, user: { username: "Emi" }, ...o });
  let status = 200;
  t.mock.method(globalThis, "fetch", async (u: string) => {
    if (status !== 200) return new Response("{}", { status });
    if (u.includes("leaderboards")) return Response.json({ data: [{ username: "Yumemii" }, { username: "Emi" }] });
    if (!u.includes("/users/Emi/")) return new Response("{}", { status: 404 });
    const p = Number(/page=(\d+)/.exec(u)![1]);
    return Response.json({ data: [row(p), row(50), row(60, { chart: { key: key(60), keys: 6 } }), row(70, { grade: "F" })], meta: { last_page: 9 } });
  });
  const p = await readOnline(" emi ");
  assert.equal(p.name, "Emi");
  assert.deepEqual(p.scores.map((s) => s.id).sort(), ["S1", "S2", "S3", "S50", "S70"]);
  assert.deepEqual(p.scores[0], { id: "S1", chart: key(1), song: "s", pack: "p", steps: "Hard", rate: 115, when: "2026-01-01 10:00:00", wife: 0.955, judges: [9, 8, 7, 6, 5, 4], passed: true, valid: true, sets: [0, 0, 0, 0, 0, 0, 0] });
  assert.equal(p.scores.find((s) => s.id === "S70")!.passed, false);
  assert.equal((await readOnline("https://etternaonline.com/users/Emi/scores")).name, "Emi");
  await assert.rejects(readOnline("em"), /no player called em\. Close names: Yumemii, Emi/);
  status = 429;
  await assert.rejects(readOnline("Emi"), /too many requests/);
});

test("osu! plays: 4K mania only, rates from mods, changed charts don't count", async () => {
  const play = (id: number, mods: object[], o = {}) => ({ mods, statistics: { perfect: 800, great: 150, good: 30, ok: 10, meh: 5, miss: 5 }, ended_at: "2024-01-08T17:31:56Z", passed: true, beatmap: { id, cs: 4, version: "[4K] X", mode: "mania" }, beatmapset: { title: "T", artist: "A" }, ...o });
  const list = compact([
    play(1, [{ acronym: "DT" }, { acronym: "CL" }]), play(2, [{ acronym: "HT" }]), play(3, [{ acronym: "NC", settings: { speed_change: 1.2 } }]),
    play(4, [{ acronym: "EZ" }]), play(5, [], { beatmap: { id: 5, cs: 7, version: "7K", mode: "mania" } }), play(6, [], { beatmap: { id: 6, cs: 4, version: "x", mode: "osu", convert: true } }),
  ]);
  assert.deepEqual(list.map((p) => [p[0], p[4], p[7]]), [[1, 150, 0], [2, 75, 0], [3, 120, 0], [4, 100, 1]]);
  const { scores } = toProfile({ name: "e", plays: list });
  assert.equal(scores[0].when, "2024-01-08 17:31:56");
  assert.ok(Math.abs(osuAccuracy(scores[0].judges).stable - (300 * 950 + 6000 + 1000 + 250) / 300000) < 1e-12);
  const r = rate(scores, () => chart(10), new Map(scores.map((s) => [s.id, osuAccuracy(s.judges)])));
  assert.deepEqual(r.plays.map((p) => p.status), ["counts", "counts", "counts", "invalid"]);
  const back = (await unpack(await pack("e", rate([1, 2, 3, 4].map((i) => ({ ...scores[0], id: `${i}`, chart: `${i}` })), () => chart(10)))))!;
  assert.equal(back.result.plays[0].score.osu, true);
  assert.throws(() => toProfile({ name: "e", plays: [] }), /no 4K plays/);
});

test("both games together: a chart played in both counts once, other games' charts add up", () => {
  const osu = toProfile({ name: "e", plays: Array.from({ length: 6 }, (_, i) => [i + 1, `Song ${i}`, "[4K] X", "A", 150, "2024-01-01T00:00:00Z", [970, 30, 0, 0, 0, 0], 0] as never) }).scores;
  const etterna = Array.from({ length: 5 }, (_, i) => score({ id: `S${i}`, chart: key(i), song: `song ${i} (Cut Ver.)`, rate: 150 }));
  const of = (dan: number, notes = 1000): Chart => ({ ...chart(dan), notes });
  // song 0 is the same chart; song 1 has other notes and song 2 another dan, so they are different ones
  const charts = new Map<string, Chart>([...etterna.map((s, i): [string, Chart] => [s.chart, of(10)]), ["osu1", of(10.2)], ["osu2", of(10, 700)], ["osu3", of(12)], ["osu4", of(5)], ["osu5", of(5)], ["osu6", of(12)]]);
  const c = combine(etterna, osu, (k) => charts.get(k), new Map());
  const by = Object.fromEntries(c.both.plays.map((p) => [p.score.id, p.status]));
  assert.equal([by.S0, by["osu1-150"]].filter((s) => s === "repeat").length, 1);
  assert.equal(c.both.plays.filter((p) => p.status === "repeat").length, 1);
  assert.equal(c.both.rice.skills.find((s) => s.id === "tech")!.have, 10);
  assert.ok(c.etterna.rice.dan! > 9 && c.osu.rice.dan! > 9 && c.osu.plays.every((p) => p.score.osu));
});

test("Quaver plays: 4K only, rates from the mod bits, changed charts don't count", () => {
  const play = (id: number, modifiers: number, map = {}) => ({ timestamp: "2020-04-19T22:21:07.662Z", modifiers, failed: false, count_marvelous: 960, count_perfect: 38, count_great: 2, count_good: 0, count_okay: 0, count_miss: 0, map: { id, game_mode: 1, artist: "A", title: "T", difficulty_name: "D", ...map } });
  const list = compactQuaver([play(1, 512), play(2, 2 ** 35), play(3, 0), play(4, 2 ** 31 + 2 ** 28), play(5, 2 ** 30), play(6, 0, { game_mode: 2 }), play(7, -1), { ...play(8, 0), map: null }]);
  assert.deepEqual(list.map((p) => [p[0], p[4], p[7]]), [[1, 140, 0], [2, 125, 0], [3, 100, 0], [4, 95, 0], [5, 100, 1], [7, 100, 0]]);
  const { scores } = toQuaverProfile({ name: "q", plays: list });
  assert.equal(scores[0].when, "2020-04-19 22:21:07");
  assert.equal(scores[0].chart, "qua1");
  // three games at once: the same chart in all of them counts once
  const osu = toProfile({ name: "e", plays: [[1, "T", "[4K] X", "A", 100, "2024-01-01T00:00:00Z", [990, 10, 0, 0, 0, 0], 0]] }).scores;
  const c = combine([score({ id: "S1", song: "T", rate: 100 })], osu, () => chart(10), new Map(), scores.filter((s) => s.chart === "qua3"));
  assert.equal(c.both.plays.filter((p) => p.status === "repeat").length, 2);
  assert.equal(c.quaver.plays.length, 1);
});

test(".qua to .osu: holds, mines, missing zeros, key sounds and indented lists", () => {
  const notes = (qua: string) => toOsuFile(qua).split("[HitObjects]\n")[1].trim().split("\n");
  assert.deepEqual(notes("Mode: Keys4\nTimingPoints:\n- Bpm: 120\nHitObjects:\n- Lane: 4\n  KeySounds:\n  - Sample: 1\n    Lane: 2\n- StartTime: 500\n  Lane: 1\n  EndTime: 900\n- StartTime: 700\n  Lane: 2\n  Type: Mine\n"),
    ["448,192,0,1,0,0:0:0:0:", "64,192,500,128,0,900:0:0:0:0:"]);
  assert.deepEqual(notes("Mode: Keys4\r\nHitObjects:\r\n  - StartTime: 680\r\n    Lane: 4\r\n    EndTime: 0\r\n"), ["448,192,680,1,0,0:0:0:0:"]);
  assert.throws(() => toOsuFile("Mode: Keys7\nHitObjects:\n- Lane: 7\n"), /4K/);
});

test("scores.db and osu!.db: 4K mania only, unranked too, by name, with rates, old and new versions", () => {
  const c = (hash: string, id: number, more: Partial<TestChart> = {}): TestChart => ({ hash, id, title: `Song ${id}`, artist: "Ärtist", version: "[4K] X", folder: `${id} Set`, file: `${id}.osu`, status: 4, ...more });
  const charts = [c("a", 1), c("b", 2, { status: 7, version: "Hard" }), c("c", 3, { status: 2 }), c("d", 4, { keys: 7 }), c("e", 5, { mode: 0 }), c("f", 6, { status: 5 }), c("g", 0, { status: 1 }), c("h", 1, { status: 2 })];
  const when = Date.UTC(2020, 1, 3, 4, 5, 6), judges = [900, 80, 10, 5, 3, 2];
  const s = (hash: string, mods = 0, who = "Me") => ({ hash, mods, who, when, judges });
  const buffer = (b: Buffer) => b.buffer.slice(b.byteOffset, b.byteOffset + b.length) as ArrayBuffer;
  const scores = scoresDb([s("a", 576), s("a"), s("a", 1 << 23), s("b", 256), s("c"), s("d"), s("e"), s("f", 2), s("f", 0, "Friend"), s("gone"), s("g"), s("h")]);
  for (const version of [20190101, 20191106, 20250401]) {
    const { profiles, paths } = readOsuFiles(buffer(scores), buffer(osuDb(charts, version)));
    assert.deepEqual(profiles.map((p) => [p.name, p.scores.length]), [["Me", 8], ["Friend", 1]]);
    assert.deepEqual(profiles[0].skipped, { keys: 2, gone: 1 });
    const me = profiles[0].scores;
    assert.deepEqual(me.map((x) => [x.chart, x.rate, x.valid]), [["osu1", 150, true], ["osu1", 100, true], ["osu1", 100, false], ["osu2", 75, true], ["osu3", 100, true], ["osu6", 100, false], ["osu-g", 100, true], ["osu-h", 100, true]]);
    assert.deepEqual(me[0].judges, judges);
    assert.equal(me[0].when, "2020-02-03 04:05:06");
    assert.equal(me[0].song, "Song 1 [4K] X");
    assert.equal(me[3].song, "Song 2 [Hard]");
    assert.ok(Math.abs(me[0].stars! - 5.6) < 1e-4);
    assert.equal(paths.get("osu2"), "Songs/2 Set/2.osu");
  }
  assert.throws(() => readOsuFiles(buffer(scores), buffer(scores)), /osu!\.db/);
  assert.throws(() => readOsuFiles(buffer(Buffer.from("nonsense that is long enough")), buffer(osuDb(charts))), /scores\.db/);
  assert.throws(() => readOsuFiles(buffer(scoresDb([s("d")])), buffer(osuDb(charts))), /no 4K/);
});

test("osu!trainer copies don't take the original's id", () => {
  const buffer = (b: Buffer) => b.buffer.slice(b.byteOffset, b.byteOffset + b.length) as ArrayBuffer;
  const c = (hash: string, id: number, version: string, tags?: string): TestChart => ({ hash, id, version, tags, title: "Song", artist: "Artist", folder: "Set", file: `${hash}.osu`, status: 2 });
  const s = (hash: string) => ({ hash, who: "Me", judges: [900, 90, 10, 0, 0, 0], mods: 0, when: Date.UTC(2026, 0, 1) });
  const charts = [c("a", 5, "x_x 0.75x (116bpm)"), c("b", 5, "x_x"), c("d", 6, "Hard 0.85x (115bpm) OD8"), c("e", 7, "Hard OD8", "jack osutrainer"), c("f", 8, "x_x 0.95x")];
  const { profiles, paths } = readOsuFiles(buffer(scoresDb(charts.map((x) => s(x.hash)))), buffer(osuDb(charts)));
  assert.deepEqual(profiles[0].scores.map((x) => x.chart), ["osu-a", "osu5", "osu-d", "osu-e", "osu8"]);
  assert.equal(paths.get("osu-a"), "Songs/Set/a.osu");
});

test("accuracy dan: every play, by how much of each skillset the chart has", () => {
  const known = (k: string) => (k === key(99) ? undefined : chart(Number.parseInt(k.slice(1, 13), 16)));
  const run = (n: number, o: Partial<Score> = {}) => score({ id: `S${n}${o.wife ?? ""}`, chart: key(n), wife: 0.998, judges: [1000, 0, 0, 0, 0, 0], sets: [10, 20, 5, 0, 0, 0, 0], ...o });
  assert.equal(clean([run(5), run(6), run(7)], known).dan, null);
  const c = clean([run(5), run(6), run(7), run(8), run(8, { wife: 0.9996 }), run(12, { wife: 0.97 }), run(13, { valid: false }), run(99)], known);
  const js = (worthOf(5, 0.998, 1000) + worthOf(6, 0.998, 1000) + worthOf(7, 0.998, 1000) + worthOf(8, 0.998, 1000) + worthOf(8, 0.9996, 1000)) / 5;
  assert.ok(Math.abs(c.skills[1]! - js) < 0.01 && Math.abs(c.skills[0]! - js / 2) < 0.01 && Math.abs(c.skills[2]! - js / 4) < 0.01);
  assert.ok(Math.abs(c.skills[7]! - (4 * pureOf(0.998, 1000) + pureOf(0.9996, 1000)) / 5) < 0.01);
  assert.ok(Math.abs(c.dan! - c.skills.reduce<number>((a, b) => a + (b ?? 0), 0) / 8) < 0.01);
  assert.equal(c.skills.length, ACC_SKILLS.length);
});

test("accuracy dan: jack charts stay out of technical, and the others out of chordjack", () => {
  // Etterna says technical for both
  const runs = [1, 2, 3, 4].map((n) => score({ id: `S${n}`, chart: key(n), wife: 0.998, judges: [1000, 0, 0, 0, 0, 0], sets: [15, 20, 20, 20, 15, 19, 21] }));
  const of = (tile: string) => cleanResult(runs, () => chart(8, [tile]));
  const has = (tile: string) => of(tile).rice.skills.filter((s) => s.dan).map((s) => s.id);
  assert.deepEqual(has("jack"), ["stam", "jackspeed", "chordjack", "pure"]);
  assert.deepEqual(has("tech"), ["stream", "jumpstream", "handstream", "stam", "technical", "pure"]);
  assert.equal(of("jack").plays[0].skills[0], "chordjack");
  assert.equal(of("tech").plays[0].skills[0], "technical");
});

test("EtternaOnline: the clean scores stop where the AAAs do", async (t) => {
  const asked: string[] = [];
  const row = (n: number, wife: number) => ({ key: `S${n}`, rate: 1, datetime: "", wife, valid: true, grade: "AAA", marvelous: 1, perfect: 0, great: 0, good: 0, bad: 0, miss: 0, chart: { key: key(n), keys: 4 } });
  t.mock.method(globalThis, "fetch", async (url: string) => { asked.push(url); return Response.json({ data: asked.length === 1 ? [row(1, 99.98), row(2, 99.8)] : [row(3, 99.7), row(4, 99.69)], meta: { last_page: 9 } }); });
  assert.deepEqual((await readClean("Emi", AAA, 5)).map((s) => s.id), ["S1", "S2", "S3"]);
  assert.equal(asked.length, 2);
  assert.match(asked[0], /sort=-wife/);
});

test("every bit of accuracy counts, and more the tighter it is", () => {
  assert.ok(Math.abs(spreadOf(0.997) - 12.75) < 0.1 && Math.abs(spreadOf(0.96) - 23) < 0.2 && Math.abs(spreadOf(AAAAA) - 4) < 0.1);
  let last = 0;
  for (let w = AAA; w <= 0.9999; w += 0.0001) { const now = worthOf(10, w, 1500); assert.ok(now > last); last = now; }
  assert.ok(worthOf(10, 0.9994, 1500) - worthOf(10, 0.9985, 1500) > 1.5);
  assert.ok(pureOf(0.9999) - pureOf(0.9998) > 3 * (pureOf(0.9971) - pureOf(0.997)));
  assert.ok(worthOf(12, AAA, 1500) > worthOf(6, AAA, 1500) + 5.9);
  assert.ok(worthOf(10, 0.9996, 60) < worthOf(10, 0.9996, 3000));
});

test("no cutoff at a AAA: just under it loses next to nothing, and further down everything", () => {
  const w = (wife: number) => worthOf(12, wife, 1500);
  assert.ok(w(AAA) - w(0.9969) < 0.15 && w(AAA) > w(0.9969));
  assert.ok(Math.abs(w(0.995) - 13.5) < 0.1 && Math.abs(w(0.99) - 8) < 0.2 && w(0.985) < 0);
});

test("the spread from a replay leaves misses out", async (t) => {
  t.mock.method(globalThis, "fetch", async () => Response.json([...Array.from({ length: 100 }, (_, i) => [i, i % 2 ? 6 : -4, 0]), [101, 180, 0]]));
  assert.equal(await readSpread("Emi", 1), 5);
});

test("a player's accuracy page has the same dans as the leaderboard, and says which runs count", () => {
  const known = (k: string) => chart(1 + (Number.parseInt(k.slice(1, 13), 16) % 12), [Number.parseInt(k.slice(1, 13), 16) % 2 ? "jack" : "tech"]);
  const scores = Array.from({ length: 90 }, (_, i) => score({ id: `S${i}`, chart: key(1 + (i % 60)), wife: 0.9965 + (i % 15) / 5000, judges: [1000, 0, 0, 0, 0, 0], sets: SETS.map((_, k) => 5 + ((i + k) % 7)) }));
  const page = cleanResult(scores, known), row = clean(scores, known);
  assert.equal(page.rice.dan, row.dan);
  assert.deepEqual(page.rice.skills.map((s) => s.dan), row.skills);
  assert.deepEqual(page.rice.skills.map((s) => s.id), ACC_SKILLS);
  for (const s of page.rice.skills) assert.equal(page.plays.filter((p) => p.fills?.includes(s.id)).length, 20);
  assert.ok(page.plays.every((p) => p.score.wife >= ASKED));
});


test("pure accuracy is the accuracy alone: AAA 4, AAAA Beta, AAAAA over Kappa", () => {
  assert.ok(Math.abs(pureOf(AAA) - 4) < 0.1 && Math.abs(pureOf(AAAA) - 12) < 0.1);
  assert.equal(danName(pureOf(AAAAA), "rc", PURE).name, "Justice");
  assert.equal(danName(pureOf(0.99992), "rc", PURE).name === "Justice", false);
  const run = (n: number, notes: number) => score({ id: `S${n}`, chart: key(n), wife: 0.997, judges: [notes, 0, 0, 0, 0, 0], sets: [1, 1, 1, 1, 1, 1, 1] });
  const pure = (runs: ReturnType<typeof run>[], dan: number) => clean(runs, (k) => ({ ...chart(dan, ["jack"]), notes: 1000 })).skills.at(-1);
  assert.equal(pure([1, 2, 3, 4].map((n) => run(n, 1000)), 3), pure([1, 2, 3, 4].map((n) => run(n, 1000)), 14));
  // no cutoffs: a chart counts a little more with every note, and an accuracy with every bit
  for (let n = 20; n < 1500; n += 20) assert.ok(pureOf(0.9996, n + 20) > pureOf(0.9996, n));
  for (let w = 0.9999; w < 0.999998; w += 0.000001) assert.ok(pureOf(w + 0.000001, 1000) > pureOf(w, 1000));
});

test("the leaderboard's UR is from the replays of the runs in pure accuracy", () => {
  const c = clean(Array.from({ length: 25 }, (_, i) => score({ id: `S${i}`, chart: key(i + 1), wife: 0.998 + i / 20000, judges: [1000, 0, 0, 0, 0, 0], sets: [1, 1, 1, 1, 1, 1, 1], online: 100 + i })), () => chart(5));
  assert.deepEqual(c.tight, Array.from({ length: 20 }, (_, i) => 124 - i));
  assert.deepEqual(measured(c, new Map([[124, 7], [123, 8], [122, 9], [121, 8], [1, 50]])).spread, { ms: 8, have: 4, need: 20 });
  assert.equal(measured(c, new Map([[124, 7]])).spread!.ms, null);
  assert.equal("tight" in measured(c, new Map()), false);
});

test("osu! plays outside the top 200: which maps are asked about, and what is taken from the answer", () => {
  const play = (n: number, o: Partial<Score> = {}) => score({ id: `a${n}`, chart: `osu${n}`, osu: true, ranked: true, judges: [980, 20, 0, 0, 0, 0], ...o });
  const known = (k: string) => chart(Number(k.slice(3)) % 20, [Number(k.slice(3)) % 2 ? "jack" : "stamina"]);
  const got = mapsToCheck(rate([play(5), play(8), play(7), play(9, { ranked: false }), play(6, { chart: "osu-abc" }), play(11, { judges: [0, 0, 0, 0, 0, 1000] })], known).plays);
  assert.deepEqual(got, [7, 8, 5]);
  assert.equal(mapsToCheck(rate(Array.from({ length: 300 }, (_, i) => play(i + 1)), known).plays).length, 72);
  const map = { id: 7, cs: 4, version: "4K", mode: "mania", beatmapset: { title: "t", artist: "a" } };
  const said = (great: number, mods: { acronym: string }[] = []) => ({ mods, statistics: { perfect: 900, great, ok: 100 - great }, ended_at: "2026-01-01T00:00:00Z", passed: true });
  const plays = checkedPlays(map, [said(50), said(90), said(100, [{ acronym: "EZ" }]), said(10, [{ acronym: "DT" }])]);
  assert.deepEqual(plays.map((p) => [p[0], p[4], p[6][1], p[7]]), [[7, 100, 90, 0], [7, 150, 10, 0]]);
  assert.deepEqual(checkedPlays({ ...map, cs: 7 }, [said(50)]), []);
  assert.deepEqual(checkedPlays(undefined, [said(50)]), []);
  const top: OsuPlay[] = [[7, "t", "4K", "a", 100, "", [900, 95, 0, 5, 0, 0], 0], [1, "t", "4K", "a", 100, "", [1, 0, 0, 0, 0, 0], 0]];
  assert.deepEqual(withChecked(top, plays).map((p) => [p[0], p[4], p[6][1]]), [[7, 100, 95], [1, 100, 0], [7, 150, 10]]);
});

test("why a play is too low", () => {
  const list = [score({ wife: 0.98602, judges: [980, 20, 0, 0, 0, 0], sets: [10, 0, 0, 0, 0, 0, 0] })];
  const [loose] = cleanResult(list, () => chart(10.34)).plays;
  assert.equal(loose.status, "low");
  assert.equal(explain(loose), "98.60% is too far under a AAA (99.70%) to count toward accuracy.");
  const [low] = rate([score({ judges: [300, 300, 200, 100, 50, 50] })], () => chart(10)).plays;
  assert.equal(low.status, "low");
  assert.match(explain(low), /is too far under the 96\.00% pass line\.$/);
});

test("osu! plays on unranked maps: which are sent, and what the server takes", () => {
  const play = (n: number, o: Partial<Score> = {}) => score({ id: `a${n}`, chart: `osu${n}`, osu: true, ranked: false, judges: [980, 20, 0, 0, 0, 0], when: "2026-01-02 03:04:05", ...o });
  const known = (k: string) => chart(Number(k.slice(3)) % 20, [Number(k.slice(3)) % 2 ? "jack" : "stamina"]);
  const got = ownPlays(rate([play(5), play(7), play(9, { ranked: true }), play(8, { ranked: undefined }), play(6, { chart: "osu-abc" }), play(11, { judges: [0, 0, 0, 0, 0, 1000] })], known).plays);
  assert.deepEqual(got.map((p) => p[0]).sort(), [5, 7]);
  const good = got[0];
  assert.deepEqual(readOwn(got, 150), got);
  assert.deepEqual(readOwn([good, good], 150), [good]);
  assert.deepEqual(readOwn([[0, 100, "", good[3]], [5, 120, "", good[3]], [5, 100, "", [1, 2]], [5, 100, "", [-1, 0, 0, 0, 0, 0]], null, "x"], 150), []);
  assert.equal(readOwn([[5, 100, "<b>", good[3]]], 150)[0][2], "");
  assert.deepEqual(readOwn("x", 150), []);
  const map = { id: good[0], cs: 4, version: "4K", mode: "mania", ranked: -2, beatmapset: { title: "t", artist: "a" } };
  const taken = ownPlay(good, map)!;
  assert.deepEqual([taken[0], taken[1], taken[4], taken[8]], [good[0], "t", 100, 1]);
  assert.equal(toProfile({ id: 1, name: "n", country: null, plays: [taken] }).scores[0].own, true);
  for (const no of [{ ...map, ranked: 1 }, { ...map, ranked: 4 }, { ...map, cs: 7 }, { ...map, mode: "osu" }, undefined]) assert.equal(ownPlay(good, no), null);
});

test("a passed dan course is the least the dan can be", () => {
  const near = (a: number | null, b: number) => assert.ok(a != null && Math.abs(a - b) < 1e-9, `${a} is not ${b}`);
  near(courseOffset(0.96, "rc"), 0); near(courseOffset(0.98, "rc"), 0.31); near(courseOffset(1, "rc"), 0.45); near(courseOffset(0.95, "rc"), -0.29);
  assert.equal(courseOffset(0.939, "rc"), null); assert.equal(courseOffset(0.969, "ln"), null);
  const gamma = (o: Partial<Score> = {}) => score({ id: "g", chart: "osu2259548", osu: true, judges: [900, 40, 60, 0, 0, 0], ...o }); // 98%
  assert.deepEqual(coursePass(gamma()), { side: "rc", name: "REFORM Gamma", dan: 13.31 });
  for (const no of [{ nofail: true }, { rate: 75 }, { valid: false }, { chart: "osu1" }, { osu: undefined }]) assert.equal(coursePass(gamma(no)), null);
  const others = Array.from({ length: 10 }, (_, i) => score({ id: `S${i}`, chart: key(i) }));
  const r = rate([...others, gamma()], (k) => (k.startsWith("X") ? chart(10, [parseInt(k.slice(1, 13), 16) % 2 ? "jack" : "tech"]) : undefined));
  assert.equal(r.rice.dan, 13.31); assert.equal(r.rice.course?.name, "REFORM Gamma"); assert.ok(r.rice.skills[0].dan! < 12);
  assert.equal(rate(others, () => chart(15)).rice.course, undefined);
  assert.equal(rate([...others, gamma()], (k) => (k.startsWith("X") ? chart(15) : undefined)).rice.course, undefined);
  assert.equal(rate([gamma()], () => undefined).rice.dan, 13.31);
});

test("a shared link keeps the course", async () => {
  const back = (await unpack(await pack("e", rate([score({ chart: "osu2259548", osu: true })], () => undefined))))!;
  assert.equal(back.result.rice.course?.name, "REFORM Gamma");
});

test("hybrids count on both sides, uploads of one chart once, and HR has its own dan", () => {
  const hybrid = chart(12, ["lnhybrid"], { side: "ln", other: { dan: 10, tiles: ["tech", "speed"] } });
  const plays = Array.from({ length: 5 }, (_, i) => score({ id: `S${i}`, chart: key(i), judges: [1000, 0, 0, 0, 0, 0] }));
  const r = rate(plays, () => hybrid);
  assert.equal(r.plays.length, 10);
  assert.equal(r.ln.dan, 12.7);
  assert.equal(r.rice.skills.find((s) => s.id === "tech")!.dan, 11.5);
  assert.equal(r.rice.skills.find((s) => s.id === "speed")!.have, 0);
  const copies = rate(plays, () => ({ ...chart(10), print: "abc" }));
  assert.equal(copies.plays.filter((p) => p.status === "repeat").length, 4);
  const codes: number[] = [];
  rate([score({ hr: true, rate: 150 })], () => ({ ...chart(10), at: (c) => { codes.push(c); return null; } }));
  assert.equal(codes[0], 1150);
  const api = (mods: string[]) => ({ mods: mods.map((acronym) => ({ acronym })), statistics: { perfect: 9 }, ended_at: "", passed: true, beatmap: { id: 5, cs: 4, version: "v", mode: "mania" }, beatmapset: { title: "t", artist: "a" } });
  const [plain, hr, nf] = compact([api(["CL"]), api(["HR", "DT"]), api(["NF"])]);
  assert.equal(plain.length, 8);
  assert.deepEqual([plain, hr, nf].map(ratedAt), [[5, 100], [5, 1150], [5, 100]]);
  const { scores } = toProfile({ name: "n", plays: [plain, hr, nf] });
  assert.deepEqual(scores.map((s) => [!!s.hr, !!s.nofail]), [[false, false], [true, false], [false, true]]);
});

test("the table keeps hybrids and prints", () => {
  const rates: ChartRow["rates"] = RATES.map((r) => (r === 150 ? [12, "ln", "lnhybrid", 0, 0, [10.5, "tech,speed"]] : [9, "rc", "tech", 0, 0]));
  const t = new Table(packTable([{ key: key(3), notes: 9, eligible: true, rates, print: "00ab12cd34ef" }, { key: key(4), notes: 9, eligible: true, rates }]));
  assert.equal(t.get(key(3))!.print, "00ab12cd34ef"); assert.equal(t.get(key(4))!.print, undefined);
  assert.deepEqual(t.get(key(3))!.at(150)!.other, { dan: 10.5, tiles: ["tech", "speed"] });
  assert.equal(t.get(key(3))!.at(100)!.other, undefined);
});

test("saved plays: only the ones that can count", () => {
  const play = (good: number, changed: 0 | 1 = 0): OsuPlay => [1, "t", "v", "a", 100, "", [good, 0, 0, 0, 0, 100 - good], changed];
  assert.deepEqual([play(97), play(91), play(80), play(99, 1)].map(canCount), [true, true, false, false]);
});
