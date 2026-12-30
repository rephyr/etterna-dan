import type { OwnPlay } from "../../osu/scores.ts";
import "@fontsource/coiny";
import "@fontsource-variable/maple-mono";
import "./style.css";
import { playsOver, type Result, type Skill } from "../../calc/player.ts";
import { GAMES, SKILL_NAMES, type Game, type Mount, type Names, type Shown, type State, type View } from "../contract.ts";
import { accuracyDoc } from "./accuracy.ts";
import { createBoard } from "./board.ts";
import { createDays } from "./days.ts";
import { count, day, h, plays, setText } from "./dom.ts";
import { createLadder } from "./ladder.ts";
import { countryName } from "./country.ts";
import { avatar, colour, flag } from "./person.ts";
import { createList } from "./list.ts";
import { fullName } from "./scale.ts";

export const mount: Mount = (root, actions) => {
  let kind: State["kind"] | "" = "", view: View | null = null, skill = "";
  const choose = (id: string) => { skill = skill === id ? "" : id; if (view) show(view, false); };

  // three pages: the dan, the leaderboard and how it works. The page is in ?page=, because # holds a shared result.
  type Page = "dan" | "leaderboard" | "how";
  const PAGES: [Page, string][] = [["dan", "Dan"], ["leaderboard", "Leaderboard"], ["how", "How it works"]];
  let page: Page = "dan";
  const named = (): Page => { const p = new URLSearchParams(location.search).get("page"); return p === "how" || (p === "leaderboard" && actions.board) ? p : "dan"; };
  const addressOf = (p: Page) => (p === "dan" ? location.pathname : `?page=${p}`);
  function go(to: Page) {
    if (to === page) return;
    history.pushState(null, "", addressOf(to) + location.hash);
    turn(true);
  }
  const link = (p: Page, text: string, cls = "") => h("a", { class: cls, href: addressOf(p), onclick: (ev: Event) => {
    const e = ev as MouseEvent;
    if (e.ctrlKey || e.metaKey || e.shiftKey || e.altKey) return;
    e.preventDefault();
    go(p);
  } }, text);
  addEventListener("popstate", () => turn(false));

  // start
  const file = h("input", { type: "file", accept: ".xml,text/xml", hidden: true });
  file.addEventListener("change", () => { const f = file.files?.[0]; file.value = ""; if (f) actions.openFile(f); });
  const error = h("p", { class: "error", role: "alert" });
  const startTitle = h("h1", { tabindex: -1 }, "Your dan from ", h("span", { class: "whole" }, "osu!mania"), actions.games.includes("quaver") ? ", Quaver and Etterna" : " and Etterna");
  const inputs = actions.games.map((g) => {
    const label = `${g === "etterna" ? "EtternaOnline" : GAMES[g]} name`;
    return { g, el: h("input", { type: "text", name: `${g}-name`, maxlength: 80, placeholder: label, "aria-label": label, autocapitalize: "off", spellcheck: "false" }) };
  });
  const byName = h("form", { class: "by-name" }, ...inputs.map((i) => i.el), h("button", { class: "btn main" }, "Get my dan"));
  byName.addEventListener("submit", (e) => {
    e.preventDefault();
    const names: Names = Object.fromEntries(inputs.map((i) => [i.g, i.el.value.trim()]).filter(([, n]) => n));
    if (Object.keys(names).length) actions.openNames(names); else inputs[0].el.focus();
  });
  const note = h("p", { hidden: actions.games.length < 2 }, "One name is enough. With more, your plays from all of them make one dan.");
  const dbs = h("input", { type: "file", accept: ".db", multiple: true, hidden: true });
  dbs.addEventListener("change", () => { const f = [...(dbs.files ?? [])]; dbs.value = ""; if (f.length) actions.openOsuFiles?.(f); });
  const osuFiles = !!actions.openOsuFiles;
  const fromFiles = h("div", { class: "from-files", hidden: !actions.files },
    h("p", {}, `Or use the scores on your computer. Choose the files or drop your Etterna${osuFiles ? " or osu!" : ""} folder here. They are read in this browser, not uploaded.`),
    h("div", { class: "buttons" },
      h("button", { type: "button", class: "btn", onclick: () => actions.openFolder() }, "Etterna folder"),
      h("button", { type: "button", class: "btn", onclick: () => file.click() }, "Etterna.xml"), file,
      h("button", { type: "button", class: "btn", hidden: !osuFiles, onclick: () => actions.openFolder(true) }, "osu! folder"),
      h("button", { type: "button", class: "btn", hidden: !osuFiles, onclick: () => dbs.click() }, "scores.db and osu!.db"), dbs),
    h("p", { hidden: !osuFiles }, "osu! files work from osu!stable, not lazer. Unranked charts count too, and the osu! folder rates all of them."));
  const start = h("div", { class: "copy" },
    startTitle, error,
    byName, note, fromFiles);
  const readingTitle = h("h1", { tabindex: -1 });
  const reading = h("div", { class: "copy", role: "status" }, readingTitle);

  const people = h("ul", { class: "people" });
  const chooseTitle = h("h1", { tabindex: -1 }, "Choose your profile");
  const chooser = h("div", { class: "copy" }, chooseTitle, people, h("button", { type: "button", class: "btn", onclick: () => actions.forget() }, "Back"));

  // result
  const site = link("dan", "Etterna Dan", "site");
  const links = PAGES.filter(([p]) => p !== "leaderboard" || actions.board).map(([p, text]) => ({ p, el: link(p, text) }));
  const nav = h("nav", { "aria-label": "Pages" }, ...links.map((l) => l.el));
  const who = h("p", { class: "player" });
  const profile = h("select", { "aria-label": "Profile" });
  profile.addEventListener("change", () => actions.pickProfile(Number(profile.value)));
  const copied = h("span", { class: "said", "aria-live": "polite" }, "Copy link");
  let timer = 0;
  const share = h("button", { type: "button", class: "btn", onclick: async () => {
    let said = "Link copied";
    try { await actions.share(); } catch { said = "Couldn't copy, try again"; }
    setText(copied, said);
    clearTimeout(timer);
    timer = window.setTimeout(() => setText(copied, "Copy link"), 2500);
  } }, copied);
  const over = h("button", { type: "button", class: "btn", onclick: () => actions.forget() });
  // Etterna.xml, or scores.db with osu!.db, from a result
  const anyFile = h("input", { type: "file", accept: actions.openOsuFiles ? ".xml,.db" : ".xml", multiple: !!actions.openOsuFiles, hidden: true });
  anyFile.addEventListener("change", () => { const f = [...(anyFile.files ?? [])]; anyFile.value = ""; if (f.length) (actions.openOsuFiles ?? ((l: File[]) => actions.openFile(l[0])))(f); });
  const upload = h("button", { type: "button", class: "btn", hidden: true, onclick: () => anyFile.click() }, "Upload scores");
  const drops = actions.games.slice(1).map((g) => ({ g, el: h("button", { type: "button", class: "btn", hidden: true, onclick: () => actions.remove(g) }, `Remove ${GAMES[g]}`) }));
  const board = actions.board && createBoard(actions.board, (p, accuracy) => { acc = accuracy; go("dan"); actions.openNames(p.only ? { osu: p.name } : { etterna: p.name, osu: p.osu?.name }); });
  const top = h("header", { class: "top" }, site, nav, h("div", { class: "acts" }, who, profile, upload, anyFile, share, ...drops.map((d) => d.el), over));

  const danTitle = h("h1", { class: "unseen", tabindex: -1 });
  const noDan = h("div", { class: "copy no-dan" }, h("p", { class: "big" }, "No dan yet"), h("p", {}));

  const bar = h("div", { class: "bar", role: "progressbar", "aria-label": "Charts rated" }, h("i"));
  const rated = h("p", {});
  const progress = h("div", { class: "progress" }, rated, bar);
  const askText = h("p", {});
  const ask = h("div", { class: "ask" }, askText, h("button", { type: "button", class: "btn main", onclick: () => actions.openFolder() }, "Choose the Songs folder"));
  const osuText = h("p", {});
  const osuFolder = h("button", { type: "button", class: "btn main", onclick: () => actions.openFolder(true) }, "Choose the osu! folder");
  // plays from scores.db go on the leaderboard once osu! has confirmed them
  let maps: number[] = [], own: OwnPlay[] = [];
  const connect = actions.board?.connect;
  const osuBoard = h("button", { type: "button", class: "btn" });
  const osuSaid = h("p", { role: "status" });
  osuBoard.addEventListener("click", async () => {
    if (!connect || osuBoard.disabled) return;
    if (!connect.account().osu) return connect.login();
    osuBoard.disabled = true;
    osuSaid.classList.remove("bad");
    setText(osuSaid, "Sending the list of charts");
    try {
      const got = await connect.plays(maps, own);
      setText(osuSaid, `${got.maps ? `osu! is being asked about your scores on ${count(got.maps)} ranked and loved charts. ` : ""}${got.own ? `${plays(got.own)} on unranked charts ${got.own === 1 ? "is" : "are"} added too. ` : ""}Your row updates by itself in about ${got.minutes} ${got.minutes === 1 ? "minute" : "minutes"}, a bit later if some charts still have to be rated.`);
    } catch (e) { osuSaid.classList.add("bad"); setText(osuSaid, (e as Error).message); }
    osuBoard.disabled = false;
  });
  const osuAsk = h("div", { class: "ask", hidden: true }, osuText, osuFolder, osuBoard, osuSaid);
  const wrong = h("p", { class: "error", role: "alert" });
  const strip = h("div", { class: "strip" }, wrong, progress, ask, osuAsk);
  const hint = h("p", { class: "hint" });

  // a player's other games: added by name, then all or one of them can be looked at
  const which = h("select", { "aria-label": "Game to add" });
  which.addEventListener("change", () => nameFor());
  const otherName = h("input", { type: "text", required: true, maxlength: 80, autocapitalize: "off", spellcheck: "false" });
  const addOther = h("button", { class: "btn" }, "Add");
  const otherForm = h("form", {}, which, otherName, addOther);
  const nameFor = () => { otherName.placeholder = `${which.value === "etterna" ? "EtternaOnline" : GAMES[which.value as Game]} name`; otherName.setAttribute("aria-label", `${otherName.placeholder} to add`); };
  otherForm.addEventListener("submit", async (e) => {
    e.preventDefault();
    if (addOther.disabled || !otherName.value.trim()) return;
    addOther.disabled = true;
    const game = which.value as Game;
    setText(otherSaid, `Getting the scores from ${game === "etterna" ? "EtternaOnline" : GAMES[game]}`);
    try { await actions.add(game, otherName.value); setText(otherSaid, ""); otherName.value = ""; } catch (error) { setText(otherSaid, (error as Error).message); }
    addOther.disabled = false;
  });
  const otherSaid = h("p", { role: "status" });
  const games = h("div", { class: "games", hidden: true }, otherForm, otherSaid);
  const showOf: Shown[] = ["both", ...actions.games];
  const showing = showOf.map((g) => h("button", { type: "button", onclick: () => actions.showGame?.(g) }, h("span", {}, g === "both" ? "Both" : GAMES[g]), h("span", { class: "worth-of" })));
  const filter = h("div", { class: "filter", hidden: true }, h("div", { class: "views", role: "group", "aria-label": "Which game" }, ...showing));
  // dan or accuracy; the accuracy runs are fetched when they are first looked at
  let acc = false, accuracy: { of: string; result: Result } | null = null, getting = "";
  const kinds = ["Dan", "Accuracy"].map((text, i) => h("button", { type: "button", onclick: () => { acc = !!i; if (view) show(view, false); } }, text));
  const accSaid = h("p", { role: "status", hidden: true });
  const kindBox = h("div", { class: "measure", hidden: true }, h("div", { class: "views", role: "group", "aria-label": "Dan or accuracy" }, ...kinds), accSaid);
  /** The accuracy result of the player on the page, or null while it's on its way */
  function accuracyOf(name: string): Result | null {
    if (accuracy?.of === name) return accuracy.result;
    if (getting !== name) {
      getting = name;
      accSaid.classList.remove("bad");
      setText(accSaid, "Getting the most accurate runs from EtternaOnline");
      actions.accuracy().then((result) => { if (getting !== name) return; accuracy = { of: name, result }; setText(accSaid, ""); },
        (e) => { if (getting !== name) return; acc = false; accSaid.classList.add("bad"); setText(accSaid, (e as Error).message); })
        .finally(() => { if (getting !== name) return; getting = ""; if (view) show(view, false); });
    }
    return null;
  }
  const person = h("div", { class: "person", hidden: true });
  const choices = h("div", { class: "choices" }, kindBox, filter);
  const rice = createLadder("rc", choose, [choices], [noDan, hint, games]);
  const hero = h("div", { class: "hero" }, danTitle, start, reading, chooser, person, rice.el);
  /** Picture, name in the player's colour, and flag; drawn again only when one of them changes */
  function introduce(v: View, r: Result) {
    const others = GAMES_OF.flatMap((g) => (v.names?.[g] && v.names[g] !== v.name ? [`${v.names[g]} on ${g === "etterna" ? "EtternaOnline" : GAMES[g]}`] : []));
    const key = JSON.stringify([v.name, v.avatar, v.country, others]);
    if (person.dataset.key !== key) {
      person.dataset.key = key;
      person.replaceChildren(avatar(v.name, v.avatar), h("div", {}, h("p", { class: "called" }, v.name),
        h("p", { class: "from" }, flag(v.country), v.country ? h("span", {}, countryName(v.country)) : null, ...others.map((o) => h("span", {}, o)))));
    }
    colour(person, r.rice.dan, playsOver(r));
    person.hidden = false;
  }

  const lnNote = h("p", { class: "note" });
  const ln = createLadder("ln", choose, [h("h2", { id: "ln-h" }, "Long notes")], [lnNote]);
  const lnSection = h("section", { class: "long", "aria-labelledby": "ln-h" }, ln.el);
  const list = createList((id) => { skill = id; if (view) show(view, false); }, actions.spread);
  const days = createDays();
  const GAMES_OF = Object.keys(GAMES) as Game[];
  const point = (name: string, text: string) => h("div", {}, h("dt", {}, name), h("dd", {}, text));
  const howSection = h("section", { class: "how", id: "how", "aria-labelledby": "how-h" }, h("h1", { id: "how-h", tabindex: -1 }, "How it works"),
    h("dl", {},
      point("Charts", "Every chart is rated at the rate you played, with Mania Tracker's open source dan calculator."),
      point("Accuracy", "Your judgements are converted to osu! accuracy at OD 8. 96% passes and is worth the chart's dan. Higher is worth more. Down to 91% is worth a little less. A ~ means it is an estimate, because the replay isn't there to measure it from."),
      point("EtternaOnline", "Your name there gets your best 1,000 or so ranked scores." + (actions.files ? " With Etterna.xml (in Save/LocalProfiles/00000000), every score is used, and the ReplaysV2 folder makes osu! accuracy exact." : "")),
      point("Skills", "Each skill is the average of your 20 best charts in it, and needs 4 to have a dan. Your dan is the average of your skills. A chart counts once, however often it was uploaded and at whatever rate. A chart that is half rice and half long notes can count for both."),
      ...(actions.games.includes("osu") ? [point("Dan courses", "Passing a REFORM or 4K LN dan course in osu! gives you at least that dan, from 94% on REFORM and 97% on LN. Not with NF or slowed down.")] : []),
      ...(actions.games.includes("osu") ? [point("osu!", "Your osu! name gets the 4K plays in your osu!mania top 200, with their real accuracy. HR plays are rated with HR's tighter timing. The charts are downloaded from osu! and osu.direct and rated in this browser, which takes about a minute the first time." + (actions.files ? " With scores.db and osu!.db, every 4K play on that computer is used, unranked charts too. Without the osu! folder, only the 400 hardest charts are downloaded and rated." : "")),
        ...(actions.games.includes("quaver") ? [point("Quaver", "Your Quaver name gets the 4K plays in your best 200. Quaver's timing windows are osu!'s at OD 7, so its charts are rated at OD 7 and the accuracy is exact. Long note releases are easier in Quaver, so LN dans are rougher. The charts are rated on this site's server, once for everyone, which can take a few minutes for charts nobody had before.")] : []),
        point("Several games", "Each skill takes your 20 best charts from any of your games. The same chart played in two games counts once. The games share no chart ids, so it is matched by song name, note count and dan, and a few can slip through. You can look at the games together or one at a time.")] : []),
      ...(board ? [point("Leaderboard", "Players add themselves by logging in with osu!, or with a code in their EtternaOnline bio, and each has one row. Finland's 100 highest rated players on EtternaOnline were added on 30 December 2026. To get off the list, log in and choose Take me off. The scores and country come from there. For osu! that is the top 200 and every new play on ranked and loved charts from the day you join, which the server looks for every few hours. With scores.db you can add your older plays. Taking yourself off deletes the saved plays. osu! confirms the ones on ranked and loved charts one by one. It keeps no scores for unranked charts, so those come from the player's own file, and the row says how many of them count as unconfirmed. A row updates when its player's dan is looked up, at most once an hour. Players who connected both games are ranked by both together. Rough means more than a fifth of the scores are on charts this site doesn't know.")] : []),
      point("Colours", "A name has the colour of its dan. With plays worth the next dan or higher, the end of the name turns to the next colour, further the more of them there are."),
      point("Names", "The ladder goes 1 to 10, then Alpha (11) to Kappa (20). Inside each dan, -- is the low end and ++ the high end."),
      point("Long notes", "They have their own ladder, LN 1 to 17. Etterna doesn't record when you release a long note, so LN dans are rougher.")), board && accuracyDoc());
  const lower = h("div", { class: "lower" }, list.el, days.el);
  const danPage = h("div", {}, hero, strip, lnSection, lower);
  const drop = h("div", { class: "drop", "aria-hidden": "true" }, h("p", {}));
  root.replaceChildren(h("div", { class: "ladder-ui" }, top, h("main", {}, danPage, board?.el, howSection), drop));
  const ui = root.firstElementChild as HTMLElement;

  // dropping works anywhere, in every state
  let depth = 0;
  const files = (e: DragEvent) => !!e.dataTransfer?.types.includes("Files");
  const hovering = (on: boolean) => {
    if (!on) depth = 0;
    ui.classList.toggle("dragging", on);
    setText(drop.firstElementChild!, view && !view.shared ? "Drop your Songs folder, a new Etterna.xml or your osu! folder" : "Drop your Etterna folder, Etterna.xml or osu! folder");
  };
  if (actions.files) {
  window.addEventListener("dragenter", (e) => { if (files(e)) { e.preventDefault(); depth++; hovering(true); } });
  window.addEventListener("dragover", (e) => { if (files(e)) e.preventDefault(); });
  window.addEventListener("dragleave", (e) => { if (files(e) && --depth <= 0) hovering(false); });
  window.addEventListener("drop", (e) => { if (!files(e)) return; e.preventDefault(); hovering(false); actions.openDrop(e.dataTransfer!); });
  }

  /** On the start page the text stands over the low steps; keep it clear of the ladder under it */
  function seat() {
    hero.style.minHeight = "";
    const copy = kind === "start" ? start : kind === "reading" ? reading : kind === "choose" ? chooser : null;
    if (!copy || hero.clientWidth < 900) return;
    const need = copy.offsetHeight + rice.heightAt(copy.offsetLeft + copy.offsetWidth) + 56;
    hero.style.minHeight = `max(${need}px, calc(100svh - ${top.offsetHeight}px))`;
  }
  /** Shows the page the address names */
  function turn(moved: boolean) {
    page = named();
    ui.dataset.page = page;
    danPage.hidden = page !== "dan"; howSection.hidden = page !== "how";
    if (board) { board.el.hidden = page !== "leaderboard"; void board.refresh(); }
    for (const l of links) if (l.p === page) l.el.setAttribute("aria-current", "page"); else l.el.removeAttribute("aria-current");
    document.title = page === "dan" ? "Etterna Dan" : `${PAGES.find(([p]) => p === page)![1]} - Etterna Dan`;
    if (page === "dan") layout(); // nothing can be measured while it is hidden
    if (!moved) return;
    scrollTo(0, 0);
    if (page !== "dan") (page === "how" ? howSection : board!.el).querySelector("h1")!.focus({ preventScroll: true });
  }
  function layout() { rice.layout(); if (!lnSection.hidden) ln.layout(); days.layout(); seat(); }
  turn(false);
  let seen = 0;
  new ResizeObserver(() => { if (ui.clientWidth !== seen) { seen = ui.clientWidth; layout(); } }).observe(ui);
  document.fonts.ready.then(layout);

  function show(v: View, arrive: boolean) {
    view = v;
    const etterna = v.shared ? undefined : v.names?.etterna;
    const cleaned = acc && etterna ? accuracyOf(etterna) : null;
    if (skill && ![...(cleaned ?? v.result).rice.skills, ...v.result.ln.skills].some((k) => k.id === skill)) skill = "";
    const { rice: r, ln: l, plays: all, unknown } = cleaned ?? v.result;
    kindBox.hidden = !etterna;
    kinds.forEach((b, i) => b.setAttribute("aria-pressed", String(!!i === acc)));
    accSaid.hidden = !accSaid.textContent;
    /** plays filed under a skill, for results whose skills say less than their plays */
    const filled = (k: Skill): Skill => ({ ...k, have: Math.min(k.need, Math.max(k.have, all.filter((p) => p.skills[0] === k.id && (p.status === "counts" || p.status === "outside")).length)) });
    const several = v.profiles.length > 1 && !v.shared;
    setText(who, v.shared ? `${v.name}'s result` : [...new Set([v.name, ...Object.values(v.names ?? {})])].join(", "));
    who.hidden = true; profile.hidden = !several;
    introduce(v, cleaned ?? v.result);
    const names = v.profiles.join("\n");
    if (several && profile.dataset.key !== names) {
      profile.dataset.key = names;
      profile.replaceChildren(...v.profiles.map((n, i) => h("option", { value: i }, n)));
    }
    if (several) profile.value = String(v.profile);
    share.hidden = v.shared || r.dan == null || !!cleaned;
    upload.hidden = !actions.files || v.shared;
    setText(over, v.shared ? "Check your own dan" : "Start over");
    over.classList.toggle("main", v.shared);

    setText(danTitle, r.dan == null ? "No dan yet" : `${v.shared ? `${v.name}'s` : "Your"} ${cleaned ? "accuracy dan" : "dan"} is ${fullName(r.dan, "rc")}, ${r.dan.toFixed(2)}`);
    noDan.hidden = r.dan != null;
    const n = all.filter((p) => p.status === "counts" && p.side === "rc").length;
    setText(noDan.lastElementChild!, `${n === 1 ? "1 play counts" : `${n} plays count`} so far. You get a dan at 4, each on a different chart.`);
    rice.set({ dan: r.dan, skills: cleaned ? r.skills : r.skills.map(filled), selected: skill, word: cleaned ? "Accuracy dan" : undefined }, arrive);

    // what holds the dan down: a full skill needs a play over its lowest one, any other a play over its average
    const open = r.skills.filter((k) => k.dan != null).sort((a, b) => a.dan! - b.dan!);
    const low = v.shared || r.dan == null || open.length < 2 ? undefined : open[0];
    const course = v.shared ? undefined : r.course;
    hint.hidden = !low && !course;
    if (course) {
      const skillsAlone = open.length < 2 ? null : open.reduce((n, k) => n + k.dan!, 0) / open.length;
      setText(hint, `From passing ${course.name}.${skillsAlone == null ? "" : ` The average of your skills is ${skillsAlone.toFixed(2)}.`}`);
    } else if (low) {
      const name = SKILL_NAMES[low.id], over = low.floor ?? low.dan!;
      setText(hint, `${name} holds it down. A ${cleaned ? "run" : "play"} worth over ${over.toFixed(2)} (${fullName(over, "rc")}) on a new ${cleaned ? "chart" : `${name.toLowerCase()} chart`} raises it.`);
    }

    lnSection.hidden = l.dan == null;
    if (!lnSection.hidden) {
      setText(lnNote, all.every((p) => p.score.osu) ? "Its own ladder, LN 1 to 17." : "Rougher than your dan, because Etterna doesn't record releases.");
      ln.set({ dan: l.dan, skills: l.skills.map(filled), selected: skill }, false);
    }

    progress.hidden = !v.progress;
    if (v.progress) {
      const { done, total } = v.progress;
      setText(rated, `Rating your charts: ${count(done)} of ${count(total)}`);
      bar.setAttribute("aria-valuenow", String(done)); bar.setAttribute("aria-valuemax", String(total));
      (bar.firstElementChild as HTMLElement).style.transform = `scaleX(${total ? done / total : 0})`;
    }
    filter.hidden = !v.games || !!cleaned;
    const here = actions.games.filter((g) => (v.games ? g in v.games.dans : v.names && g in v.names));
    for (const d of drops) d.el.hidden = !v.games || here[0] === d.g || !here.includes(d.g);
    const toAdd = here.length ? actions.games.filter((g) => !here.includes(g)) : actions.games.slice(1);
    games.hidden = v.shared || !toAdd.length || !!cleaned;
    if (which.dataset.key !== toAdd.join()) {
      which.dataset.key = toAdd.join();
      which.replaceChildren(...toAdd.map((g) => h("option", { value: g }, GAMES[g])));
      if (toAdd.length) nameFor();
    }
    filter.classList.toggle("four", here.length > 2);
    if (v.games) showing.forEach((b, i) => {
      const dan = v.games!.dans[showOf[i]];
      b.hidden = !(showOf[i] in v.games!.dans);
      if (!i) setText(b.firstElementChild!, here.length > 2 ? "All" : "Both");
      b.setAttribute("aria-pressed", String(v.games!.show === showOf[i]));
      setText(b.lastElementChild!, dan == null ? "no dan" : `${fullName(dan, "rc")} ${dan.toFixed(2)}`);
    });

    const missing = unknown.filter((s) => !s.osu).length;
    ask.hidden = !v.needsSongs || !missing || v.shared;
    setText(askText, `${plays(missing)} ${missing === 1 ? "is on a chart" : "are on charts"} this site doesn't know yet. Your Songs folder lets it rate them.`);
    setText(wrong, v.error ?? "");
    wrong.hidden = !v.error;
    const o = v.osuFiles;
    maps = o?.maps ?? [];
    own = o?.own ?? [];
    osuBoard.hidden = !connect || !(maps.length || own.length);
    const me = connect?.account().osu;
    setText(osuBoard, me ? `Add to the leaderboard as ${me}` : "Log in with osu! to add these to the leaderboard");
    const again = !!connect && !!o?.old;
    osuAsk.hidden = !o || !(o.keys || o.gone || o.unrated || again || !osuBoard.hidden);
    if (o) {
      const out = [o.keys && `${count(o.keys)} not on 4K charts`, o.gone && `${count(o.gone)} on charts that are no longer in osu!`].filter(Boolean).join(" and ");
      setText(osuText, `${plays(o.used)} from scores.db.${out ? ` Left out: ${out}.` : ""}${o.unrated ? ` ${plays(o.unrated)} ${o.unrated === 1 ? "isn't" : "aren't"} rated yet. Your osu! folder lets this site rate them all.` : ""}`);
      osuFolder.hidden = !o.unrated;
      if (!osuBoard.hidden) osuText.append(" The best ones can go on the leaderboard. osu! confirms the ones on ranked and loved charts. It keeps no scores for unranked ones, so those are sent from your file and your row says how many of them count.");
      else if (again) osuText.append(" To add them to the leaderboard, press Upload scores and choose scores.db and osu!.db again.");
    }
    strip.hidden = progress.hidden && ask.hidden && wrong.hidden && osuAsk.hidden;

    board?.me(v.shared ? undefined : v.names?.etterna ?? v.names?.osu, v.names?.etterna ? "etterna" : "osu");
    list.set(cleaned ?? v.result, v.shared, skill);
    days.set(cleaned ? [] : v.days);
  }

  return (state) => {
    const was = kind;
    kind = state.kind;
    const result = kind === "result";
    ui.dataset.state = kind;
    start.hidden = kind !== "start"; reading.hidden = kind !== "reading"; chooser.hidden = kind !== "choose";
    who.hidden = true;
    danTitle.hidden = share.hidden = upload.hidden = over.hidden = lower.hidden = !result;
    if (state.kind === "result") {
      if (was !== "result") { skill = ""; list.reset(); }
      show(state.view, was !== "result");
    } else {
      view = null;
      board?.me(undefined);
      person.hidden = noDan.hidden = hint.hidden = kindBox.hidden = filter.hidden = games.hidden = strip.hidden = lnSection.hidden = profile.hidden = days.el.hidden = true;
      if (state.kind === "choose") people.replaceChildren(...state.profiles.map((p, i) => h("li", {}, h("button", { type: "button", onclick: () => actions.pickProfile(i) },
        h("strong", {}, p.name), h("span", {}, `${count(p.scores)} ${p.scores === 1 ? "score" : "scores"}${day(p.last) ? `, last played ${day(p.last)}` : ""}`)))));
      if (state.kind === "reading") setText(readingTitle, state.online ? `Getting ${state.online}'s scores from ${state.from}` : "Reading your scores");
      setText(error, state.kind === "start" ? state.error ?? "" : "");
      error.hidden = !error.textContent;
      rice.empty();
      seat();
    }
    if (result && was !== "result") hero.style.minHeight = "";
    if (was && was !== kind && page === "dan") {
      scrollTo(0, 0);
      (result ? danTitle : kind === "start" ? startTitle : kind === "choose" ? chooseTitle : reading.querySelector("h1")!).focus({ preventScroll: true });
    }
  };
};
