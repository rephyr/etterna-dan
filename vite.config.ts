import { existsSync, readFileSync } from "node:fs";
import { defineConfig } from "vite";

export default defineConfig({
  root: "web",
  base: "./",
  build: { outDir: "../dist", emptyOutDir: true, target: "es2022" },
  plugins: [{
    name: "fixture", // your own result from tools/score.ts, for the design previews; never built into the site
    configureServer(server) {
      server.middlewares.use("/fixture.json", (_req, res) => {
        const f = new URL("local/emilia.json", import.meta.url);
        res.setHeader("content-type", "application/json");
        res.end(existsSync(f) ? readFileSync(f) : "null");
      });
    },
  }],
});
