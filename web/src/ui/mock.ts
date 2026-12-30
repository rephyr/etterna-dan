// Dev only: shows a design with a real result, without the app behind it.
// ?state=start | error | reading | result | partial | thin | shared | both | three | course
import { cleanResult } from "../calc/clean.ts";
import { rate } from "../calc/player.ts";
import type { Score } from "../etterna/xml.ts";
import type { Actions, Mount, State } from "./contract.ts";

export async function preview(mount: Mount) {
  const f = await (await fetch("/fixture.json")).json();
  const base = { country: "FI", avatar: null, name: f.name, profiles: [f.name], names: { etterna: f.name }, profile: 0, result: f.result, days: f.history, progress: null, needsSongs: false, shared: false };
  const top = f.result.plays.filter((p: { status: string }) => p.status === "counts").sort((a: { dan: number }, b: { dan: number }) => b.dan - a.dan);
  const states: Record<string, State> = {
    start: { kind: "start" },
    error: { kind: "start", error: "That file isn't an Etterna.xml." },
    reading: { kind: "reading" },
    choose: { kind: "choose", profiles: [{ name: f.name, scores: 4523, last: "2026-12-26 10:00:00" }, { name: "accuracy arc 2", scores: 1, last: "" }] },
    result: { kind: "result", view: { ...base, profiles: [f.name, "accuracy arc 2"] } },
    partial: { kind: "result", view: { ...base, progress: { done: 132, total: 410 }, needsSongs: true } },
    course: { kind: "result", view: { ...base, result: { ...f.result, rice: { ...f.result.rice, dan: 14.31, course: { name: "REFORM Delta", dan: 14.31 } } } } },
    // a new player: three plays, no dan yet
    thin: { kind: "result", view: { ...base, name: "a", days: [], result: { ...rate([], () => undefined), plays: top.slice(0, 3) } } },
    both: { kind: "result", view: { ...base, name: "Player", profiles: ["Player"], names: { etterna: "Player", osu: "Player2" }, games: { show: "both", dans: { both: 13.07, etterna: 13.06, osu: 10.57 } } } },
    three: { kind: "result", view: { ...base, name: "Player", profiles: ["Player"], names: { etterna: "Player", osu: "Player2", quaver: "Player" }, games: { show: "both", dans: { both: 13.12, etterna: 13.06, osu: 10.57, quaver: 12.4 } } } },
    shared: { kind: "result", view: { ...base, days: [], shared: true, result: { ...f.result, unknown: [], plays: top.slice(0, 8) } } },
  };
  const row = (name: string, dan: number, more = {}) => ({ name, country: "FI", dan, skills: [dan, dan - 0.2, dan + 0.3, dan - 0.1], scores: 400, unknown: 3, at: Date.now(), ...more });
  const say = (what: string) => (...a: unknown[]) => { console.log(what, a); };
  const show = () => states[new URLSearchParams(location.search).get("state") ?? "result"];
  const update = mount(document.querySelector("#app")!, {
    files: true,
    games: ["etterna", "osu", "quaver"],
    openNames: () => { update({ kind: "reading", online: "Emi" }); setTimeout(() => update(states.result), 900); },
    add: async () => { update(states.both); }, showGame: say("showGame"), accuracy: async () => cleanResult(f.result.plays.map((p: { score: Score }) => p.score), () => undefined), spread: async () => 7.4, remove: () => update(states.result),
    board: {
      osu: true,
      list: async () => [row("Player", 13.06, { osu: { name: "Player2", dan: 10.57, skills: [10, 11, 10, 11] }, both: { dan: 13.07, skills: [13, 13, 13.3, 12.9] } }), row("Second player", 12.7), row("Third", 11.06, { only: "osu", osu: { name: "Third", dan: 11.06, skills: [11, 11, 11, 11] } })],
      renew: async (name) => row(name, 12),
      connect: { plays: async (maps, own) => ({ maps: maps.length, own: own.length, minutes: 6 }), account: () => ({ osu: null, etterna: null }), login: say("login"), logout: say("logout"), code: async (name) => ({ name, code: "dan-0123456789" }), check: async () => {}, join: async () => row("Player", 13), undo: async () => {}, leave: async () => {} },
    },
    openFile: () => { update(states.reading); setTimeout(() => update(states.result), 900); },
    openDrop: () => { update(states.reading); setTimeout(() => update(states.result), 900); },
    openFolder: say("openFolder"), pickProfile: say("pickProfile"),
    share: async () => location.href, forget: () => update(states.start),
  } satisfies Actions);
  update(show());
}
