// Writes osu!stable's scores.db and osu!.db, for tests.
export interface TestChart { hash: string; id: number; title: string; artist: string; version: string; folder: string; file: string; status: number; mode?: number; keys?: number; stars?: number; tags?: string }
export interface TestScore { hash: string; who: string; judges: number[]; mods: number; when: number; mode?: number }

class Writer {
  parts: Buffer[] = [];
  num(size: number, write: (b: Buffer) => void) { const b = Buffer.alloc(size); write(b); this.parts.push(b); return this; }
  u8(v: number) { return this.num(1, (b) => b.writeUInt8(v)); }
  u16(v: number) { return this.num(2, (b) => b.writeUInt16LE(v)); }
  i32(v: number) { return this.num(4, (b) => b.writeInt32LE(v)); }
  f32(v: number) { return this.num(4, (b) => b.writeFloatLE(v)); }
  f64(v: number) { return this.num(8, (b) => b.writeDoubleLE(v)); }
  i64(v: bigint) { return this.num(8, (b) => b.writeBigInt64LE(v)); }
  str(s: string) {
    if (!s) return this.u8(0);
    const t = Buffer.from(s);
    this.u8(0x0b);
    let n = t.length;
    do { this.u8((n & 127) | (n > 127 ? 128 : 0)); n >>= 7; } while (n);
    this.parts.push(t);
    return this;
  }
  done() { return Buffer.concat(this.parts); }
}
const ticks = (ms: number) => BigInt(ms + 62135596800000) * 10000n;

/** `version` 20250107 and later keep stars as floats, before 20191106 each chart starts with its size */
export function osuDb(charts: TestChart[], version = 20250401): Buffer {
  const w = new Writer().i32(version).i32(charts.length).u8(1).i64(0n).str("someone").i32(charts.length);
  for (const c of charts) {
    if (version < 20191106) w.i32(1);
    w.str(c.artist).str(c.artist).str(c.title).str(c.title).str("mapper").str(c.version).str("a.mp3").str(c.hash).str(c.file);
    w.u8(c.status).u16(1).u16(2).u16(3).i64(1n).f32(5).f32(c.keys ?? 4).f32(8).f32(8).f64(1.4);
    for (let mode = 0; mode < 4; mode++) {
      const pairs = mode === 3 ? [[0, c.stars ?? 4], [64, (c.stars ?? 4) * 1.4]] : mode === 0 ? [[0, 1]] : [];
      w.i32(pairs.length);
      for (const [mods, stars] of pairs) { w.u8(8).i32(mods); if (version >= 20250107) w.u8(0x0c).f32(stars); else w.u8(0x0d).f64(stars); }
    }
    w.i32(100).i32(100000).i32(5000).i32(2);
    for (let i = 0; i < 2; i++) w.f64(300).f64(0).u8(1);
    w.i32(c.id).i32(c.id + 9e6).i32(0).i32(0).u16(0).f32(0.7).u8(c.mode ?? 3).str("").str(c.tags ?? "tags of the chart").u16(0).str("").u8(0).i64(0n).u8(0).str(c.folder).i64(0n);
    w.u8(0).u8(0).u8(0).u8(0).u8(0).i32(0).u8(20);
  }
  return w.i32(0).done();
}

export function scoresDb(scores: TestScore[], version = 20250401): Buffer {
  const by = new Map<string, TestScore[]>();
  for (const s of scores) by.set(s.hash, [...(by.get(s.hash) ?? []), s]);
  const w = new Writer().i32(version).i32(by.size);
  for (const [hash, list] of by) {
    w.str(hash).i32(list.length);
    for (const s of list) {
      const [j320, j300, j200, j100, j50, miss] = s.judges;
      w.u8(s.mode ?? 3).i32(version).str(hash).str(s.who).str("f".repeat(32)).u16(j300).u16(j100).u16(j50).u16(j320).u16(j200).u16(miss);
      w.i32(900000).u16(500).u8(0).i32(s.mods).str("").i64(ticks(s.when)).i32(-1).i64(0n);
      if (s.mods & (1 << 23)) w.f64(1);
    }
  }
  return w.done();
}
