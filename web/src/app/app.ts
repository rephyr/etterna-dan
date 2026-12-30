import { accuracyFromReplay, osuAccuracy, type OsuAccuracy } from "../calc/accuracy.ts";
import { combine, exactOsu, type Combined } from "../calc/combine.ts";
import { codeOf, history, rate, type Chart, type Day, type Result } from "../calc/player.ts";
import { Pool } from "../calc/pool.ts";
import { gunzip, RATES, Table, toRate, type RateRow } from "../calc/table.ts";
import { explore, fromEntry, fromFiles, fromHandle, type Folder, type Found } from "../etterna/folder.ts";
import { ASKED, cleanResult } from "../calc/clean.ts";
import { readClean, readOnline, readSpread } from "../etterna/online.ts";
import { readEtternaXml, type Profile } from "../etterna/xml.ts";
import { readOsuFiles } from "../osu/files.ts";
import { mapsToCheck, ownPlays } from "../osu/scores.ts";
import { GAMES, type Actions, type Game, type Mount, type Names, type Shown, type State, type View } from "../ui/contract.ts";
import { board, readOsu, readQuaver, osuChart, takeLogin } from "./board.ts";
import { drop, keep, recall } from "./memory.ts";
import { pack, unpack } from "./share.ts";

const BASE = import.meta.env.BASE_URL;
/** Plays whose replays are read: far more than can count, far fewer than all */
const REPLAYS = 400;
/** Reading score files: on when built with VITE_FILES=1 */
const FILES = !!import.meta.env.VITE_FILES;
/** osu! charts downloaded for a scores.db without its folder: the hardest ones played well */
const DOWNLOADS = 400;

interface Extra { notes: number; eligible: boolean; print?: string; rates: Map<number, RateRow> }
type Added = Partial<Record<Game, Profile>>;
interface Kept { /** Name, game and when it was fetched; `osu` is how older visits said the game */ online?: { name: string; at: number; game?: Game; osu?: boolean }; /** Other games counted together with the first one; older visits kept only osu! */ added?: Added | Profile; profiles: Profile[]; at: number; exact: [string, OsuAccuracy][]; extra: [string, Extra][] }

export function start(root: HTMLElement, mount: Mount) {
  let table: Table | null = null;
  const loading = fetch(`${BASE}calc/charts.bin`).then(async (r) => {
    if (!r.ok) throw new Error(`charts.bin: ${r.status}`);
    table = new Table(await gunzip(await r.blob()));
  });
  loading.catch(() => {}); // told to the visitor when they open a file

  let profiles: Profile[] = [];
  let at = 0;
  let exact = new Map<string, OsuAccuracy>();
  let extra = new Map<string, Extra>();
  let result: Result | null = null;
  let days: Day[] = [];
  let progress: { done: number; total: number } | null = null;
  let found: Found | null = null;
  /** Opens an osu! chart from the visitor's own osu! folder */
  let localChart: ((key: string) => Promise<File | null>) | null = null;
  let pool: Promise<Pool> | null = null;
  let online: Kept["online"];
  let added: Added = {};
  /** Charts done and wanted, for each game being rated */
  let work: Partial<Record<Game, { done: number; total: number }>> = {};
  let games: Combined | null = null;
  let shown: Shown = "both";
  let choosing = false;
  let opening = 0; // only the newest thing opened may show
  let problem: string | undefined;
  let run = 0; // a newer file or profile makes background work for the old one stop

  const chart = (key: string): Chart | undefined => {
    const known = table?.get(key);
    if (known) return known;
    const e = extra.get(key);
    return e && { notes: e.notes, eligible: e.eligible, print: e.print, at: (r) => { const row = e.rates.get(r); return row ? toRate(row) : null; } };
  };

  /** The game of the result the others are added to */
  const first = (): Game => online?.game ?? (profiles[at]?.files ? "osu" : "etterna");
  const several = () => Object.keys(added).length > 0;
  const of = (game: Game): Profile | undefined => (game === first() ? profiles[at] : added[game]);
  const names = (): Names => ({ ...(online && { [first()]: online.name }), ...Object.fromEntries(Object.entries(added).flatMap(([g, p]) => (p.files ? [] : [[g, p.name]]))) });
  const exactOf = (game: Game, p: Profile) => (game === "etterna" ? [] : exactOsu(p.scores));
  const show = (state: State) => update(state);
  const fail = (error: string) => (result ? alertLine(error) : show({ kind: "start", error }));
  const alertLine = (error: string) => { problem = error; render(); };
  /** What the page shows; `result` always has every play, for the work in the background */
  const inView = () => (games ? games[shown] : result);
  const compute = () => {
    games = several() ? combine(of("etterna")?.scores ?? [], of("osu")?.scores ?? [], chart, exact, of("quaver")?.scores) : null;
    result = games?.both ?? rate(profiles[at].scores, chart, exact);
    days = history(inView()!);
  };
  const doing = (game: Game, p: { done: number; total: number } | null) => {
    if (p) work[game] = p; else delete work[game];
    const all = Object.values(work);
    progress = all.length ? { done: all.reduce((n, w) => n + w.done, 0), total: all.reduce((n, w) => n + w.total, 0) } : null;
  };
  const render = () => {
    if (!result) return show({ kind: "start" });
    const all = (Object.keys(GAMES) as Game[]).flatMap((g) => of(g) ?? []);
    show({ kind: "result", view: {
      name: profiles[at].name, profiles: profiles.map((p) => p.name), profile: at, result: inView()!, days, progress,
      needsSongs: FILES && result.unknown.some((s) => !s.osu) && !found?.songs,
      games: games ? { show: shown, dans: { both: games.both.rice.dan, ...Object.fromEntries((Object.keys(GAMES) as Game[]).filter(of).map((g) => [g, games![g].rice.dan])) } } : undefined,
      shared: false, error: problem, names: names(), osuFiles: osuNote(),
      avatar: all.find((p) => p.avatar)?.avatar, country: all.find((p) => p.country)?.country,
    } });
  };
  /** What became of the plays in scores.db */
  const osuNote = (): View["osuFiles"] => {
    const p = of("osu");
    if (!p?.files) return undefined;
    return { used: p.scores.length, keys: p.skipped?.keys ?? 0, gone: p.skipped?.gone ?? 0, unrated: progress || localChart ? 0 : p.scores.filter((s) => s.valid && !extra.has(s.chart)).length,
      maps: progress ? [] : mapsToCheck(rate(p.scores.filter((s) => s.ranked), chart, new Map(exactOsu(p.scores))).plays),
      own: progress ? [] : ownPlays(rate(p.scores.filter((s) => s.ranked === false), chart, new Map(exactOsu(p.scores))).plays),
      old: p.scores.length > 0 && p.scores.every((s) => s.ranked == null) };
  };
  const remember = () => keep({ online, added, profiles, at, exact: [...exact], extra: [...extra] } satisfies Kept);

  async function begin() {
    problem = undefined;
    const mine = ++run;
    work = {};
    progress = null;
    compute();
    render();
    await Promise.all([rateOsu(mine), rateQuaver(mine)]);
    if (found?.replays) await readReplays(mine, found.replays);
    if (mine === run && found?.songs) await rateSongs(mine, found.songs);
    if (mine !== run) return;
    // charts rated just now can bring in plays whose replays weren't read yet
    if (found?.replays) await readReplays(mine, found.replays);
    if (mine === run) remember();
  }

  async function readReplays(mine: number, replay: NonNullable<Found["replays"]>) {
    const list = result!.plays.filter((p) => p.dan != null && !p.exact && !p.score.osu).sort((a, b) => b.dan! - a.dan!).slice(0, REPLAYS).map((p) => p.score);
    let got = 0;
    const next = async () => {
      for (let s; mine === run && (s = list.pop()); ) {
        const file = await replay(s.id);
        const a = file && accuracyFromReplay(await file.text());
        if (a && a.notes === s.judges.reduce((x, y) => x + y, 0)) { exact.set(s.id, { stable: a.stable, v2: a.v2 }); got++; }
      }
    };
    await Promise.all(Array.from({ length: 8 }, next));
    if (mine === run && got) { compute(); render(); }
  }

  /** Adds rates to what is known about a chart that isn't in the table */
  function know(key: string, notes: number, eligible: boolean, rates: [number, RateRow][], print = extra.get(key)?.print) {
    extra.set(key, { notes, eligible, print, rates: new Map([...(extra.get(key)?.rates ?? []), ...rates]) });
  }

  /** An osu! player's plays; what the server knows about their charts saves downloading them */
  async function getOsu(name: string): Promise<{ profile: Profile; learn: () => void }> {
    const { profile, known } = await readOsu!(name);
    return { profile, learn: () => { for (const [map, r, notes, eligible, row, print] of known) know(`osu${map}`, notes, eligible, [[r, row]], print); } };
  }

  async function getQuaver(name: string): Promise<{ profile: Profile; missing: number; learn: () => void }> {
    const { profile, known, missing } = await readQuaver!(name);
    return { profile, missing, learn: () => { for (const [map, r, notes, eligible, row, print] of known) know(`qua${-map}`, notes, eligible, [[r, row]], print); } };
  }

  /** One player's scores from one game */
  const fetchGame = async (game: Game, name: string): Promise<{ profile: Profile; learn?: () => void }> =>
    game === "etterna" ? { profile: await readOnline(name) } : game === "osu" ? getOsu(name) : getQuaver(name);

  /** osu! charts aren't in the table: each is downloaded and rated here */
  async function rateOsu(mine: number) {
    const want = new Map<string, number[]>(), local = localChart;
    const from = of("osu");
    if (!from) return;
    let list = from.scores;
    if (from.files) list = [...list].sort((a, b) => (b.stars ?? 0) - (a.stars ?? 0)); // the ones that can count come first
    if (from.files && !local) {
      const hardest = new Set<string>();
      for (const s of list.filter((s) => /^osu\d+$/.test(s.chart) && osuAccuracy(s.judges).stable >= 0.9)) if (hardest.size < DOWNLOADS) hardest.add(s.chart);
      list = list.filter((s) => hardest.has(s.chart));
    }
    for (const s of list) if (s.valid && !extra.get(s.chart)?.rates.has(codeOf(s))) want.set(s.chart, [...new Set([...(want.get(s.chart) ?? []), codeOf(s)])]);
    if (!want.size) return;
    let done = 0;
    doing("osu", { done, total: want.size });
    render();
    let last = performance.now();
    try {
      const p = await (pool ??= Pool.start(BASE));
      const jobs = [...want].reverse();
      const next = async (mirrorFirst: boolean) => {
        for (let job; mine === run && (job = jobs.pop()); ) {
          const [key, rates] = job;
          const file = (await local?.(key).catch(() => null)) ?? (await osuChart(key, mirrorFirst).catch(() => null));
          const [chart] = file ? await p.run(file, new Map([[key, rates]]), key) : [];
          if (mine !== run) return;
          if (chart) know(key, chart.row.notes, chart.row.eligible, rates.map((r, i) => [r, chart.row.rates[i]]), chart.row.print);
          doing("osu", { done: ++done, total: want.size });
          if (performance.now() - last > 700) { compute(); render(); last = performance.now(); }
        }
      };
      await Promise.all((local ? Array.from({ length: Math.max(7, p.size * 2) }, (_, i) => i % 7 < 5) : [true, true, true, true, true, false, false]).map(next));
    } catch (error) {
      console.error(error);
      pool = null;
    }
    if (mine !== run) return;
    doing("osu", null);
    compute();
    const lost = [...want].filter(([key]) => !extra.has(key)).length;
    if (lost && from.files && local) problem = `${lost === 1 ? "1 osu! chart" : `${lost} osu! charts`} couldn't be found in your osu! folder.`;
    else if (lost && !from.files) problem = `${lost === 1 ? "1 osu! chart" : `${lost} osu! charts`} couldn't be downloaded. Start over to try again.`;
    render();
  }

  /** Quaver charts are rated by the server, once for everyone; this waits for the ones it doesn't have yet */
  async function rateQuaver(mine: number) {
    const who = of("quaver")?.name;
    if (!who || !readQuaver) return;
    const keys = new Set(of("quaver")!.scores.filter((s) => s.valid && s.rate >= 70 && !extra.get(s.chart)?.rates.has(s.rate)).map((s) => s.id));
    if (!keys.size) return;
    for (let missed = 0; ; ) {
      const got = await getQuaver(who).catch(() => null);
      if (mine !== run) return;
      if (got) {
        missed = 0;
        got.learn();
        if (!got.missing) break;
        doing("quaver", { done: Math.max(0, keys.size - got.missing), total: keys.size });
      } else if (++missed > 5) { problem = "The site's server didn't answer, so some Quaver charts aren't rated. Reload the page to go on."; break; }
      compute();
      render();
      await new Promise((r) => setTimeout(r, 5000));
      if (mine !== run) return;
    }
    doing("quaver", null);
    compute();
    render();
  }

  async function rateSongs(mine: number, songs: NonNullable<Found["songs"]>) {
    const packs = new Map<string, Map<string, number[]>>();
    for (const s of result!.unknown) {
      if (s.osu || !RATES.includes(s.rate)) continue;
      const name = s.pack.toLowerCase();
      if (!packs.has(name)) packs.set(name, new Map());
      const want = packs.get(name)!;
      const rates = want.get(s.chart) ?? [];
      if (!rates.includes(s.rate)) want.set(s.chart, [...rates, s.rate]);
    }
    const here = (await songs.packs()).filter((p) => packs.has(p.toLowerCase()));
    const total = here.reduce((n, p) => n + packs.get(p.toLowerCase())!.size, 0);
    if (!total || mine !== run) return render();
    progress = { done: 0, total };
    render();
    let last = 0;
    const tick = (force = false) => {
      if (mine !== run || (!force && performance.now() - last < 700)) return;
      compute();
      render();
      last = performance.now();
    };
    try {
      const p = await (pool ??= Pool.start(BASE));
      for (const name of here) {
        const want = packs.get(name.toLowerCase())!;
        const left = new Set(want.keys());
        const running = new Set<Promise<void>>();
        for await (const file of songs.charts(name)) {
          if (!left.size || mine !== run) break;
          const job: Promise<void> = p.run(file, want).then((charts) => {
            for (const { row, rates } of charts) {
              if (!left.delete(row.key)) continue;
              extra.set(row.key, { notes: row.notes, eligible: row.eligible, print: row.print, rates: new Map(rates.map((r, i) => [r, row.rates[i]])) });
              if (progress && mine === run) progress = { ...progress, done: progress.done + 1 };
            }
            tick();
          }).finally(() => running.delete(job));
          running.add(job);
          if (running.size >= p.size * 2) await Promise.race(running);
        }
        await Promise.all(running);
        if (mine !== run) return;
        // charts no longer in that pack: nothing to wait for
        progress = { ...progress!, total: progress!.total - left.size };
      }
    } catch (error) {
      console.error(error);
      pool = null;
    }
    if (mine !== run) return;
    progress = null;
    tick(true);
  }

  /** The other games' plays that stay when Etterna files are opened on top of them */
  const othersHere = (): Added | undefined => {
    if (!result || choosing || location.hash) return undefined;
    const { etterna: _, ...rest } = { ...added, [first()]: profiles[at] };
    return rest;
  };

  function read(files: File[]) {
    return take(async () => {
      const list: Profile[] = [];
      for (const f of files) {
        const p = readEtternaXml(await f.text());
        if (p.scores.length) list.push(p);
      }
      if (!list.length) throw new Error("There are no scores in that profile.");
      return { list: list.sort((a, b) => b.scores.length - a.scores.length) };
    }, undefined, othersHere());
  }

  interface Got { list: Profile[]; online?: Kept["online"]; added?: Added; learn?: () => void }
  async function take(get: () => Promise<Got>, wanted?: Names, stays?: Added) {
    choosing = false;
    const mine = ++opening;
    const before = result;
    const asked = Object.entries(wanted ?? {}) as [Game, string][];
    const words = (list: string[]) => [...new Set(list)].join(", ").replace(/, ([^,]*)$/, " and $1");
    show({ kind: "reading", online: words(asked.map(([, n]) => n)) || undefined, from: words(asked.map(([g]) => (g === "etterna" ? "EtternaOnline" : GAMES[g]))) });
    try {
      await loading;
      const got = await get();
      if (mine !== opening) return;
      const list = got.list;
      profiles = list;
      online = got.online;
      added = got.added ?? stays ?? {};
      shown = "both";
      at = 0;
      if (!stays) { extra = new Map(); if (!list[0].files) localChart = null; }
      exact = new Map([...list.flatMap((p) => exactOf(first(), p)), ...Object.entries(added).flatMap(([g, p]) => exactOf(g as Game, p))]);
      got.learn?.();
      if (location.hash) window.history.replaceState(null, "", location.pathname + location.search);
      if (list.length > 1) {
        run++; // stops background work for the old profile
        result = null;
        progress = null;
        problem = undefined;
        choosing = true;
        show({ kind: "choose", profiles: list.map((p) => ({ name: p.name, scores: p.scores.length, last: p.scores.reduce((d, s) => (s.when > d ? s.when : d), "") })) });
        return;
      }
      remember();
      await begin();
    } catch (error) {
      if (mine !== opening) return;
      result = before;
      const text = !table ? "The chart list didn't load. Check your connection and reload the page." : (error as Error).message;
      fail(text);
    }
  }

  const available: Game[] = ["etterna", ...(readOsu ? ["osu" as const] : []), ...(readQuaver ? ["quaver" as const] : [])];

  /** One or more games by name: the first is the main result, the others are added to it */
  async function fetchNames(wanted: Names): Promise<Got> {
    const asked = available.filter((g) => wanted[g]);
    const got = await Promise.all(asked.map((g) => fetchGame(g, wanted[g]!)));
    return {
      list: [got[0].profile], online: { name: got[0].profile.name, at: Date.now(), game: asked[0] },
      added: Object.fromEntries(got.slice(1).map((p, i) => [asked[i + 1], p.profile])), learn: () => got.forEach((p) => p.learn?.()),
    };
  }

  /** scores.db and osu!.db: their own result, or added to the Etterna result on the page */
  async function openOsuFiles(scores: File, charts: File, folder?: Folder) {
    const join = result && !choosing && first() !== "osu" && !location.hash;
    const get = async () => {
      const [a, b] = await Promise.all([scores.arrayBuffer(), charts.arrayBuffer()]);
      const { profiles, paths } = readOsuFiles(a, b);
      return { list: profiles, chart: folder ? async (key: string) => { const path = paths.get(key); return path ? folder.file(path) : null; } : null };
    };
    if (!join) {
      found = null;
      return take(async () => { const f = await get(); localChart = f.chart; return { list: f.list }; });
    }
    const mine = opening;
    try {
      const f = await get();
      if (mine !== opening || !result) return;
      localChart = f.chart;
      added.osu = f.list[0];
      shown = "both";
      problem = undefined;
      remember();
      await begin();
    } catch (error) { alertLine((error as Error).message); }
  }

  /** Files chosen or dropped one by one */
  function openFiles(files: File[]) {
    if (!files.some((f) => /\.db$/i.test(f.name))) { if (files[0]) actions.openFile(files[0]); return; }
    const scores = files.find((f) => /^scores.*\.db$/i.test(f.name)), charts = files.find((f) => /^osu!.*\.db$/i.test(f.name));
    if (scores && charts) void openOsuFiles(scores, charts);
    else fail("Choose scores.db and osu!.db together. The scores are in the first, and the second says which charts are ranked or loved.");
  }

  async function openFolderObject(folder: Folder) {
    const [scores, charts] = await Promise.all([folder.file("scores.db"), folder.file("osu!.db")]);
    if (scores && charts) return openOsuFiles(scores, charts, folder);
    if (!result) show({ kind: "reading" });
    const f = await explore(folder);
    if (f.profiles.length) { found = f; return read(f.profiles.map((p) => p.file)); }
    if (f.songs && profiles.length && !choosing) { found = { ...f, replays: f.replays ?? found?.replays ?? null }; if (!result) compute(); return begin(); }
    fail(f.songs
      ? "That is the Songs folder. Open Etterna.xml first, or the whole Etterna folder."
      : "There is no Etterna.xml in that folder. Open the Etterna folder itself, or its Save folder.");
  }

  let cleaned: { of: Profile; result: Promise<Result> } | null = null;
  const spreads = new Map<number, Promise<number | null>>();

  /** EtternaOnline answers 60 times a minute, and a page of runs with their replays can go over that */
  const patient = async <T>(ask: () => Promise<T>): Promise<T> => {
    for (let tries = 0; ; tries++) {
      try { return await ask(); } catch (e) { if (tries >= 3) throw e; }
      await new Promise((r) => setTimeout(r, 20_000));
    }
  };

  const actions: Actions = {
    accuracy() {
      const mine = of("etterna"), name = names().etterna;
      if (!mine || !name) return Promise.reject(new Error("Accuracy needs an EtternaOnline name."));
      if (cleaned?.of !== mine) {
        const result = readClean(name, ASKED).then((s) => cleanResult([...mine.scores, ...s], chart));
        cleaned = { of: mine, result };
        result.catch(() => { if (cleaned?.result === result) cleaned = null; });
      }
      return cleaned.result;
    },
    spread(id) {
      const name = names().etterna;
      if (!name) return Promise.resolve(null);
      if (!spreads.has(id)) { const ms = patient(() => readSpread(name, id)); spreads.set(id, ms); ms.catch(() => spreads.delete(id)); }
      return spreads.get(id)!;
    },
    files: FILES,
    board,
    games: available,
    openNames(wanted) {
      const names: Names = Object.fromEntries(available.flatMap((g) => (wanted[g]?.trim() ? [[g, wanted[g]!.trim()]] : [])));
      if (!Object.keys(names).length) return;
      found = null;
      void take(() => fetchNames(names), names);
    },
    async add(game, name) {
      const mine = opening;
      const { profile, learn } = await fetchGame(game, name.trim());
      if (mine !== opening || !result) return;
      if (game === "etterna") {
        // Etterna is always the main result when it is there
        added = { ...added, [first()]: profiles[at] };
        profiles = [profile];
        at = 0;
        online = { name: profile.name, at: Date.now(), game };
      } else added = { ...added, [game]: profile };
      for (const [id, a] of exactOf(game, profile)) exact.set(id, a);
      shown = "both";
      learn?.();
      remember();
      void begin();
    },
    remove(game) {
      delete added[game];
      shown = "both";
      remember();
      void begin();
    },
    showGame(to) { shown = to; days = history(inView()!); render(); },
    openOsuFiles: FILES && readOsu ? openFiles : undefined,
    openFile(file) { found = null; void read([file]); },
    openDrop(data) {
      // entries are only readable during the event itself
      const files = [...data.files];
      const entry = [...data.items].map((i) => i.webkitGetAsEntry?.()).find(Boolean);
      if (entry?.isDirectory) void openFolderObject(fromEntry(entry as FileSystemDirectoryEntry));
      else openFiles(files);
    },
    openFolder(osu) {
      const pick = (window as unknown as { showDirectoryPicker?: (o: object) => Promise<FileSystemDirectoryHandle> }).showDirectoryPicker;
      if (pick && !osu) { // Chrome's picker refuses AppData, where osu! is on Windows
        pick.call(window, { id: "etterna", mode: "read" }).then((h) => openFolderObject(fromHandle(h)), () => {});
        return;
      }
      const input = document.createElement("input");
      input.type = "file";
      input.webkitdirectory = true;
      input.onchange = () => { if (input.files?.length) void openFolderObject(fromFiles(input.files)); };
      input.click();
    },
    pickProfile(i) {
      if (!profiles[i] || (i === at && !choosing)) return;
      choosing = false;
      at = i;
      remember();
      void begin();
    },
    async share() {
      const link = `${location.origin}${location.pathname}#r=${await pack((shown !== "both" && of(shown)?.name) || profiles[at].name, inView()!)}`;
      await navigator.clipboard.writeText(link).catch(() => {});
      return link;
    },
    forget() {
      const shared = location.hash.startsWith("#r=");
      window.history.replaceState(null, "", location.pathname + location.search);
      if (shared) { void own(); return; }
      run++;
      opening++;
      choosing = false;
      online = undefined;
      added = {};
      profiles = [];
      result = null;
      found = null;
      progress = null;
      void drop();
      show({ kind: "start" });
    },
  };

  /** The result this browser remembers, or the start page */
  async function own() {
    if (result) return render();
    const kept = await recall<Kept>();
    if (kept && !FILES) {
      // results from files, saved by a build that had them on
      if (!kept.online) { kept.profiles = []; void drop(); }
      if (kept.added && "files" in kept.added) kept.added = undefined;
    }
    if (kept?.profiles?.length && !result) {
      try {
        await loading;
        ({ profiles, at } = kept);
        online = kept.online && { ...kept.online, game: kept.online.game ?? (kept.online.osu ? "osu" : "etterna") };
        added = !kept.added ? {} : "scores" in kept.added ? { osu: kept.added as Profile } : (kept.added as Added);
        exact = new Map(kept.exact);
        extra = new Map(kept.extra);
        compute();
      } catch { profiles = []; result = null; }
    }
    render();
    if (result && online && Date.now() - online.at > 3600e3) void refresh();
    else if (result && of("quaver")) void rateQuaver(run).then(remember); // the page was closed before the server was done
  }

  /** Newer scores for a remembered result; the old one stays if this fails */
  async function refresh() {
    const mine = opening, files = Object.entries(added).filter(([, p]) => p.files);
    const got = await fetchNames(names()).catch(() => null);
    if (!got || mine !== opening || location.hash) return;
    got.learn?.();
    ({ list: profiles, online } = got);
    added = { ...got.added, ...Object.fromEntries(files) };
    at = 0;
    for (const g of available) for (const [id, a] of of(g) ? exactOf(g, of(g)!) : []) exact.set(id, a);
    await begin();
  }

  async function fromHash() {
    if (takeLogin()) { toBoard(); dispatchEvent(new PopStateEvent("popstate")); }
    const m = /^#r=([\w-]+)$/.exec(location.hash);
    if (!m) return own();
    const s = await unpack(m[1]);
    if (!s) { show({ kind: "start", error: "That link is broken or incomplete." }); return; }
    show({ kind: "result", view: { name: s.name, profiles: [s.name], profile: 0, result: s.result, days: [], progress: null, needsSongs: false, shared: true } });
  }

  /** Logging in is done from the leaderboard, so that is where it comes back to */
  function toBoard() { window.history.replaceState(null, "", "?page=leaderboard"); }
  if (takeLogin()) toBoard(); // before the page draws, so it knows the account
  const update = mount(root, actions);
  addEventListener("hashchange", () => void fromHash());
  void fromHash();
}
