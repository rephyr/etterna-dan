// local/charts.jsonl to web/public/calc/charts.bin (gzip)
import { readFileSync, writeFileSync } from "node:fs";
import { gzipSync } from "node:zlib";
import { packTable, type ChartRow } from "../web/src/calc/table.ts";

const rows = new Map<string, ChartRow>();
for (const l of readFileSync(new URL("../local/charts.jsonl", import.meta.url), "utf8").split("\n")) {
  if (l) { const c = JSON.parse(l) as ChartRow; rows.set(c.key, c); }
}
const packed = gzipSync(packTable([...rows.values()]), { level: 9 });
writeFileSync(new URL("../web/public/calc/charts.bin", import.meta.url), packed);
console.log(`${rows.size} charts, ${(packed.length / 1e6).toFixed(2)} MB`);
