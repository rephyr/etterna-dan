import "./style.css";
import { explain, SKILL_NAMES, type Actions, type Mount, type State, type View } from "../../src/ui/contract.ts";
import { RICE, type Side } from "../../src/calc/labels.ts";
import type { Play, Status } from "../../src/calc/player.ts";
import { danText, dateText, hasLn, lanesOf, ordinal, pct, rateText, type Lane } from "./data.ts";
import { button, choice, dan, el } from "./dom.ts";
import { field, type Pick } from "./field.ts";
import { list } from "./list.ts";
import { daysChart } from "./days.ts";

const SHORT: [Status, string][] = [
  ["outside", "20 better plays exist"], ["repeat", "Better play on the chart"], ["unknown", "Chart not in the list"], ["low", "Accuracy too low"], ["failed", "Failed"],
  ["unfinished", "Not finished"], ["invalid", "Not valid"], ["vibro", "Can be vibrated"], ["rate", "Rate out of range"], ["unrated", "Chart has no dan"],
];

export const mount: Mount = (root, actions) => {
  let show: ((v: View) => void) | null = null;
  root.className = "app";

  // dropping works everywhere, in every state
  let over = 0;
  const files = (e: DragEvent) => !!e.dataTransfer?.types.includes("Files");
  const drag = (on: boolean) => { if (!on) over = 0; root.classList.toggle("dragging", on); };
  document.addEventListener("dragenter", (e) => { if (files(e)) { e.preventDefault(); over++; drag(true); } });
  document.addEventListener("dragover", (e) => { if (files(e)) { e.preventDefault(); e.dataTransfer!.dropEffect = "copy"; } });
  document.addEventListener("dragleave", (e) => { if (files(e) && (--over <= 0 || !e.relatedTarget)) drag(false); });
  document.addEventListener("drop", (e) => { if (files(e)) { e.preventDefault(); drag(false); actions.openDrop(e.dataTransfer!); } });

  return (state: State) => {
    if (state.kind === "result") {
      if (!show) {
        const page = resultPage(actions);
        root.replaceChildren(...page.nodes);
        scrollTo(0, 0);
        show = page.set;
      }
      show(state.view);
      return;
    }
    show = null;
    root.replaceChildren(...(state.kind === "start" ? startPage(actions, state.error) : readingPage()));
  };
};

const wordmark = () => el("p.mark", "Etterna Dan");
const dropNote = () => { const n = el("div.dropnote", el("p", "Drop to open")); n.setAttribute("aria-hidden", "true"); return n; };

function chevron(d: string) {
  const ns = "http://www.w3.org/2000/svg", svg = document.createElementNS(ns, "svg"), path = document.createElementNS(ns, "path");
  svg.setAttribute("viewBox", "0 0 18 18");
  svg.setAttribute("aria-hidden", "true");
  path.setAttribute("d", d);
  svg.append(path);
  return svg;
}

function how() {
  const link = el("a", "Mania Tracker");
  link.href = "https://mania-tracker.com";
  link.rel = "noreferrer";
  return el("section.how", el("h2", "How it works"),
    el("p", "Each chart is rated at the rate you played it, with ", link, "'s open source dan calculator."),
    el("p", "Your accuracy is converted to osu! at OD 8. 96% passes the chart and gives you its dan. More gives extra, a little less gives part of it."),
    el("p", "Each skill is the average of your 20 best charts in it. Your dan is the average of the skills."),
    el("p", "Etterna doesn't record when you release long notes, so LN dans are rougher."));
}

/** The empty playfield on the start and reading screens */
function emptyField(...inside: (Node | string)[]) {
  const axis = el("div.axis", ...[...RICE].reverse().map((n) => el("span", n)));
  axis.setAttribute("aria-hidden", "true");
  return el("div.blank", axis, ...["jack", "tech", "speed", "stamina"].map((s) => el("div.lane", el("b", SKILL_NAMES[s]))), ...inside);
}

function startPage(actions: Actions, error?: string): Node[] {
  const input = el("input");
  input.type = "file";
  input.accept = ".xml,text/xml";
  input.hidden = true;
  input.addEventListener("change", () => { if (input.files?.[0]) actions.openFile(input.files[0]); input.value = ""; });
  const wrong = error ? el("p.error", error) : null;
  wrong?.setAttribute("role", "alert");
  const path = el("p.path");
  for (const part of ["Etterna", "Save", "LocalProfiles", "00000000"]) path.append(el("span", `${part}/`), el("wbr"));
  path.append(el("b", "Etterna.xml"));
  const field = emptyField(el("p.target", "Drop Etterna.xml or your Etterna folder"));
  field.addEventListener("click", () => input.click());
  return [
    el("header.bar", wordmark()),
    el("main.start",
      el("div.ask",
        el("h1", "Your osu!mania dan from your Etterna scores"),
        wrong,
        el("div.buttons", button("Choose Etterna.xml", "main", () => input.click()), button("Choose Etterna folder", "", () => actions.openFolder()), input),
        el("p", "Or drop either one anywhere on this page. The file is inside your Etterna folder:"),
        path,
        el("p", "Nothing is uploaded. Your scores are read here in the browser.")),
      field,
      how()),
    dropNote(),
  ];
}

function readingPage(): Node[] {
  const falling = [0, 1, 2, 3].map((i) => { const n = el("i"); n.style.setProperty("--i", String(i)); return n; });
  const field = emptyField();
  field.querySelectorAll(".lane").forEach((lane, i) => lane.append(falling[i]));
  const text = el("h1", "Reading your scores");
  text.setAttribute("role", "status");
  return [el("header.bar", wordmark()), el("main.start.reading", el("div.ask", text), field)];
}

function resultPage(actions: Actions) {
  let view!: View, lanes: Lane[] = [], side: Side = "rc";
  let mode = "field", zoom = "near", skill = "", status = "", query = "", picked: Pick | null = null;

  const playfield = field((p) => { picked = p; plays.select(p.id); panel(); });
  const plays = list((id) => { pickId(id); playfield.select(picked); panel(); });
  const chart = daysChart();

  // top bar
  const profile = el("select");
  profile.addEventListener("change", () => actions.pickProfile(Number(profile.value)));
  const profileBox = el("label.profile", el("span", "Profile"), profile);
  const share = button("Copy link", "", async () => {
    try { await actions.share(); share.textContent = "Link copied"; } catch { share.textContent = "Couldn't copy"; }
    setTimeout(() => { share.textContent = "Copy link"; }, 2000);
  });
  share.setAttribute("aria-live", "polite");
  const again = button("Start over", "", () => actions.forget());
  const own = button("Check your own dan", "main", () => actions.forget());
  const bar = el("header.bar", wordmark(), el("div.controls", profileBox, share, again, own));

  // the dan
  const player = el("p.player"), big = el("h1.big"), about = el("p.about"), lnLine = el("p.about");
  const rating = el("p"), meter = el("progress"), ratingBox = el("div.notice", rating, meter);
  const songs = el("p"), songsBox = el("div.notice", songs, button("Choose Songs folder", "", () => actions.openFolder()));
  const hud = el("section.hud", player, big, about, lnLine, ratingBox, songsBox);
  meter.setAttribute("aria-label", "Charts rated");

  // tools
  const views = choice("View", [["field", "Playfield"], ["list", "List"]], (id) => {
    mode = id;
    // a play without a dan has no place in the lanes
    if (id === "field" && picked && !lanes[picked.lane]) picked = null;
    refresh();
  });
  const sides = choice("Ladder", [["rc", "Rice"], ["ln", "Long notes"]], (id) => { side = id as Side; skill = ""; picked = null; refresh(true); });
  const zooms = choice("Range", [["near", "Near your dan"], ["all", "Whole ladder"]], (id) => { zoom = id; refresh(); });
  const search = el("input");
  search.type = "search";
  search.placeholder = "Search songs";
  search.setAttribute("aria-label", "Search songs");
  search.addEventListener("input", () => { query = search.value.trim().toLowerCase(); refresh(true); });
  const statusPick = el("select");
  statusPick.setAttribute("aria-label", "Which plays");
  statusPick.addEventListener("change", () => { status = statusPick.value; refresh(true); });
  const skillPick = el("select");
  skillPick.setAttribute("aria-label", "Skill");
  skillPick.addEventListener("change", () => { skill = skillPick.value; refresh(true); });
  const tools = el("div.tools", views.node, sides.node, zooms.node, skillPick, statusPick, search);

  const heads = el("div.heads"), feet = el("div.feet");
  const key = el("p.key",
    el("span", "Each bar is a play. Higher is worth more."), el("span", el("i.k1"), "counts"), el("span", el("i.k2"), "doesn't count"), el("span", el("i.k3"), "the skill's dan"));
  const none = el("div.nomatch", el("p", "No bar here matches."), button("Look in the list", "", () => { mode = "list"; status = skill = ""; refresh(true); }));
  const columns = el("div.columns", ...["Worth", "Song", "Rate", "Etterna", "osu!", "Date"].map((t) => el("span", t)));
  columns.setAttribute("aria-hidden", "true");
  const board = el("section.board", tools, key, heads, el("div.lanes", playfield.el, none), feet, columns, plays.el);
  board.setAttribute("aria-label", "Plays");

  const step = (by: number) => { if (mode === "field") playfield.step(by); else plays.step(by); };
  const higher = button("", "step", () => step(-1)), lower = button("", "step", () => step(1));
  higher.append(chevron("M4 11l5-5 5 5"), el("span", "Previous"));
  lower.append(chevron("M4 7l5 5 5-5"), el("span", "Next"));
  const card = el("div.card");
  card.setAttribute("aria-live", "polite");
  const side_ = el("aside.panel", card, el("div.buttons", higher, lower));
  side_.setAttribute("aria-label", "Selected play");

  const daysBox = el("section.history", el("div.top", el("h2", "Your dan over time"), chart.read), chart.box,
    el("p.key", el("span", el("i.k3"), "your dan"), el("span", el("i.k4"), "the day's form, from its best three plays")));
  const stage = el("main.stage", hud, board, side_, daysBox, how());

  function pickId(id: string) {
    const lane = lanes.findIndex((l) => l.notes.some((n) => n.play.score.id === id));
    picked = { id, lane };
  }
  const found = (p: Play) => !query || p.score.song.toLowerCase().includes(query);
  const inLadder = (p: Play) => p.side == null || p.side === side || (side === "rc" && !hasLn(view.result));

  function options(select: HTMLSelectElement, items: [string, string][], value: string) {
    if (select.options.length !== items.length) select.replaceChildren(...items.map(([v]) => { const o = el("option"); o.value = v; return o; }));
    items.forEach(([, text], i) => { if (select.options[i].textContent !== text) select.options[i].textContent = text; });
    if (select.value !== value) select.value = value;
  }

  /** Redraws what the filters touch; top sends the list back to its first row */
  function refresh(top = false) {
    lanes = lanesOf(view.result, side);
    board.dataset.mode = mode;
    views.set(mode); sides.set(side); zooms.set(zoom);
    sides.node.hidden = !hasLn(view.result);
    zooms.node.hidden = mode !== "field" || !lanes.some((l) => l.notes.length > l.lit);
    statusPick.hidden = mode !== "list";

    const all = view.result.plays.filter(inLadder), count = new Map<string, number>();
    for (const p of all) count.set(p.status, (count.get(p.status) ?? 0) + 1);
    const good = count.get("counts") ?? 0;
    options(statusPick, [["", `All plays (${all.length})`], ["counts", `Counts (${good})`], ["not", `Doesn't count (${all.length - good})`],
      ...SHORT.map(([id, text]): [string, string] => [id, `${text} (${count.get(id) ?? 0})`])], status);
    options(skillPick, [["", "All skills"], ...lanes.map((l): [string, string] => [l.skill.id, SKILL_NAMES[l.skill.id]])], skill);

    const everything = lanes.flatMap((l, i) => (skill && l.skill.id !== skill ? [] : l.notes.filter((n) => found(n.play)).map((n) => ({ n, i })))).sort((a, b) => b.n.play.dan! - a.n.play.dan!);
    none.hidden = everything.length > 0;
    board.classList.toggle("few", lanes.reduce((a, l) => a + l.notes.length, 0) < 16);
    (key.children[2] as HTMLElement).hidden = !lanes.some((l) => l.notes.length > l.lit);
    (key.children[3] as HTMLElement).hidden = !lanes.some((l) => l.skill.dan != null);
    // a new search or skill moves the choice to its best play
    if (top && everything.length && !everything.some((e) => e.n.play.score.id === picked?.id)) picked = null;
    if (!picked || !view.result.plays.some((p) => p.score.id === picked!.id)) picked = everything[0] ? { id: everything[0].n.play.score.id, lane: everything[0].i } : null;
    else if (!lanes[picked.lane]?.notes.some((n) => n.play.score.id === picked!.id)) pickId(picked.id);

    drawHeads();
    playfield.set(lanes, side, zoom === "all", query || skill ? (n, i) => found(n.play) && (!skill || lanes[i].skill.id === skill) : null);
    playfield.select(picked);
    if (mode === "list") {
      if (top) plays.top();
      plays.select(picked?.id ?? null);
      plays.set(all.filter((p) => found(p) && (!skill || p.skills.includes(skill)) && (!status || (status === "not" ? p.status !== "counts" : p.status === status)))
        .sort((a, b) => (b.dan ?? -1) - (a.dan ?? -1) || (b.score.when < a.score.when ? -1 : 1)));
    }
    panel();
  }

  function drawHeads() {
    if (heads.children.length !== lanes.length) {
      heads.replaceChildren(...lanes.map((_, i) => button("", "", () => { const id = lanes[i].skill.id; skill = skill === id ? "" : id; refresh(true); })));
      feet.replaceChildren(...lanes.map(() => el("p")));
    }
    lanes.forEach((l, i) => {
      const b = heads.children[i] as HTMLElement, name = SKILL_NAMES[l.skill.id];
      b.setAttribute("aria-pressed", String(skill === l.skill.id));
      b.title = skill === l.skill.id ? "Show every skill" : `Show only ${name}`;
      b.replaceChildren(el("span.name", name), l.skill.dan == null ? el("span.dan.none", "No dan") : dan(l.skill.dan, side), el("span.have", `${l.have} of 20 plays`));
      const floor = l.skill.floor;
      feet.children[i].textContent = view.shared ? "" : l.skill.dan == null ? `Needs ${Math.max(1, 4 - l.have)} more for a dan` : floor != null ? `Over ${floor.toFixed(2)} raises ${SKILL_NAMES[l.skill.id]}` : l.have < 20 ? `${20 - l.have} of 20 places free` : "";
    });
  }

  let drawn: string | null = null;
  function panel() {
    const p = picked && view.result.plays.find((x) => x.score.id === picked!.id);
    side_.classList.toggle("blank", !p);
    const now = p ? JSON.stringify([p.score.id, p.status, p.dan, p.chartDan, p.osu, view.shared, lanes.map((l) => [l.lit, l.notes.find((n) => n.play === p)?.rank])]) : "";
    if (now === drawn) return; // keep a text selection and don't read it out again
    drawn = now;
    if (!p) { card.replaceChildren(el("p", "Pick a play to see it here.")); return; }
    const s = p.score, of = p.side ?? "rc";
    const places = p.status === "counts" ? lanes.flatMap((l) => { const n = l.notes.find((x) => x.play === p); return n?.lit ? [`${ordinal(n.rank)} of ${Math.max(l.lit, l.have)} in ${SKILL_NAMES[l.skill.id]}`] : []; }) : [];
    const verdict = view.shared ? (places.length ? `Counts: ${places.join(", ")}.` : "") : p.status === "counts" && places.length ? `Counts toward your dan: ${places.join(", ")}.` : explain(p);
    const rows: [string, Node | string][] = [["Rate", rateText(s.rate)], ["Etterna", pct(s.wife)],
      [p.bar == null ? "osu!" : `osu! (${Math.round(p.bar * 100)}% passes)`, pct(p.osu)]];
    if (p.chartDan != null) rows.push(["Chart", el("span", dan(p.chartDan, of), el("small", ` ${p.chartDan.toFixed(2)}`))]);
    if (p.chartDan != null && p.dan != null) {
      const add = Math.round((p.dan - p.chartDan) * 100) / 100;
      rows.push(["From accuracy", add > 0 ? `+${add.toFixed(2)}` : add < 0 ? `\u2212${(-add).toFixed(2)}` : "0.00"]);
      rows.push(["Worth", el("span", dan(p.dan, of), el("small", ` ${p.dan.toFixed(2)}`))]);
    }
    const table = el("dl", ...rows.map(([k, v]) => { const d = el("div", el("dt", k), el("dd", v)); if (k === "Worth") d.className = "worth"; return d; }));
    const song = el("h2", s.song || "Unknown song");
    song.title = s.song;
    card.replaceChildren(song, el("p.from", [s.pack, s.steps, dateText(s.when)].filter(Boolean).join(", ")), el("p.verdict", verdict), table);
    card.classList.toggle("counts", p.status === "counts");
  }

  /** Sizes the dan to the width it really has: the letters differ a lot */
  const ruler = document.createElement("canvas").getContext("2d")!;
  function fit() {
    const text = big.textContent ?? "";
    ruler.font = '100px "Jersey 10"';
    big.style.setProperty("--wide", String(Math.max(2.4, ruler.measureText(text).width / 100 + text.length * 0.012 + (/[-+]$/.test(text) ? 0.2 : 0))));
  }
  document.fonts.load('100px "Jersey 10"').then(fit, fit);

  function drawHud() {
    const r = view.result, whose = view.shared ? "their" : "your";
    player.textContent = view.name;
    const d = r.rice.dan;
    big.replaceChildren(d == null ? el("span.dan", "No dan yet") : dan(d, "rc"));
    fit();
    const rated = r.rice.skills.filter((s) => s.dan != null).length, got = r.plays.filter((p) => p.side === "rc" && p.dan != null && p.status !== "repeat").length;
    about.textContent = d == null
      ? `A dan needs 4 charts passed. ${view.shared ? "They have" : "You have"} ${got} so far.`
      : `osu!mania dan ${d.toFixed(2)}, the average of ${rated >= 2 ? `${whose} ${rated === 4 ? "four" : rated} skills` : `${whose} best plays`}.${view.shared && got ? ` Only ${got === 1 ? "the best play is" : `the best ${got} plays are`} in this link.` : ""}`;
    lnLine.hidden = !hasLn(r);
    lnLine.replaceChildren(...(r.ln.dan == null ? ["No long note dan yet."] : [dan(r.ln.dan, "ln"), ` ${r.ln.dan.toFixed(2)} on long notes`]));

    ratingBox.hidden = !view.progress;
    if (view.progress) {
      rating.textContent = `Rating charts, ${view.progress.done} of ${view.progress.total}. Your dan can still change.`;
      meter.max = view.progress.total; meter.value = view.progress.done;
    }
    songsBox.hidden = !view.needsSongs;
    songs.textContent = `${r.unknown.length} plays are on charts this site doesn't know. Choose your Songs folder and they get rated here.`;
  }

  return {
    nodes: [bar, stage, dropNote()],
    set(next: View) {
      view = next;
      profileBox.hidden = view.shared || view.profiles.length < 2;
      if (profile.options.length !== view.profiles.length || view.profiles.some((n, i) => profile.options[i].textContent !== n))
        profile.replaceChildren(...view.profiles.map((n, i) => { const o = el("option", n); o.value = String(i); return o; }));
      profile.value = String(view.profile);
      share.hidden = again.hidden = view.shared;
      own.hidden = !view.shared;
      if (side === "ln" && !hasLn(view.result)) side = "rc";
      drawHud();
      refresh();
      daysBox.hidden = view.days.length < 2;
      if (!daysBox.hidden) chart.set(view.days);
    },
  };
}
