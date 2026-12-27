// The plays: which count, which don't and why. One page of rows in the DOM at a time.
import type { Side } from "../../calc/labels.ts";
import type { Play, Result, Status } from "../../calc/player.ts";
import { explain, SKILL_NAMES } from "../contract.ts";
import { count, day, h, plays as nPlays, setText } from "./dom.ts";
import { danIcon } from "./icon.ts";
import { gradeOf } from "./person.ts";
import { PURE } from "../../calc/labels.ts";
import { fullName, isJustice, tint } from "./scale.ts";

const narrow = matchMedia("(max-width: 640px)");
const perPage = () => (narrow.matches ? 10 : 20);
const REASONS: [Status, string][] = [
  ["outside", "20 better plays"], ["repeat", "Better play on the chart"], ["low", "Accuracy too low"], ["failed", "Failed"],
  ["unfinished", "Not finished"], ["invalid", "Not valid in Etterna"], ["vibro", "Vibro"], ["rate", "Rate out of range"],
  ["unrated", "Chart has no dan"], ["unknown", "Chart not in the list"],
];
const byWorth = (a: Play, b: Play) => (b.dan ?? 0) - (a.dan ?? 0);
export const skillName = (id: string) => (id.startsWith("ln") ? "LN " : "") + (SKILL_NAMES[id] ?? id).toLowerCase();
const title = (t: string) => t[0].toUpperCase() + t.slice(1);
const pct = (v: number) => `${(v * 100).toFixed(2)}%`;

/** The plays a skill's average is made of, by the calculator's own rule */
function windowOf(plays: Play[], id: string, every = false): Set<Play> {
  if (id === "pure") return new Set(plays.filter((p) => p.pure != null).sort((a, b) => b.pure! - a.pure!).slice(0, 20));
  const list = plays.filter((p) => (p.status === "counts" || p.status === "outside") && p.skills.includes(id)).sort(byWorth).slice(0, 20);
  const cut = list.slice(0, 5).reduce((a, p) => a + p.dan!, 0) / Math.min(5, list.length || 1) - 5;
  while (!every && list.length > 4 && list[list.length - 1].dan! < cut) list.pop();
  return new Set(list);
}

function danCell(cls: string, dan: number | null, side: Side | null, name: string, pure = false) {
  const cell = h("div", { class: `c ${cls}`, role: "cell", "data-name": name });
  if (dan == null || !side) return cell;
  const names = pure ? PURE : undefined;
  const b = h("b", { class: pure && isJustice(dan) ? "justice" : "" }, cls === "worth" && danIcon(dan, side, true, names), h("span", {}, fullName(dan, side, names)));
  tint(b, dan, side);
  cell.append(b, h("span", {}, dan.toFixed(2)));
  return cell;
}

export function createList(onSkill: (id: string) => void, spread: (id: number) => Promise<number | null>) {
  let result: Result | null = null, shared = false, skill = "", reason = "", query = "", others = false, page = 0, allOsu = false;
  let windows = new Map<string, Set<Play>>();
  let newest: Play[] = [], best: Play[] = [], drawn = "";

  const head = h("h2", { id: "plays-h" });
  const note = h("p", { class: "note" });
  const viewCounts = h("button", { type: "button", onclick: () => view(false) });
  const viewOthers = h("button", { type: "button", onclick: () => view(true) });
  const views = h("div", { class: "views", role: "group", "aria-label": "Which plays" }, viewCounts, viewOthers);
  const chips = h("div", { class: "chips", role: "group", "aria-label": "Skill" });
  const search = h("input", { type: "search", placeholder: "Search songs", "aria-label": "Search songs or packs", autocomplete: "off", spellcheck: "false" });
  search.addEventListener("input", () => { query = search.value.trim().toLowerCase(); page = 0; draw(); });
  const why = h("select", { "aria-label": "Why it doesn't count" });
  why.addEventListener("change", () => { reason = why.value; page = 0; draw(); });
  const tools = h("div", { class: "tools" }, views, chips, search, why);
  const body = h("div", { class: "rows", role: "table", "aria-labelledby": "plays-h" });
  const range = h("p", { "aria-live": "polite" });
  const prev = h("button", { type: "button", class: "btn", onclick: () => turn(-1) }, "Previous");
  const nextB = h("button", { type: "button", class: "btn", onclick: () => turn(1) }, "Next");
  const pager = h("div", { class: "pager" }, range, prev, nextB);
  const el = h("section", { class: "plays", "aria-labelledby": "plays-h" }, head, note, tools, body, pager);

  function view(to: boolean) { others = to; page = 0; draw(); }
  function turn(by: number) {
    page += by; draw();
    if (el.getBoundingClientRect().top < 0) el.scrollIntoView();
  }

  const counting = (p: Play) => (shared ? p.dan != null : skill ? windows.get(skill)!.has(p) : p.status === "counts");
  const fits = (p: Play) => (!skill || (skill === "pure" ? p.pure != null : p.skills.includes(skill))) && (!query || p.score.song.toLowerCase().includes(query) || p.score.pack.toLowerCase().includes(query));

  function reasonFor(p: Play): string {
    if (skill === "pure") return "You have 20 charts with better accuracy.";
    // counts somewhere, but not in the skill being looked at
    if (p.status === "counts" && skill) return `Counts for ${p.skills.filter((s) => s !== skill).map(skillName).join(" and ") || "your dan"}. 20 better plays already fill ${skillName(skill)}.`;
    return explain(p);
  }

  /** Unstable rate from the replay, which takes a moment to come */
  function urOf(p: Play) {
    const cell = h("div", { class: "c acc", role: "cell", "data-name": "UR" });
    if (p.score.online) spread(p.score.online).then((ms) => setText(cell, ms == null ? "" : (ms * 10).toFixed(1)), () => {});
    return cell;
  }

  function rowOf(p: Play) {
    const { song, pack, steps, rate, wife, when } = p.score, clean = !!result!.grades;
    const cells = [
      h("div", { class: "c song", role: "cell", title: [song, pack, steps].filter(Boolean).join(", ") }, h("strong", {}, song || "Untitled"), h("span", {}, pack)),
      h("div", { class: "c rate", role: "cell" }, `${(rate / 100).toFixed(2)}x`),
      h("div", { class: "c kind", role: "cell" }, title(p.skills.map(skillName).join(", ") || " ")),
      h("div", { class: `c acc ${p.score.osu ? "" : gradeOf(wife)}`, role: "cell", title: gradeOf(wife), "data-name": p.score.osu ? "" : "Etterna", hidden: allOsu }, p.score.osu ? "" : clean ? `${(Math.floor(wife * 1e5) / 1e3).toFixed(3)}%` : pct(wife)),
      clean ? urOf(p) : h("div", { class: "c acc", role: "cell", "data-name": "osu!" }, (p.exact ? "" : "~") + pct(p.osu)),
      danCell("chart", p.chartDan, p.side, "chart"),
      danCell("worth", skill === "pure" ? p.pure ?? null : p.dan, p.side, "worth", skill === "pure"),
      h("div", { class: "c date", role: "cell" }, day(when)),
    ];
    if (others) cells.push(h("div", { class: "c why", role: "cell" }, reasonFor(p)));
    return h("div", { class: "row", role: "row" }, ...cells);
  }

  function draw() {
    if (!result) return;
    const mine = (others ? newest : best).filter(fits);
    if (skill === "pure" && !others) mine.sort((a, b) => b.pure! - a.pure!);
    const inView = mine.filter((p) => counting(p) !== others);
    const nCounts = others ? mine.length - inView.length : inView.length;
    const nOthers = mine.length - nCounts;
    setText(viewCounts, `Counting ${count(nCounts)}`);
    setText(viewOthers, `Not counting ${count(nOthers)}`);
    viewCounts.setAttribute("aria-pressed", String(!others));
    viewOthers.setAttribute("aria-pressed", String(others));
    views.hidden = shared;

    const label = skill ? title(skillName(skill)) + " plays" : "Plays";
    setText(head, shared ? (skill ? `Best ${skillName(skill)} plays` : "Best plays") : others ? `${label} that don't count` : `${label} that count`);
    const info = skill ? [...result.rice.skills, ...result.ln.skills].find((s) => s.id === skill) : null;
    setText(note, skill === "pure" ? "The average of your 20 most accurate charts with 200 notes or more, however hard they are. AAA is worth 4 and AAAA Beta (12). An average of AAAAA is over Kappa, in a tier of its own: Justice."
      : shared ? "A shared result holds only a few of the best plays."
      : others ? "Newest first."
      : info?.floor != null ? `${title(skillName(skill))} is the average of these. A new play worth more than ${info.floor.toFixed(2)} raises it.`
      : info ? "A skill is the average of its 20 best charts, and has a dan from 4 on."
      : result.grades ? "Your 20 best runs of 99% or more. Worth is the chart's dan plus what the accuracy adds."
      : "Best first. Worth is the chart's dan, moved up or down by your accuracy.");

    why.hidden = !others;
    if (others) {
      const n = new Map<string, number>();
      for (const p of inView) n.set(p.status, (n.get(p.status) ?? 0) + 1);
      if (reason && !n.has(reason)) n.set(reason, 0);
      const opts: [string, string][] = [["", "Every reason"], ...REASONS.filter(([s]) => n.has(s)).map(([s, t]): [string, string] => [s, `${t} (${count(n.get(s)!)})`])];
      const key = opts.join();
      if (why.dataset.key !== key) {
        why.replaceChildren(...opts.map(([v, t]) => h("option", { value: v }, t)));
        why.dataset.key = key;
      }
      why.value = reason;
    }

    const list = others && reason ? inView.filter((p) => p.status === reason) : inView;
    const PAGE = perPage();
    const pages = Math.max(1, Math.ceil(list.length / PAGE));
    page = Math.max(0, Math.min(pages - 1, page));
    const part = list.slice(page * PAGE, (page + 1) * PAGE);
    body.classList.toggle("others", others);
    allOsu = result.plays.every((p) => p.score.osu);
    body.classList.toggle("from-osu", allOsu);
    // most updates change nothing on this page: leave the rows (and what is selected or focused in them) alone
    const key = JSON.stringify([!!result.grades, others, skill, shared, query, nCounts, nOthers, part.map((p) => [p.score.id, p.score.song, p.score.when, p.status, p.dan, p.chartDan, p.osu, p.exact, p.skills])]);
    const same = key === drawn;
    drawn = key;
    if (same) { /* keep */ } else if (part.length) {
      const names = ["Song", "Rate", "Skill", "Etterna", result.grades ? "UR" : "osu!", "Chart", "Worth", "Played"];
      body.replaceChildren(h("div", { class: "row head", role: "row" }, ...names.map((n) => h("div", { class: "c", role: "columnheader", hidden: n === "Etterna" && allOsu }, n))), ...part.map(rowOf));
    } else {
      const elsewhere = others ? nCounts : nOthers;
      const none = h("div", { class: "none", role: "row" }, h("span", { role: "cell" }, query ? `No song or pack matches "${search.value.trim()}" here.` : others ? "Nothing here." : "No plays count here yet."));
      if (elsewhere && !shared) none.append(h("button", { type: "button", class: "btn", onclick: () => view(!others) },
        others ? `Show ${nPlays(elsewhere)} that ${elsewhere === 1 ? "counts" : "count"}` : `Show ${nPlays(elsewhere)} that ${elsewhere === 1 ? "doesn't" : "don't"} count`));
      else if (query && skill) none.append(h("button", { type: "button", class: "btn", onclick: () => { onSkill(""); search.focus(); } }, "Search every skill"));
      body.replaceChildren(none);
    }
    pager.hidden = pages < 2;
    setText(range, `${count(page * PAGE + 1)} to ${count(page * PAGE + part.length)} of ${count(list.length)}`);
    prev.disabled = page === 0;
    nextB.disabled = page === pages - 1;
  }

  narrow.addEventListener("change", draw);

  return {
    el,
    set(to: Result, isShared: boolean, chosen: string) {
      if (chosen !== skill) page = 0;
      if (!!to.grades !== !!result?.grades) { page = 0; others = false; }
      if (to !== result) {
        best = [...to.plays].sort(byWorth);
        newest = [...to.plays].sort((a, b) => (a.score.when < b.score.when ? 1 : a.score.when > b.score.when ? -1 : 0));
        const ids = [...to.rice.skills, ...to.ln.skills].map((s) => s.id);
        windows = new Map(ids.map((id) => [id, windowOf(to.plays, id, !!to.grades)]));
        const ln = to.ln.dan != null;
        const shownIds = ["", ...to.rice.skills.map((s) => s.id), ...(ln ? to.ln.skills.map((s) => s.id) : [])];
        if (chips.dataset.key !== shownIds.join()) {
          chips.dataset.key = shownIds.join();
          chips.replaceChildren(...shownIds.map((id) => h("button", { type: "button", "data-id": id, onclick: () => onSkill(id) }, id ? title(skillName(id)) : "All")));
        }
      }
      result = to; shared = isShared; skill = chosen;
      if (shared) others = false;
      for (const c of chips.children) c.setAttribute("aria-pressed", String((c as HTMLElement).dataset.id === skill));
      draw();
    },
    reset() { result = null; reason = query = search.value = ""; others = false; page = 0; },
  };
}
