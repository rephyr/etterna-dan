// osu!stable's own files. scores.db has every local score but only names a chart by its hash;
// osu!.db says which chart that is. Unranked charts count too.
import type { Judges } from "../calc/accuracy.ts";
import type { Profile, Score, Skipped } from "../etterna/xml.ts";

class Reader {
  private at = 0;
  private readonly view: DataView;
  private readonly bytes: Uint8Array;
  private readonly text = new TextDecoder();
  constructor(buffer: ArrayBuffer) { this.view = new DataView(buffer); this.bytes = new Uint8Array(buffer); }
  skip(n: number) { this.at += n; }
  u8() { return this.view.getUint8(this.at++); }
  u16() { this.at += 2; return this.view.getUint16(this.at - 2, true); }
  i32() { this.at += 4; return this.view.getInt32(this.at - 4, true); }
  f32() { this.at += 4; return this.view.getFloat32(this.at - 4, true); }
  f64() { this.at += 8; return this.view.getFloat64(this.at - 8, true); }
  /** .NET ticks as ms since 1970 */
  date() { this.at += 8; return Number(this.view.getBigInt64(this.at - 8, true) / 10000n) - 62135596800000; }
  str(want = true): string {
    if (this.u8() !== 0x0b) return "";
    let n = 0, shift = 0, b;
    do { b = this.u8(); n += (b & 127) * 2 ** shift; shift += 7; } while (b & 128);
    this.at += n;
    if (this.at > this.bytes.length) throw new RangeError("past the end");
    return want ? this.text.decode(this.bytes.subarray(this.at - n, this.at)) : "";
  }
}

interface LocalChart { /** The chart's key on this site */ key: string; id: number; ranked: boolean; title: string; artist: string; version: string; path: string; /** Mania stars by rate */ stars: Map<number, number> }

const MANIA = 3, DT = 64, HT = 256;
/** Ranked, approved, loved */
const RANKED = new Set([4, 5, 7]);
/** Rate copies made with osu!trainer keep the original's id but are other charts: its tag, or how it names them */
const isCopy = (tags: string, version: string) => /\bosutrainer\b/i.test(tags) || /\d(\.\d+)?x \(\d+bpm\)/.test(version);

/** The 4K mania charts in osu!.db, by hash; null for every other chart */
export function readCharts(buffer: ArrayBuffer): Map<string, LocalChart | null> {
  const r = new Reader(buffer), out = new Map<string, LocalChart | null>(), byId = new Map<number, LocalChart>();
  const version = r.i32();
  r.skip(4 + 1 + 8);
  r.str(false);
  const old = version < 20140609;
  for (let n = r.i32(); n > 0; n--) {
    if (version < 20191106) r.skip(4);
    const artist = r.str(); r.str(false);
    const title = r.str(); r.str(false);
    r.str(false);
    const name = r.str(); r.str(false);
    const hash = r.str(), file = r.str();
    const status = r.u8();
    r.skip(6 + 8);
    const keys = old ? (r.skip(1), r.u8()) : (r.skip(4), r.f32());
    r.skip(old ? 2 : 8);
    r.skip(8);
    const stars = new Map<number, number>();
    if (!old) for (let mode = 0; mode < 4; mode++) for (let k = r.i32(); k > 0; k--) {
      r.skip(1);
      const mods = r.i32(), value = r.u8() === 0x0c ? r.f32() : r.f64();
      if (mode === MANIA && (mods === 0 || mods === DT || mods === HT)) stars.set(mods === DT ? 150 : mods === HT ? 75 : 100, value);
    }
    r.skip(12);
    r.skip(r.i32() * 17);
    const id = r.i32();
    r.skip(4 + 4 + 4 + 2 + 4);
    const mode = r.u8();
    r.str(false);
    const tags = r.str();
    r.skip(2); r.str(false); r.skip(1 + 8 + 1);
    const folder = r.str();
    r.skip(8 + 5 + (old ? 2 : 0) + 4 + 1);
    if (mode !== MANIA || keys !== 4) { if (!out.has(hash)) out.set(hash, null); continue; }
    // a chart that was never uploaded, or a changed copy of one that was, has no id of its own: its hash is its key
    const c: LocalChart = { key: `osu-${hash}`, id, ranked: RANKED.has(status), title, artist, version: name, path: `Songs/${folder.replace(/\\/g, "/")}/${file}`, stars };
    const other = byId.get(id);
    if (id > 0 && !isCopy(tags, name) && (!other || (c.ranked && !other.ranked))) byId.set(id, c);
    out.set(hash, c);
  }
  for (const [id, c] of byId) c.key = `osu${id}`;
  return out;
}

const MODS = { nofail: 1, easy: 2, hardrock: 16, relax: 128, nightcore: 512, auto: 2048, autopilot: 8192, random: 1 << 21, cinema: 1 << 22, target: 1 << 23 };
/** Mods that change the notes or the timing, or play by themselves */
const CHANGED = MODS.easy | MODS.relax | MODS.auto | MODS.autopilot | MODS.random | MODS.cinema | MODS.target;

export interface OsuFiles { profiles: Profile[]; /** Where a chart is in the osu! folder, by its key */ paths: Map<string, string> }

/** One profile for each name in scores.db, most scores first */
export function readOsuFiles(scoresDb: ArrayBuffer, osuDb: ArrayBuffer): OsuFiles {
  let charts: Map<string, LocalChart | null>;
  const people = new Map<string, Score[]>(), skipped = new Map<string, Skipped>(), paths = new Map<string, string>();
  try { charts = readCharts(osuDb); } catch { throw new Error("That osu!.db can't be read. Choose the one next to scores.db in your osu! folder."); }
  try {
    const r = new Reader(scoresDb);
    r.skip(4);
    for (let n = r.i32(); n > 0; n--) {
      const c = charts.get(r.str());
      for (let k = r.i32(); k > 0; k--) {
        const mode = r.u8(), version = r.i32();
        r.str(false);
        const who = r.str();
        r.str(false);
        const [j300, j100, j50, j320, j200, miss] = [r.u16(), r.u16(), r.u16(), r.u16(), r.u16(), r.u16()];
        r.skip(4 + 2 + 1);
        const mods = r.i32();
        r.str(false);
        const when = r.date();
        r.skip(4 + (version >= 20140721 ? 8 : version >= 20121008 ? 4 : 0));
        if (mods & MODS.target) r.skip(8);
        if (mode !== MANIA) continue;
        if (!c) {
          const s = skipped.get(who) ?? { keys: 0, gone: 0 };
          skipped.set(who, s);
          s[c === null ? "keys" : "gone"]++;
          continue;
        }
        const rate = mods & (DT | MODS.nightcore) ? 150 : mods & HT ? 75 : 100;
        const key = c.key;
        paths.set(key, c.path);
        if (!people.has(who)) people.set(who, []);
        const list = people.get(who)!;
        list.push({
          id: `${key}-${rate}-${list.length}`, chart: key, song: `${c.title} ${c.version.startsWith("[") ? c.version : `[${c.version}]`}`, title: c.title, pack: c.artist, steps: "", rate,
          when: Number.isFinite(when) && when > 0 ? new Date(when).toISOString().slice(0, 19).replace("T", " ") : "",
          wife: NaN, judges: [j320, j300, j200, j100, j50, miss] as Judges, passed: true, valid: !(mods & CHANGED), osu: true, ranked: c.ranked, ...(mods & MODS.hardrock ? { hr: true } : {}), ...(mods & MODS.nofail ? { nofail: true } : {}), stars: c.stars.get(rate) ?? c.stars.get(100),
        });
      }
    }
  } catch { throw new Error("That scores.db can't be read. Choose the one in your osu! folder."); }
  if (!people.size) throw new Error("There are no 4K osu!mania plays in those files.");
  return { profiles: [...people].map(([name, scores]) => ({ name: name || "No name", scores, files: true, skipped: skipped.get(name) })).sort((a, b) => b.scores.length - a.scores.length), paths };
}
