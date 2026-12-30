// Runs the dan calculator (sm-dan.wasm) with Etterna's MinaCalc builds beside it.
// Used by the page's workers and by the Node tools.

export type Bytes = (name: string) => Promise<BufferSource>;

export interface ChartInfo { type: string; diff: string; key: string; notes: number }
export interface RateResult {
  r: number; dan: number | null; side?: "rc" | "ln"; conf?: number; tiles: string[];
  vibro: boolean; vibroShare: number; other?: { dan: number; tiles: string[] }; msd?: Record<string, number>; error?: string;
}
export interface ChartResult { eligible: boolean; notes: number; length: number; print: string; rates: RateResult[] }

type Fn = (...args: number[]) => number;

const MINACALC: Record<number, string> = { 723: "minacalc-72.3.wasm", 740: "minacalc-74.0.wasm", 750: "minacalc-75.0.wasm" };

/** One MinaCalc build. Its memory goes back to the starting image before each run, so results never depend on earlier charts. */
class MinaCalc {
  private memory!: WebAssembly.Memory;
  private f!: { compute: Fn; malloc: Fn };
  private clean!: Uint8Array;
  private readonly module: WebAssembly.Module;
  private readonly old: boolean;

  constructor(module: WebAssembly.Module, old: boolean) {
    this.module = module;
    this.old = old;
    this.start();
  }

  private start() {
    const fail = (what: string) => () => { throw new Error(`MinaCalc: ${what}`); };
    const view = () => new DataView(this.memory.buffer);
    const resize = (wanted: number) => {
      const need = (wanted >>> 0) - this.memory.buffer.byteLength;
      try { this.memory.grow(Math.max(0, Math.ceil(need / 65536)) + 16); return 1; } catch { return 0; }
    };
    const write = (_fd: number, iov: number, count: number, out: number) => {
      const v = view();
      let n = 0;
      for (let i = 0; i < count; i++) n += v.getUint32(iov + i * 8 + 4, true);
      v.setUint32(out, n, true);
      return 0;
    };
    const none = (count: number, size: number) => { view().setUint32(count, 0, true); view().setUint32(size, 0, true); return 0; };
    const imports: WebAssembly.Imports = this.old
      ? { a: {
          a: write, b: fail("abort"), c: fail("throw"), d: (size: number) => this.f.malloc(size + 16) + 16,
          e: () => 0, f: none, g: () => 0, h: fail("read"), i: resize,
          j: (d: number, s: number, n: number) => { new Uint8Array(this.memory.buffer).copyWithin(d, s, s + n); return 0; },
          k: () => 70, l: fail("strftime"),
        } }
      : {
          env: { _abort_js: fail("abort"), _tzset_js: () => {}, emscripten_resize_heap: resize },
          wasi_snapshot_preview1: {
            fd_write: write, fd_read: fail("read"), fd_close: () => 0, fd_seek: () => 70,
            environ_get: () => 0, environ_sizes_get: none,
          },
        };
    const e = new WebAssembly.Instance(this.module, imports).exports as Record<string, unknown>;
    this.memory = (this.old ? e.m : e.memory) as WebAssembly.Memory;
    this.f = { compute: (this.old ? e.o : e.minacalc_compute) as Fn, malloc: (this.old ? e.q : e.malloc) as Fn };
    ((this.old ? e.n : e.__wasm_call_ctors) as Fn)();
    const image = new Uint8Array(this.memory.buffer);
    let used = image.length;
    while (used && !image[used - 1]) used--;
    this.clean = image.slice(0, used);
  }

  run(keys: number, rate: number, goal: number, masks: Uint8Array, times: Uint8Array, rows: number): Uint8Array {
    if (this.memory.buffer.byteLength > 96 << 20) this.start();
    else {
      const all = new Uint8Array(this.memory.buffer);
      all.set(this.clean);
      all.fill(0, this.clean.length);
    }
    const m = this.f.malloc(masks.length), t = this.f.malloc(times.length), o = this.f.malloc(32);
    const all = new Uint8Array(this.memory.buffer);
    all.set(masks, m);
    all.set(times, t);
    try {
      if (!this.f.compute(keys, rate, goal, m, t, rows, o)) throw new Error("MinaCalc failed");
    } catch (error) {
      this.start();
      throw error;
    }
    return new Uint8Array(this.memory.buffer).slice(o, o + 32);
  }
}

export interface Modules { calc: WebAssembly.Module; mina: Record<number, WebAssembly.Module> }

export async function loadModules(bytes: Bytes): Promise<Modules> {
  const [calc, ...mina] = await Promise.all(["sm-dan.wasm", ...Object.values(MINACALC)].map(async (n) => WebAssembly.compile(await bytes(n))));
  return { calc, mina: Object.fromEntries(Object.keys(MINACALC).map((v, i) => [v, mina[i]])) };
}

export class Engine {
  private readonly modules: Modules;
  private readonly mina = new Map<number, MinaCalc>();
  private e!: Record<string, Fn> & { memory: WebAssembly.Memory };

  constructor(modules: Modules) {
    this.modules = modules;
    this.start();
  }

  private start() {
    const compute = (version: number, keys: number, rate: number, goal: number, masks: number, times: number, rows: number, out: number) => {
      let calc = this.mina.get(version);
      if (!calc) this.mina.set(version, (calc = new MinaCalc(this.modules.mina[version], version === 723)));
      const mem = new Uint8Array(this.e.memory.buffer);
      try {
        mem.set(calc.run(keys, rate, goal, mem.subarray(masks, masks + rows * 4), mem.subarray(times, times + rows * 4), rows), out);
        return 1;
      } catch { return 0; }
    };
    this.e = new WebAssembly.Instance(this.modules.calc, { minacalc: { compute } }).exports as typeof this.e;
  }

  private text(length: number): string {
    const at = this.e.out_ptr();
    return new TextDecoder().decode(new Uint8Array(this.e.memory.buffer, at, length).slice());
  }

  private give(bytes: Uint8Array): number {
    const p = this.e.alloc(bytes.length);
    new Uint8Array(this.e.memory.buffer).set(bytes, p);
    return p;
  }

  /** Reads a .sm or .ssc. The other calls work on the last file read. */
  read(file: Uint8Array): ChartInfo[] {
    // wasm memory only grows: start over after a huge chart
    if (this.e.memory.buffer.byteLength > 256 << 20) this.start();
    return this.guard(() => JSON.parse(this.text(this.e.read_file(this.give(file), file.length))));
  }

  osu(index: number): string {
    return this.guard(() => this.text(this.e.osu_text(index)));
  }

  /** `rates` in whole percents, 1000 more for HR */
  rate(index: number, rates: number[]): ChartResult | null {
    const list = new Uint8Array(new Int32Array(rates).buffer);
    return this.guard(() => JSON.parse(this.text(this.e.rate_chart(index, this.give(list), rates.length))));
  }

  /** Rates the text of a .osu file */
  rateOsu(file: Uint8Array, rates: number[]): ChartResult {
    const list = new Uint8Array(new Int32Array(rates).buffer);
    return this.guard(() => JSON.parse(this.text(this.e.rate_osu(this.give(file), file.length, this.give(list), rates.length))));
  }

  /** A panic leaves the instance broken, so the next call gets a new one */
  private guard<T>(f: () => T): T {
    try { return f(); } catch (error) { this.start(); throw error; }
  }
}
