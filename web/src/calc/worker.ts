import { Engine, type Modules } from "./engine.ts";
import type { ChartRow, RateRow } from "./table.ts";

export interface Job { id: number; file: File; /** chart key to the rates wanted */ want: Map<string, number[]> }
export interface Done { id: number; charts: { row: ChartRow; rates: number[] }[] }

let engine: Engine;
self.onmessage = async ({ data }: MessageEvent<Modules | Job>) => {
  if ("calc" in data) { engine = new Engine(data); return; }
  const out: Done = { id: data.id, charts: [] };
  try {
    const bytes = new Uint8Array(await data.file.arrayBuffer());
    const list = engine.read(bytes);
    for (const [i, c] of list.entries()) {
      const rates = data.want.get(c.key);
      if (!rates || out.charts.some((o) => o.row.key === c.key)) continue;
      try {
        const r = engine.rate(i, rates);
        if (r) out.charts.push({ rates, row: { key: c.key, notes: c.notes, eligible: r.eligible, rates: r.rates.map((q): RateRow => [q.dan, q.side ?? "", q.tiles.join(","), q.vibro ? 1 : 0, q.vibroShare]) } });
      } catch { engine.read(bytes); }
    }
  } catch { /* an unreadable file rates nothing */ }
  self.postMessage(out);
};
