import { loadModules } from "./engine.ts";
import type { Done, Job } from "./worker.ts";

/** Rates chart files on a few workers. Made on first use: most visitors never need it. */
export class Pool {
  private readonly idle: Worker[] = [];
  private readonly waiting: ((w: Worker) => void)[] = [];
  private readonly all: Worker[] = [];
  private id = 0;

  static async start(base: string): Promise<Pool> {
    const modules = await loadModules(async (name) => {
      const r = await fetch(`${base}calc/${name}`);
      if (!r.ok) throw new Error(`${name}: ${r.status}`);
      return r.arrayBuffer();
    });
    const pool = new Pool();
    const count = Math.max(1, Math.min(8, (navigator.hardwareConcurrency || 4) - 2));
    for (let i = 0; i < count; i++) {
      const w = new Worker(new URL("./worker.ts", import.meta.url), { type: "module" });
      w.postMessage(modules);
      pool.all.push(w);
      pool.idle.push(w);
    }
    return pool;
  }

  async run(file: File, want: Map<string, number[]>, osu?: string): Promise<Done["charts"]> {
    const w = this.idle.pop() ?? (await new Promise<Worker>((r) => this.waiting.push(r)));
    const job: Job = { id: ++this.id, file, want, osu };
    const done = await new Promise<Done>((resolve) => {
      w.onmessage = (e) => resolve(e.data);
      w.onerror = () => resolve({ id: job.id, charts: [] });
      w.postMessage(job);
    });
    const next = this.waiting.shift();
    if (next) next(w); else this.idle.push(w);
    return done.charts;
  }

  get size() { return this.all.length; }
  stop() { for (const w of this.all) w.terminate(); }
}
