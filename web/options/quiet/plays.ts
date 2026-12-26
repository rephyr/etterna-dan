import { explain, SKILL_NAMES, type View } from "../../src/ui/contract.ts";
import type { Play, Status } from "../../src/calc/player.ts";
import { count, danCell, danText, dateText, fill, h, num, pct, rateText, svg, type Child } from "./dom.ts";

const PAGE = 30;
type Show = "counts" | "others" | "all";
type Key = "song" | "rate" | "wife" | "osu" | "chart" | "dan" | "when";

const WHY: Record<Status, string> = {
  counts: "Counts", outside: "20 better plays", repeat: "Better play exists", low: "Accuracy too low", failed: "Failed",
  unfinished: "Not finished", invalid: "Not valid in Etterna", vibro: "Can be vibrated", rate: "Rate not rated", unrated: "Chart has no dan", unknown: "Chart not rated yet",
};
const JUDGES = ["Marvelous", "Perfect", "Great", "Good", "Bad", "Miss"];
const VALUE: Record<Key, (p: Play) => number | string | null> = {
  song: (p) => p.score.song.toLowerCase(), rate: (p) => p.score.rate, wife: (p) => p.score.wife, osu: (p) => p.osu,
  chart: (p) => p.chartDan, dan: (p) => p.dan, when: (p) => p.score.when,
};
const COLUMNS: [Key | null, string][] = [["song", "Song"], ["rate", "Rate"], ["wife", "Etterna"], ["osu", "osu!"], ["chart", "Chart\u2019s dan"], ["dan", "Worth"], [null, ""], ["when", "Played"]];
const skillName = (id: string) => (id.startsWith("ln") ? `LN ${SKILL_NAMES[id].toLowerCase()}` : SKILL_NAMES[id]);

export function playsTable() {
  let view: View | null = null, counted = new Map<string, Play[]>(), countsIn = new Map<Play, string[]>();
  let show: Show = "counts", skill = "", query = "", sort: Key = "dan", down = true, at = 0;
  let matches: Play[] = [];
  const open = new Set<string>();

  const title = h("h2", { id: "plays-title" }, "Plays");
  const shows = h("div", { class: "choice", role: "group", "aria-label": "Which plays" });
  const skills = h("div", { class: "choice", role: "group", "aria-label": "Skill" });
  const search = h("input", { type: "search", placeholder: "Search song or pack", autocomplete: "off", spellcheck: "false", "aria-label": "Search by song or pack", input: () => { query = search.value.trim().toLowerCase(); at = 0; render(); } });
  const order = h("select", { "aria-label": "Sort by", change: () => { const [k, d] = order.value.split(" "); sort = k as Key; down = d === "down"; at = 0; render(); } },
    ...([["dan down", "Worth most first"], ["when down", "Newest first"], ["osu down", "Best accuracy first"], ["chart down", "Hardest first"], ["song up", "Song A to Z"]]).map(([v, t]) => h("option", { value: v }, t)));
  const custom = h("option", { value: "custom", hidden: true }, "Sorted by column");
  order.append(custom);
  const finder = h("div", { class: "find" }, h("label", { class: "search" }, lens(), search), h("div", { class: "order" }, order));
  const rail = h("div", { class: "rail" }, title, shows, skills, finder);

  const heads = COLUMNS.map(([key, label], i) => h("div", { role: "columnheader", class: `c${i + 1}` },
    key ? h("button", { type: "button", click: () => {
      if (sort === key) down = !down; else { sort = key; down = key !== "song"; }
      at = 0; render();
    } }, label, arrow()) : label));
  const body = h("div", { role: "rowgroup" });
  const table = h("div", { class: "table", role: "table", "aria-labelledby": "plays-title" },
    h("div", { role: "rowgroup", class: "head" }, h("div", { role: "row", class: "row" }, h("div", { role: "columnheader", class: "c0" }, h("span", { class: "sr" }, "Place")), ...heads)), body);
  const empty = h("div", { class: "empty" });
  const where = h("p", { role: "status" });
  const turn = (by: number) => {
    at += by;
    render();
    // a button that just turned off would drop keyboard focus
    if (back.disabled) next.focus({ preventScroll: true });
    else if (next.disabled) back.focus({ preventScroll: true });
    el.scrollIntoView({ block: "start" });
  };
  const back = h("button", { type: "button", class: "button", click: () => turn(-1) }, "Previous");
  const next = h("button", { type: "button", class: "button", click: () => turn(1) }, "Next");
  const pager = h("div", { class: "pager" }, where, back, next);
  const el = h("section", { class: "plays", "aria-labelledby": "plays-title" }, rail, h("div", { class: "list" }, table, empty, pager));

  const inShow = (p: Play, s: Show) => s === "all" || (s === "counts") === (p.status === "counts");
  const inSkill = (p: Play, id: string) => !id || (show === "counts" ? !!countsIn.get(p)?.includes(id) : p.skills.includes(id));
  const found = (p: Play) => !query || `${p.score.song}\n${p.score.pack}`.toLowerCase().includes(query);

  /** Buttons that stay the same elements between updates, so focus stays */
  function choice(box: HTMLElement, items: [string, string, number][], current: string, pick: (id: string) => void) {
    items.forEach(([id, label, n], i) => {
      let b = box.children[i] as HTMLButtonElement | undefined;
      if (!b) { b = h("button", { type: "button", click: (e) => pick((e.currentTarget as HTMLElement).dataset.id!) }, h("span"), h("span", { class: "n" })); box.append(b); }
      b.dataset.id = id;
      b.setAttribute("aria-pressed", String(id === current));
      b.children[0].textContent = label;
      b.children[1].textContent = num(n);
    });
    while (box.children.length > items.length) box.lastChild!.remove();
  }
  function setShow(s: Show) {
    show = s; at = 0; down = true;
    sort = s === "counts" ? "dan" : "when";
    render();
  }

  function render() {
    if (!view) return;
    const all = view.result.plays, hits = all.filter(found);
    const total = (s: Show) => hits.reduce((n, p) => n + (inShow(p, s) ? 1 : 0), 0);
    const onlyCounts = all.every((p) => p.status === "counts");
    shows.hidden = onlyCounts;
    if (!onlyCounts) choice(shows, [["counts", "Counting", total("counts")], ["others", "Left out", total("others")], ["all", "All", hits.length]], show, (id) => setShow(id as Show));
    const shown = hits.filter((p) => inShow(p, show));
    const ids = [...view.result.rice.skills, ...view.result.ln.skills].map((s) => s.id)
      .filter((id) => !id.startsWith("ln") || id === skill || all.some((p) => p.dan != null && p.skills.includes(id)));
    const few = all.length <= 10;
    skills.hidden = finder.hidden = few;
    choice(skills, [["", "Every skill", shown.length], ...ids.map((id): [string, string, number] => [id, skillName(id), shown.filter((p) => inSkill(p, id)).length])], skill,
      (id) => { skill = id; at = 0; render(); });

    const value = VALUE[sort], sign = down ? -1 : 1;
    matches = shown.filter((p) => inSkill(p, skill)).sort((a, b) => {
      const x = value(a), y = value(b);
      if (x === y) return a.score.id < b.score.id ? -1 : 1;
      if (x == null) return 1;
      if (y == null) return -1;
      return x < y ? -sign : sign;
    });
    at = Math.max(0, Math.min(at, Math.ceil(matches.length / PAGE) - 1));
    const from = at * PAGE, rows = matches.slice(from, from + PAGE);

    heads.forEach((head, i) => {
      const key = COLUMNS[i][0];
      if (key) head.setAttribute("aria-sort", key !== sort ? "none" : down ? "descending" : "ascending");
      else head.textContent = show === "counts" ? "Counts for" : "Why not";
    });
    if (show === "all") heads[6].textContent = "Does it count";
    const chosen = `${sort} ${down ? "down" : "up"}`;
    order.value = [...order.options].some((o) => o.value === chosen) ? chosen : "custom";

    const focus = body.contains(document.activeElement) ? (document.activeElement as HTMLElement).dataset.id : null;
    const old = new Map([...body.children].map((c) => [(c as HTMLElement).dataset.row!, c as HTMLElement]));
    const fresh = rows.map((p, i) => {
      const sig = `${from + i} ${show} ${p.status} ${p.dan} ${p.osu} ${countsIn.get(p)?.join()} ${open.has(p.score.id)}`;
      const was = old.get(p.score.id);
      // an open row explains itself with other plays, so it is built again
      return was && was.dataset.sig === sig && !open.has(p.score.id) ? was : line(p, from + i + 1, sig);
    });
    if (fresh.length !== body.children.length || fresh.some((r, i) => r !== body.children[i])) {
      body.replaceChildren(...fresh);
      if (focus) body.querySelector<HTMLElement>(`button[data-id="${CSS.escape(focus)}"]`)?.focus({ preventScroll: true });
    }

    table.classList.toggle("others", show !== "counts");
    table.hidden = !matches.length;
    empty.hidden = !!matches.length;
    if (!matches.length) fill(empty, h("p", null, query ? `No plays match \u201c${search.value.trim()}\u201d here.` : show === "counts" ? "No plays count here yet." : "No plays here."),
      (!!query || !!skill || (show !== "all" && all.length > 0)) && h("button", { type: "button", class: "button", click: () => { query = search.value = ""; skill = ""; setShow("all"); search.focus({ preventScroll: true }); } }, "Show all plays"));
    pager.hidden = !matches.length;
    where.textContent = matches.length > PAGE ? `${num(from + 1)} to ${num(from + rows.length)} of ${num(matches.length)}` : count(matches.length, "play");
    back.hidden = next.hidden = matches.length <= PAGE;
    back.disabled = at === 0;
    next.disabled = from + PAGE >= matches.length;
  }

  function line(p: Play, place: number, sig: string): HTMLElement {
    const { score: s } = p, isOpen = open.has(s.id), side = p.side ?? "rc", counts = p.status === "counts";
    const none = () => h("span", { class: "dim no" }, "\u2013");
    const detailId = `play-${s.id}`;
    const cell = (i: number, ...c: Child[]) => h("div", { role: "cell", class: `c${i}` }, ...c);
    const names = (countsIn.get(p) ?? p.skills).map(skillName).join(", ");
    return h("div", { role: "presentation", class: isOpen ? "play open" : "play", "data-row": s.id, "data-sig": sig },
      h("div", { role: "row", class: "row" },
        cell(0, num(place)),
        cell(1, h("button", { type: "button", "data-id": s.id, "aria-expanded": String(isOpen), "aria-controls": isOpen && detailId, click: () => { if (!open.delete(s.id)) open.add(s.id); render(); } },
          chevron(), h("span", { class: "song", title: s.song }, h("bdi", null, s.song || "Untitled"), h("bdi", { class: "pack" }, s.pack)))),
        cell(2, rateText(s.rate)), cell(3, pct(s.wife)), cell(4, pct(p.osu)),
        cell(5, p.chartDan != null ? danCell(p.chartDan, side) : none()),
        h("div", { role: "cell", class: counts ? "c6 mine" : "c6" }, p.dan != null ? danCell(p.dan, side) : none()),
        cell(7, counts ? names || "Long notes" : WHY[p.status]),
        cell(8, dateText(s.when))),
      isOpen && h("div", { role: "row", class: "detail", id: detailId }, h("div", { role: "cell" }, ...detail(p))));
  }

  function detail(p: Play): Node[] {
    const { score: s } = p, side = p.side ?? "rc";
    const out: Node[] = [h("p", { class: "why" }, p.status === "counts" && countsIn.get(p)?.length ? `Counts toward ${countsIn.get(p)!.map((id) => {
      const list = counted.get(id)!;
      return `${skillName(id)}, as number ${list.indexOf(p) + 1} of ${list.length}`;
    }).join(", and ")}.` : explain(p))];
    if (p.dan != null && p.chartDan != null && p.bar != null) {
      const over = (p.osu - p.bar) * 100, gain = p.dan - p.chartDan;
      const line = `${Math.abs(over).toFixed(2)} points ${over < 0 ? "under" : "over"} the ${Math.round(p.bar * 100)}% pass line`;
      out.push(h("p", null, `At ${rateText(s.rate)} the chart is ${danText(p.chartDan, side)} (${p.chartDan.toFixed(2)}). ${pct(p.osu)} is ${line}, `,
        Math.abs(gain) < 0.005 ? "so the play is worth the same as the chart." : `which ${gain > 0 ? "adds" : "takes off"} ${Math.abs(gain).toFixed(2)}. The play is worth ${danText(p.dan, side)} (${p.dan.toFixed(2)}).`));
    }
    if (p.status === "repeat") {
      const best = view!.result.plays.find((o) => o.score.chart === s.chart && o.side === p.side && o.status !== "repeat" && o.dan != null);
      if (best) out.push(h("p", null, `The better one: ${rateText(best.score.rate)} with ${pct(best.osu)}${best.score.when ? ` on ${dateText(best.score.when)}` : ""}, worth ${danText(best.dan!, side)} (${best.dan!.toFixed(2)}).`));
    }
    out.push(h("p", { class: "judges" }, ...s.judges.map((n, i) => h("span", null, `${JUDGES[i]} `, h("b", null, num(n))))));
    out.push(h("p", { class: "dim" }, [s.pack, s.steps, dateText(s.when)].filter(Boolean).join(", "), ". ", p.exact ? "osu! accuracy is from the replay." : "osu! accuracy is estimated from the judgement counts."));
    return out;
  }

  return {
    el,
    /** Jump here with one skill's counting plays */
    show(id: string) {
      skill = id; query = search.value = "";
      setShow("counts");
      el.scrollIntoView({ block: "start" });
      skills.querySelector<HTMLElement>(`[data-id="${id}"]`)?.focus({ preventScroll: true });
    },
    update(v: View, groups: Map<string, Play[]>) {
      view = v; counted = groups; countsIn = new Map();
      for (const [id, list] of groups) for (const p of list) countsIn.set(p, [...(countsIn.get(p) ?? []), id]);
      title.textContent = v.shared ? "Best plays" : "Plays";
      render();
    },
  };
}
function arrow() {
  const s = svg("svg", { viewBox: "0 0 12 12", class: "arrow", "aria-hidden": "true" });
  s.append(svg("path", { d: "M6 2v8M2.8 6.8 6 10l3.2-3.2" }));
  return s;
}
function lens() {
  const s = svg("svg", { viewBox: "0 0 16 16", class: "icon", "aria-hidden": "true" });
  s.append(svg("path", { d: "M11.5 7a4.5 4.5 0 1 1-9 0 4.5 4.5 0 0 1 9 0M10.3 10.3 14 14" }));
  return s;
}
function chevron() {
  const s = svg("svg", { viewBox: "0 0 12 12", class: "chevron", "aria-hidden": "true" });
  s.append(svg("path", { d: "M4.5 2.5 8 6l-3.5 3.5" }));
  return s;
}
