import { accuracyFromReplay, osuAccuracy, type OsuAccuracy } from "../calc/accuracy.ts";
import { history, rate, type Chart, type Day, type Result } from "../calc/player.ts";
import { Pool } from "../calc/pool.ts";
import { gunzip, RATES, Table, toRate, type RateRow } from "../calc/table.ts";
import { explore, fromEntry, fromFiles, fromHandle, type Folder, type Found } from "../etterna/folder.ts";
import { readOnline } from "../etterna/online.ts";
import { readEtternaXml, type Profile } from "../etterna/xml.ts";
import type { Actions, Mount, State } from "../ui/contract.ts";
import { board, readOsu, osuChart } from "./board.ts";
import { drop, keep, recall } from "./memory.ts";
import { pack, unpack } from "./share.ts";

const BASE = import.meta.env.BASE_URL;
/** Plays whose replays are read: far more than can count, far fewer than all */
const REPLAYS = 400;

interface Extra { notes: number; eligible: boolean; rates: Map<number, RateRow> }
interface Kept { /** EtternaOnline name and when it was fetched */ online?: { name: string; at: number; osu?: boolean }; profiles: Profile[]; at: number; exact: [string, OsuAccuracy][]; extra: [string, Extra][] }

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
  let pool: Promise<Pool> | null = null;
  let online: Kept["online"];
  let choosing = false;
  let opening = 0; // only the newest thing opened may show
  let problem: string | undefined;
  let run = 0; // a newer file or profile makes background work for the old one stop

  const chart = (key: string): Chart | undefined => {
    const known = table?.get(key);
    if (known) return known;
    const e = extra.get(key);
    return e && { notes: e.notes, eligible: e.eligible, at: (r) => { const row = e.rates.get(r); return row ? toRate(row) : null; } };
  };

  const show = (state: State) => update(state);
  const fail = (error: string) => (result ? alertLine(error) : show({ kind: "start", error }));
  const alertLine = (error: string) => { problem = error; render(); };
  const compute = () => {
    result = rate(profiles[at].scores, chart, exact);
    days = history(result);
  };
  const render = () => {
    if (!result) return show({ kind: "start" });
    show({ kind: "result", view: {
      name: profiles[at].name, profiles: profiles.map((p) => p.name), profile: at, result, days, progress,
      needsSongs: result.unknown.length > 0 && !found?.songs && !online?.osu, shared: false, error: problem, osu: online?.osu, online: online?.osu ? undefined : online?.name,
    } });
  };
  const remember = () => keep({ online, profiles, at, exact: [...exact], extra: [...extra] } satisfies Kept);

  async function begin() {
    problem = undefined;
    const mine = ++run;
    progress = null;
    compute();
    render();
    if (online?.osu) await rateOsu(mine);
    if (found?.replays) await readReplays(mine, found.replays);
    if (mine === run && found?.songs) await rateSongs(mine, found.songs);
    if (mine !== run) return;
    // charts rated just now can bring in plays whose replays weren't read yet
    if (found?.replays) await readReplays(mine, found.replays);
    if (mine === run) remember();
  }

  async function readReplays(mine: number, replay: NonNullable<Found["replays"]>) {
    const list = result!.plays.filter((p) => p.dan != null && !p.exact).sort((a, b) => b.dan! - a.dan!).slice(0, REPLAYS).map((p) => p.score);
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

  /** osu! charts aren't in the table: each is downloaded and rated here */
  async function rateOsu(mine: number) {
    const want = new Map<string, number[]>();
    for (const s of result!.unknown) want.set(s.chart, [...new Set([...(want.get(s.chart) ?? []), s.rate])]);
    if (!want.size) return;
    progress = { done: 0, total: want.size };
    render();
    let last = performance.now();
    try {
      const p = await (pool ??= Pool.start(BASE));
      const jobs = [...want].reverse();
      const next = async (mirrorFirst: boolean) => {
        for (let job; mine === run && (job = jobs.pop()); ) {
          const [key, rates] = job;
          const file = await osuChart(key, mirrorFirst).catch(() => null);
          const [chart] = file ? await p.run(file, new Map([[key, rates]]), key) : [];
          if (mine !== run) return;
          if (chart) extra.set(key, { notes: chart.row.notes, eligible: chart.row.eligible, rates: new Map(rates.map((r, i) => [r, chart.row.rates[i]])) });
          progress = { done: progress!.done + 1, total: want.size };
          if (performance.now() - last > 700) { compute(); render(); last = performance.now(); }
        }
      };
      await Promise.all([true, true, true, true, true, false, false].map(next));
    } catch (error) {
      console.error(error);
      pool = null;
    }
    if (mine !== run) return;
    progress = null;
    compute();
    if (result!.unknown.length) problem = `${result!.unknown.length} charts couldn't be downloaded. Start over to try them again.`;
    render();
  }

  async function rateSongs(mine: number, songs: NonNullable<Found["songs"]>) {
    const packs = new Map<string, Map<string, number[]>>();
    for (const s of result!.unknown) {
      if (!RATES.includes(s.rate)) continue;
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
              extra.set(row.key, { notes: row.notes, eligible: row.eligible, rates: new Map(rates.map((r, i) => [r, row.rates[i]])) });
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

  function read(files: File[]) {
    return take(async () => {
      const list: Profile[] = [];
      for (const f of files) {
        const p = readEtternaXml(await f.text());
        if (p.scores.length) list.push(p);
      }
      if (!list.length) throw new Error("There are no scores in that profile.");
      return list.sort((a, b) => b.scores.length - a.scores.length);
    });
  }

  async function take(get: () => Promise<Profile[]>, name?: string, osu?: boolean) {
    choosing = false;
    const mine = ++opening;
    const before = result;
    show({ kind: "reading", online: name, from: osu ? "osu!" : "EtternaOnline" });
    try {
      await loading;
      const list = await get();
      if (mine !== opening) return;
      profiles = list;
      exact = new Map();
      online = name ? { name: list[0].name, at: Date.now(), osu } : undefined;
      if (osu) exact = new Map(list[0].scores.map((s) => [s.id, osuAccuracy(s.judges)]));
      at = 0;
      extra = new Map();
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

  async function openFolderObject(folder: Folder) {
    if (!result) show({ kind: "reading" });
    const f = await explore(folder);
    if (f.profiles.length) { found = f; return read(f.profiles.map((p) => p.file)); }
    if (f.songs && profiles.length && !choosing) { found = { ...f, replays: f.replays ?? found?.replays ?? null }; if (!result) compute(); return begin(); }
    fail(f.songs
      ? "That is the Songs folder. Open Etterna.xml first, or the whole Etterna folder."
      : "There is no Etterna.xml in that folder. Open the Etterna folder itself, or its Save folder.");
  }

  const actions: Actions = {
    board,
    openOsu: readOsu && ((name) => { found = null; void take(async () => [await readOsu!(name)], name.trim(), true); }),
    openName(name) { found = null; void take(async () => [await readOnline(name)], name.trim()); },
    openFile(file) { found = null; void read([file]); },
    openDrop(data) {
      // entries are only readable during the event itself
      const entry = [...data.items].map((i) => i.webkitGetAsEntry?.()).find(Boolean);
      const file = data.files[0];
      if (entry?.isDirectory) void openFolderObject(fromEntry(entry as FileSystemDirectoryEntry));
      else if (file) actions.openFile(file);
    },
    openFolder() {
      const pick = (window as unknown as { showDirectoryPicker?: (o: object) => Promise<FileSystemDirectoryHandle> }).showDirectoryPicker;
      if (pick) {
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
      const link = `${location.origin}${location.pathname}#r=${await pack(profiles[at].name, result!)}`;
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
    if (kept?.profiles?.length && !result) {
      try {
        await loading;
        ({ profiles, at, online } = kept);
        exact = new Map(kept.exact);
        extra = new Map(kept.extra);
        compute();
      } catch { profiles = []; result = null; }
    }
    render();
    if (result && online && Date.now() - online.at > 3600e3) void refresh(online);
  }

  /** Newer scores for a remembered EtternaOnline result; the old one stays if this fails */
  async function refresh({ name, osu }: NonNullable<Kept["online"]>) {
    const mine = opening;
    if (osu && !readOsu) return;
    const p = await (osu ? readOsu!(name) : readOnline(name)).catch(() => null);
    if (!p || mine !== opening || location.hash) return;
    profiles = [p];
    online = { name: p.name, at: Date.now(), osu };
    if (osu) exact = new Map(p.scores.map((s) => [s.id, osuAccuracy(s.judges)]));
    await begin();
  }

  async function fromHash() {
    const m = /^#r=([\w-]+)$/.exec(location.hash);
    if (!m) return own();
    const s = await unpack(m[1]);
    if (!s) { show({ kind: "start", error: "That link is broken or incomplete." }); return; }
    show({ kind: "result", view: { name: s.name, profiles: [s.name], profile: 0, result: s.result, days: [], progress: null, needsSongs: false, shared: true } });
  }

  const update = mount(root, actions);
  addEventListener("hashchange", () => void fromHash());
  void fromHash();
}
