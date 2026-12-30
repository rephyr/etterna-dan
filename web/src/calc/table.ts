// The site's chart table: the dans of every chart it knows, by Etterna chart key.
import type { RateResult } from "./engine.ts";
import type { Side } from "./labels.ts";
import type { Chart, ChartRate } from "./player.ts";

/** Rates every chart is rated at, in percent: Etterna's 0.05x steps from 0.7x to 2.0x */
export const RATES = Array.from({ length: 27 }, (_, i) => 70 + i * 5);

/** One chart rate as the tools and workers hand it over: dan, side, skills joined by commas, vibro, share of vibro notes, and dan and skills of a hybrid's other half */
export type RateRow = [number | null, Side | "", string, 0 | 1, number, [number, string]?];
export interface ChartRow { key: string; notes: number; eligible: boolean; rates: RateRow[]; print?: string }

export const toRow = (q: RateResult): RateRow =>
  [q.dan, q.side ?? "", q.tiles.join(","), q.vibro ? 1 : 0, q.vibroShare, ...((q.other ? [[Math.round(q.other.dan * 100) / 100, q.other.tiles.join(",")]] : []) as [[number, string]?])];

const NO_DAN = -32768;

const half = ([dan, tiles]: [number, string]) => ({ dan, tiles: tiles ? tiles.split(",") : [] });
export const toRate = ([dan, side, tiles, vibro, vibroShare, other]: RateRow): ChartRate =>
  ({ dan, side: side || "rc", tiles: tiles ? tiles.split(",") : [], vibro: !!vibro, vibroShare, ...(other ? { other: half(other) } : {}) });

/**
 * Layout: u32 length of a JSON head { n, kinds, others }, the head, then by column
 * 6-byte keys (sorted), u16 notes, u8 eligible, and per rate i16 dan x 100
 * (the step from the rate before), u8 kind (index of side|skills|vibro), u8 vibro share x 250. After that a 6-byte print for each chart.
 * `others` are the hybrids: chart, rate, dan and skills of the other half.
 */
export function packTable(rows: ChartRow[]): Uint8Array {
  const list = [...rows].sort((a, b) => (a.key < b.key ? -1 : a.key > b.key ? 1 : 0));
  const kinds: string[] = [], others: [number, number, number, string][] = [];
  const n = list.length, m = RATES.length;
  const kindOf = (r: RateRow) => { const k = `${r[1]}|${r[2]}|${r[3]}`; let i = kinds.indexOf(k); if (i < 0) i = kinds.push(k) - 1; return i; };
  const body = new Uint8Array(n * (6 + 2 + 1 + m * 4 + 6));
  const view = new DataView(body.buffer);
  const notesAt = n * 6, okAt = notesAt + n * 2, danAt = okAt + n, kindAt = danAt + n * m * 2, shareAt = kindAt + n * m, printAt = shareAt + n * m;
  list.forEach((c, i) => {
    for (let b = 0; b < 6; b++) body[i * 6 + b] = parseInt(c.key.slice(1 + b * 2, 3 + b * 2), 16);
    view.setUint16(notesAt + i * 2, Math.min(65535, c.notes), true);
    body[okAt + i] = c.eligible ? 1 : 0;
    if (c.print) for (let b = 0; b < 6; b++) body[printAt + i * 6 + b] = parseInt(c.print.slice(b * 2, 2 + b * 2), 16);
    let last = 0;
    c.rates.forEach((r, j) => {
      const dan = r[0] == null ? NO_DAN : Math.round(r[0] * 100);
      view.setInt16(danAt + (j * n + i) * 2, dan === NO_DAN ? NO_DAN : dan - last, true);
      if (dan !== NO_DAN) last = dan;
      body[kindAt + j * n + i] = kindOf(r);
      body[shareAt + j * n + i] = Math.round(r[4] * 250);
      if (r[5]) others.push([i, j, ...r[5]]);
    });
  });
  if (kinds.length > 256) throw new Error("too many kinds for a byte");
  const head = new TextEncoder().encode(JSON.stringify({ n, kinds, others }));
  const out = new Uint8Array(4 + head.length + body.length);
  new DataView(out.buffer).setUint32(0, head.length, true);
  out.set(head, 4);
  out.set(body, 4 + head.length);
  return out;
}

export class Table {
  private readonly n: number;
  private readonly kinds: { side: Side; tiles: string[]; vibro: boolean }[];
  private readonly others: Map<string, [number, string]>;
  private readonly body: Uint8Array;
  private readonly view: DataView;

  constructor(bytes: Uint8Array) {
    const length = new DataView(bytes.buffer, bytes.byteOffset).getUint32(0, true);
    const head = JSON.parse(new TextDecoder().decode(bytes.subarray(4, 4 + length)));
    this.n = head.n;
    this.kinds = head.kinds.map((k: string) => {
      const [side, tiles, vibro] = k.split("|");
      return { side: side || "rc", tiles: tiles ? tiles.split(",") : [], vibro: vibro === "1" };
    });
    this.others = new Map((head.others ?? []).map(([i, j, dan, tiles]: [number, number, number, string]) => [`${i} ${j}`, [dan, tiles]]));
    this.body = bytes.subarray(4 + length);
    this.view = new DataView(this.body.buffer, this.body.byteOffset);
  }

  get size() { return this.n; }

  get(key: string): Chart | undefined {
    const want = parseInt(key.slice(1, 13), 16);
    const at = (i: number) => this.view.getUint32(i * 6) * 65536 + this.view.getUint16(i * 6 + 4);
    let lo = 0, hi = this.n - 1;
    while (lo < hi) { const mid = (lo + hi) >> 1; if (at(mid) < want) lo = mid + 1; else hi = mid; }
    if (!this.n || at(lo) !== want) return undefined;
    const { n } = this, m = RATES.length, i = lo;
    const notesAt = n * 6, okAt = notesAt + n * 2, danAt = okAt + n, kindAt = danAt + n * m * 2, shareAt = kindAt + n * m, printAt = shareAt + n * m;
    const print = Array.from(this.body.subarray(printAt + i * 6, printAt + i * 6 + 6), (b) => b.toString(16).padStart(2, "0")).join("");
    return {
      notes: this.view.getUint16(notesAt + i * 2, true),
      eligible: this.body[okAt + i] === 1,
      print: /[1-9a-f]/.test(print) ? print : undefined,
      at: (rate): ChartRate | null => {
        const j = RATES.indexOf(rate);
        if (j < 0) return null;
        let dan = 0, has = false;
        for (let q = 0; q <= j; q++) {
          const step = this.view.getInt16(danAt + (q * n + i) * 2, true);
          has = step !== NO_DAN;
          if (has) dan += step;
        }
        const other = this.others.get(`${i} ${j}`);
        return { ...(other ? { other: half(other) } : {}), ...this.kinds[this.body[kindAt + j * n + i]], dan: has ? dan / 100 : null, vibroShare: this.body[shareAt + j * n + i] / 250 };
      },
    };
  }
}

export async function gunzip(data: Blob): Promise<Uint8Array> {
  return new Uint8Array(await new Response(data.stream().pipeThrough(new DecompressionStream("gzip"))).arrayBuffer());
}
