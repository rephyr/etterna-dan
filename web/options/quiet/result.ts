import { SKILL_NAMES, type Actions, type State, type View } from "../../src/ui/contract.ts";
import type { Ladder, Play, Skill } from "../../src/calc/player.ts";
import type { Side } from "../../src/calc/labels.ts";
import { add, count, danText, danWord, fill, groupCounted, h, nextStep, num, type Child } from "./dom.ts";
import { howItWorks, picker } from "./start.ts";
import { playsTable } from "./plays.ts";
import { timeChart } from "./time.ts";

const NEED = 4;

export function resultPage(page: HTMLElement, actions: Actions) {
  const who = h("div", { class: "who" });
  const copied = h("span", { class: "copied", role: "status" });
  let timer = 0;
  const copy = h("button", { type: "button", class: "link", click: async () => {
    clearTimeout(timer);
    try { await actions.share(); copied.textContent = "Copied"; }
    catch { copied.textContent = "Could not copy the link"; }
    timer = window.setTimeout(() => { copied.textContent = ""; }, 3000);
  } }, "Copy link to this result");
  const again = h("button", { type: "button", class: "link", click: () => actions.forget() }, "Start over");
  const word = h("h1", { tabindex: "-1", class: "word" });
  const say = h("div", { class: "say" });
  const status = progressAndSongs(actions);
  const own = h("div", { class: "own" }, h("h2", null, "See yours"), h("p", null, "Drop your Etterna folder or Etterna.xml anywhere on this page, or choose it here."), picker(actions));
  const skills = h("section", { class: "skills", "aria-labelledby": "skills-title" });
  const ln = h("section", { class: "ln", "aria-labelledby": "ln-title" });
  const plays = playsTable();
  const time = timeChart();
  fill(page,
    h("header", { class: "top" }, h("span", { class: "site" }, "Etterna Dan"), who, h("div", { class: "top-end" }, copied, copy, again)),
    h("main", null,
      h("div", { class: "hero" }, word, say, h("div", { class: "hero-side" }, status.el, own)),
      skills, ln, plays.el, time.el),
    howItWorks());

  // the word is as large as the window allows, so its real width in em sets the size
  const fit = () => {
    const probe = h("span", { style: "position:absolute;visibility:hidden;white-space:nowrap;font-size:100px;letter-spacing:-.035em;font-weight:400" }, word.textContent);
    page.append(probe);
    word.style.setProperty("--w", (probe.offsetWidth / 100 + 0.02).toFixed(2));
    probe.remove();
  };
  document.fonts.addEventListener("loadingdone", fit);

  let last: View | null = null;
  return (state: State) => {
    if (state.kind !== "result") return;
    const v = state.view;
    if (!last || last.name !== v.name || last.profile !== v.profile || last.profiles.join("\n") !== v.profiles.join("\n")) showWho(who, v, actions);
    copy.hidden = v.shared;
    again.hidden = v.shared;
    own.hidden = !v.shared;
    status.update(v);
    if (last?.result !== v.result || last.shared !== v.shared || !last.progress !== !v.progress) {
      const counted = groupCounted(v.result.plays);
      const { rice, ln: long } = v.result;
      const text = rice.dan != null ? danText(rice.dan, "rc") : v.progress ? "Rating charts" : "No dan yet";
      if (word.dataset.text !== text) {
        word.dataset.text = text;
        word.textContent = text;
        fit();
      }
      word.classList.toggle("deep", /[py]/.test(text));
      word.classList.toggle("none", rice.dan == null);
      fill(say, ...sentences(v));
      const pick = v.shared ? null : (id: string) => plays.show(id);
      keepFocus(skills, () => fill(skills, h("h2", { id: "skills-title" }, "Skills"), ...strips(rice, counted, pick)));
      const credited = v.result.plays.some((p) => p.side === "ln" && p.dan != null);
      ln.hidden = long.dan == null && !credited;
      if (!ln.hidden) keepFocus(ln, () => fill(ln,
        h("h2", { id: "ln-title" }, "Long notes"),
        h("p", { class: "ln-dan" }, long.dan != null ? danWord(long.dan, "ln", true) : "No LN dan yet"),
        h("p", { class: "ln-note" }, long.dan != null
          ? "Your long note dan. Etterna doesn\u2019t record releases, so it is rougher than the other one."
          : "It takes 4 long note charts that count."),
        h("div", { class: "ln-strips" }, ...strips(long, counted, pick))));
      plays.update(v, counted);
    }
    if (last?.days !== v.days) time.update(v.days);
    last = v;
  };
}

/** Rebuilding a part keeps keyboard focus on the same control */
function keepFocus(el: HTMLElement, build: () => void) {
  const id = el.contains(document.activeElement) ? (document.activeElement as HTMLElement).dataset.key : null;
  build();
  if (id) el.querySelector<HTMLElement>(`[data-key="${id}"]`)?.focus({ preventScroll: true });
}

function showWho(el: HTMLElement, v: View, actions: Actions) {
  if (v.shared || v.profiles.length < 2) { fill(el, v.name); return; }
  const select = h("select", { "aria-label": "Profile", change: () => actions.pickProfile(select.selectedIndex) },
    ...v.profiles.map((name) => h("option", null, name || "Unnamed")));
  select.selectedIndex = v.profile;
  fill(el, select);
}

function progressAndSongs(actions: Actions) {
  const text = h("p");
  const line = h("div", { class: "bar-fill" });
  const bar = h("div", { class: "bar", role: "progressbar", "aria-label": "Charts rated", "aria-valuemin": "0" }, line);
  const progress = h("div", { class: "progress" }, text, bar);
  const songsText = h("p");
  const songs = h("div", { class: "songs" }, songsText, h("button", { type: "button", class: "button", click: () => actions.openFolder() }, "Choose the Songs folder"));
  const el = h("div", { class: "status" }, progress, songs);
  return { el, update(v: View) {
    progress.hidden = !v.progress;
    if (v.progress) {
      const { done, total } = v.progress;
      text.textContent = `Rating charts, ${num(done)} of ${num(total)}. Your dan can still change.`;
      line.style.transform = `scaleX(${total ? done / total : 0})`;
      bar.setAttribute("aria-valuemax", String(total));
      bar.setAttribute("aria-valuenow", String(done));
    }
    songs.hidden = !v.needsSongs;
    if (v.needsSongs) {
      const charts = new Set(v.result.unknown.map((s) => s.chart)).size;
      songsText.textContent = `${count(v.result.unknown.length, "play")} ${v.result.unknown.length === 1 ? "is" : "are"} on ${count(charts, "chart")} this site hasn\u2019t rated. Drop your Etterna Songs folder here and they get rated in your browser.`;
    }
    el.hidden = progress.hidden && songs.hidden;
  } };
}

/** The answer in words, from the player's own numbers */
function sentences(v: View): Node[] {
  const { rice } = v.result;
  const p = (cls: string, ...c: Child[]) => h("p", { class: cls }, ...c);
  const their = v.shared, has = their ? "They have" : "You have";
  if (rice.dan == null) {
    const n = v.result.plays.filter((x) => x.side === "rc" && x.dan != null && x.status !== "repeat").length;
    if (v.progress) return [p("lead", "Your dan shows up as soon as enough charts are rated.")];
    return [
      p("lead", n ? `${count(n, "chart")} ${n === 1 ? "counts" : "count"} so far. ` : "None of the plays count yet. ", `It takes ${NEED} for a dan${their || n >= NEED ? "" : `, so ${NEED - n} more`}.`),
      p("", "A play counts when you finish the chart with about 96% osu! accuracy. The table below shows what each play reached."),
    ];
  }
  const out = [p("lead", `is ${their ? `${v.name}\u2019s` : "your"} osu!mania dan, `, h("span", { class: "nowrap" }, `${rice.dan.toFixed(2)} exactly.`))];
  const next = nextStep(rice.dan, "rc");
  if (next && !their) out.push(p("", `It needs ${next.away.toFixed(2)} more to become ${next.name}.`));
  const rated = rice.skills.filter((s) => s.dan != null).sort((a, b) => a.dan! - b.dan!);
  const low = rated[0], high = rated[rated.length - 1];
  if (rated.length > 1 && high.dan! > low.dan!) {
    const name = SKILL_NAMES[low.id];
    out.push(p("", `${name} holds it down at `, danWord(low.dan!, "rc", true), ". ", ...(their ? [] : raise(low, name.toLowerCase())),
      ` ${SKILL_NAMES[high.id]} is the strongest at `, danWord(high.dan!, "rc", true), "."));
  }
  const open = rice.skills.filter((s) => s.dan == null).map((s) => SKILL_NAMES[s.id]);
  if (open.length) out.push(p("", `${open.join(" and ")} ${open.length === 1 ? "has" : "have"} no dan yet. ${has} under ${NEED} charts there.`));
  return out;
}
function raise(s: Skill, name: string): Child[] {
  const beat = s.floor ?? s.dan!;
  return [`To raise it, pass a new ${name} chart harder than `, danWord(beat, "rc", true), h("span", { class: "nowrap" }, ` (${beat.toFixed(2)})`), " with 96% osu! accuracy."];
}

/** One line per skill: its dan, how full it is, and where its best plays sit on the dan scale */
function strips(ladder: Ladder, counted: Map<string, Play[]>, pick: ((id: string) => void) | null): Node[] {
  const side: Side = ladder.side;
  const lists = ladder.skills.map((s) => pick ? (counted.get(s.id) ?? []).map((p) => p.dan!) : []);
  const values = [...lists.flat(), ...ladder.skills.flatMap((s) => s.dan ?? [])];
  const from = values.length ? Math.floor(Math.min(...values)) : 0;
  const to = values.length ? Math.max(from + 1, Math.ceil(Math.max(...values))) : 1;
  const at = (v: number) => `${((v - from) / (to - from)) * 100}%`;
  const place = (el: HTMLElement, v: number) => { el.style.left = at(v); return el; };
  const levels = Array.from({ length: to - from + 1 }, (_, i) => from + i).filter((l) => l > 0 && (to - from < 9 || (l - from) % 2 === 0));
  const rows = ladder.skills.map((s, i) => {
    const name = SKILL_NAMES[s.id];
    const have = Math.max(s.have, pick ? (counted.get(s.id) ?? []).filter((p) => p.skills[0] === s.id).length : 0);
    const strip = h("div", { class: "strip", "aria-hidden": "true" },
      ...levels.map((l) => place(h("i", { class: "level" }), l)),
      ...lists[i].map((d) => place(h("i", { class: "tick" }), d)),
      s.dan != null && place(h("i", { class: "mean" }), s.dan));
    return h("li", { class: "skill" },
      h("span", { class: "skill-name" }, pick && have ? h("button", { type: "button", class: "link", "data-key": s.id, title: `Show the ${name.toLowerCase()} plays`, click: () => pick(s.id) }, name) : name),
      h("span", { class: "skill-dan" }, s.dan != null ? danWord(s.dan, side, true) : h("span", { class: "dim" }, "No dan")),
      h("span", { class: "skill-have" }, `${have} of ${s.need} plays`),
      strip,
      h("span", { class: "skill-raise" }, s.dan == null ? `Needs ${Math.max(1, NEED - have)} more` : pick ? `Raised by a play over ${(s.floor ?? s.dan).toFixed(2)}` : s.dan.toFixed(2)));
  });
  const key = !values.length ? null : h("div", { class: "scale", "aria-hidden": "true" }, h("div", null, ...levels.map((l) => place(h("span", null, danText(l, side)), l))));
  const list = h("ul", null, ...rows);
  const note = pick && values.length > 0 && h("p", { class: "strip-note" }, "Each line is one play that counts, placed by what it is worth.", ladder.skills.some((s) => s.dan != null) && " The pink line is their average, the skill\u2019s dan.");
  const wrap = h("div", { class: "strips" });
  add(wrap, key, list, note);
  return [wrap];
}
