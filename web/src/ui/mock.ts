// Dev only: shows a design with a real result, without the app behind it.
// ?state=start | error | reading | result | partial | thin | shared
import { rate } from "../calc/player.ts";
import type { Actions, Mount, State } from "./contract.ts";

export async function preview(mount: Mount) {
  const f = await (await fetch("/fixture.json")).json();
  const base = { name: f.name, profiles: [f.name], profile: 0, result: f.result, days: f.history, progress: null, needsSongs: false, shared: false };
  const top = f.result.plays.filter((p: { status: string }) => p.status === "counts").sort((a: { dan: number }, b: { dan: number }) => b.dan - a.dan);
  const states: Record<string, State> = {
    start: { kind: "start" },
    error: { kind: "start", error: "That file isn't an Etterna.xml." },
    reading: { kind: "reading" },
    choose: { kind: "choose", profiles: [{ name: f.name, scores: 4523, last: "2026-12-26 10:00:00" }, { name: "accuracy arc 2", scores: 1, last: "" }] },
    result: { kind: "result", view: { ...base, profiles: [f.name, "accuracy arc 2"] } },
    partial: { kind: "result", view: { ...base, progress: { done: 132, total: 410 }, needsSongs: true } },
    // a new player: three plays, no dan yet
    thin: { kind: "result", view: { ...base, name: "a", days: [], result: { ...rate([], () => undefined), plays: top.slice(0, 3) } } },
    shared: { kind: "result", view: { ...base, days: [], shared: true, result: { ...f.result, unknown: [], plays: top.slice(0, 8) } } },
  };
  const say = (what: string) => (...a: unknown[]) => { console.log(what, a); };
  const show = () => states[new URLSearchParams(location.search).get("state") ?? "result"];
  const update = mount(document.querySelector("#app")!, {
    files: true,
    openName: () => { update({ kind: "reading", online: "Emi" }); setTimeout(() => update(states.result), 900); },
    openOsu: say("openOsu"),
    openFile: () => { update(states.reading); setTimeout(() => update(states.result), 900); },
    openDrop: () => { update(states.reading); setTimeout(() => update(states.result), 900); },
    openFolder: say("openFolder"), pickProfile: say("pickProfile"),
    share: async () => location.href, forget: () => update(states.start),
  } satisfies Actions);
  update(show());
}
