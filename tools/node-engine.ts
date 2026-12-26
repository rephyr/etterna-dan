import { readFile } from "node:fs/promises";
import { Engine, loadModules } from "../web/src/calc/engine.ts";

export const modules = () => loadModules((name) => readFile(new URL(`../web/public/calc/${name}`, import.meta.url)));
export const engine = async () => new Engine(await modules());
