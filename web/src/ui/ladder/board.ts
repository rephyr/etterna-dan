// The leaderboard: everyone who added themselves, all together or one country at a time.
import type { Actions, Entry, Shown } from "../contract.ts";
import { count, h, setText } from "./dom.ts";
import { fullName, tint } from "./scale.ts";

type Game = "etterna" | "osu";
/** A player's dan and skills, from both games together or from one; null when they aren't in that list */
function standing(p: Entry, show: Shown): { dan: number | null; skills: (number | null)[] } | null {
  if (show === "both") return p.both ?? p;
  if (show === "etterna") return p.only ? null : p;
  return p.osu ? { dan: p.osu.dan, skills: p.osu.skills ?? [null, null, null, null] } : null;
}
/** The same name can be someone else in the other game */
const keyOf = (p: Entry) => (p.only ? `osu:${p.name}` : p.name);
/** A row this old is worked out again when its player looks up their dan */
const OLD = 3600e3;
const PAGE = 25, ALL = "", NONE = "--";
/** A dan with more than this share of its scores on unknown charts is marked as rough */
const ROUGH = 0.2;
const names = new Intl.DisplayNames(["en"], { type: "region" });
export function countryName(code: string | null): string {
  if (!code) return "No country";
  try { return names.of(code) ?? code; } catch { return code; }
}
const saved = { get: () => { try { return localStorage.getItem("country"); } catch { return null; } }, set: (v: string) => { try { localStorage.setItem("country", v); } catch { /* private window */ } } };

export function createBoard(api: NonNullable<Actions["board"]>, open: (p: Entry) => void) {
  let show: Shown = "both";
  /** The accuracy leaderboards; null ranks by dan */
  type Clean = "all" | "tight" | "aaa" | "grades";
  const CLEAN: Record<Clean, [name: string, about: string]> = {
    all: ["Surgeon", "Difficulty and accuracy together: your 20 best runs of 99% or more. A tighter run is worth more on any chart, and a hard chart is worth more at any accuracy."],
    tight: ["Metronome", "Average UR of your 20 most accurate charts, measured from the replays. Difficulty doesn't matter. Charts need 200 notes."],
    aaa: ["Triple Threat", "Average dan of your 20 hardest charts with a AAA (99.7%)."],
    grades: ["Collector", "Most AAAAAs, then AAAAs, then AAAs. Each chart counts once."],
  };
  let acc: Clean | null = null, lastAcc: Clean = "all";
  /** Accuracy on charts of one skill; empty is all charts */
  let skill = "";
  const SKILLS: [string, string][] = [["", "All charts"], ["jack", "Jack"], ["tech", "Tech"], ["speed", "Speed"], ["stamina", "Stamina"]];
  const partOf = (p: Entry) => (skill ? p.acc?.skills?.[skill] : p.acc);
  type Part = NonNullable<ReturnType<typeof partOf>>;
  /** What an accuracy leaderboard ranks by, more is better; null when the player isn't in it */
  const cleanness = (c: Part | undefined, by: Clean): number | null => !c ? null
    : by === "all" ? c.all?.dan ?? null
    : by === "tight" ? (c.spread ? (c.spread.ms == null ? -1e3 : -c.spread.ms) : null)
    : by === "aaa" ? c.dan
    : c.aaa ? (c.aaaaa ?? 0) * 1e8 + c.aaaa * 1e4 + c.aaa : null;
  const worth = (p: Entry) => (acc ? cleanness(partOf(p), acc) ?? -1e9 : standing(p, show)?.dan ?? 0);
  let repaint = () => {};
  let all: Entry[] | null = null, mine: string | undefined, country = saved.get() ?? ALL, chosen = saved.get() != null, shown = PAGE;

  const shows = (["both", "etterna", "osu"] as Shown[]).map((g) => h("button", { type: "button", "aria-pressed": String(g === show), onclick: () => rank(g) }, g === "both" ? "Both" : g === "osu" ? "osu!" : "Etterna"));
  const filter = h("div", { class: "views", role: "group", "aria-label": "Rank by", hidden: !api.osu }, ...shows);
  const kinds = ["Dan", "Accuracy"].map((text, i) => h("button", { type: "button", "aria-pressed": String(!i), onclick: () => measure(i ? lastAcc : null) }, text));
  const kind = h("div", { class: "views", role: "group", "aria-label": "Leaderboard of" }, ...kinds);
  const about = h("p", { class: "about", hidden: true });
  const cleans = (Object.keys(CLEAN) as Clean[]).map((c) => ({ c, b: h("button", { type: "button", "aria-pressed": "false", onclick: () => measure(c) }, CLEAN[c][0]) }));
  const brackets = h("div", { class: "views", role: "group", "aria-label": "Accuracy leaderboard", hidden: true }, ...cleans.map(({ b }) => b));
  const kindsOf = SKILLS.map(([id, text]) => ({ id, b: h("button", { type: "button", "aria-pressed": String(!id), onclick: () => { skill = id; measure(acc); } }, text) }));
  const charts = h("div", { class: "views", role: "group", "aria-label": "Charts", hidden: true }, ...kindsOf.map(({ b }) => b));
  function measure(to: Clean | null) {
    acc = to;
    if (to) { lastAcc = to; setText(about, `${CLEAN[to][1]} Etterna only.`); }
    kinds.forEach((b, i) => b.setAttribute("aria-pressed", String(!!i === !!acc)));
    cleans.forEach(({ c, b }) => b.setAttribute("aria-pressed", String(c === acc)));
    kindsOf.forEach(({ id, b }) => b.setAttribute("aria-pressed", String(id === skill)));
    brackets.hidden = charts.hidden = !acc;
    filter.hidden = !!acc || !api.osu; // accuracy is Etterna's only
    about.hidden = !acc;
    rank(show);
  }
  /** Ranks by both games or by one of them */
  function rank(to: Shown) {
    show = to;
    shows.forEach((b, i) => b.setAttribute("aria-pressed", String((["both", "etterna", "osu"] as Shown[])[i] === show)));
    shown = PAGE;
    all?.sort((a, b) => worth(b) - worth(a));
    draw();
  }

  const pick = h("select", { "aria-label": "Country" });
  pick.addEventListener("change", () => { country = pick.value; chosen = true; saved.set(country); shown = PAGE; draw(); });
  const isMine = (p: Entry) => !!mine && (keyOf(p) === mine || (mine.startsWith("osu:") && p.osu?.name === mine.slice(4)));
  const said = h("p", { class: "said", role: "status" });
  const body = h("div", { class: "rows", role: "table", "aria-labelledby": "board-h" });
  const more = h("button", { type: "button", class: "btn", onclick: () => { shown += PAGE * 2; draw(); } }, "Show more");
  const el = h("section", { class: "board", id: "board", "aria-labelledby": "board-h" },
    h("h1", { id: "board-h", tabindex: -1 }, "Leaderboard"),
    h("div", { class: "tools" }, kind, brackets, charts, filter, pick), about, api.connect && connectBox(api.connect), said, body, more);

  /** The list with this row in it; connecting both accounts leaves no separate osu! row */
  const withRow = (entry: Entry) => [...(all ?? []).filter((p) => keyOf(p) !== keyOf(entry) && !(p.only && p.name === entry.osu?.name)), entry].sort((a, b) => worth(b) - worth(a));

  function joined(entry: Entry) {
    if (acc) measure(null);
    if (show !== "both") rank("both");
    all = withRow(entry);
    mine = keyOf(entry);
    country = entry.country ?? NONE;
    chosen = true;
    saved.set(country);
    const place = all.filter((p) => (p.country ?? NONE) === country).findIndex((p) => keyOf(p) === keyOf(entry)) + 1;
    shown = Math.max(PAGE, place);
    said.classList.remove("bad");
    setText(said, entry.dan == null ? `${entry.name} is added. The osu! plays are being rated, which can take a few minutes.` : `${entry.name} is number ${place} in ${entry.country ? countryName(entry.country) : "players without a country"}, with ${fullName(worth(entry), "rc")} (${worth(entry).toFixed(2)}).${entry.osu?.waiting ? " The osu! plays are being rated, which can take a few minutes." : ""}`);
    draw();
    watch();
  }

  /** While osu! plays are being rated, looks for the finished row */
  let timer = 0, looks = 0;
  function watch() {
    clearTimeout(timer);
    if (!all?.find(isMine)?.osu?.waiting) { looks = 0; return; }
    if (looks++ > 60) return;
    timer = window.setTimeout(async () => {
      const list = await api.list().catch(() => null);
      const me = list?.find(isMine);
      if (list) { all = list.sort((a, b) => worth(b) - worth(a)); draw(); }
      if (me && !me.osu?.waiting) joined(me); else watch();
    }, 10_000);
  }

  /** A player's own row: log in with osu!, or with a code in the EtternaOnline bio, then add, connect or remove */
  function connectBox(c: NonNullable<typeof api.connect>) {
    const box = h("div", { class: "connect" });
    const told = h("p", { role: "status" });
    let proving = false, code: { name: string; code: string } | null = null;
    const button = (text: string, go: () => unknown, main = false) => {
      const b = h("button", { type: "button", class: main ? "btn main" : "btn" }, text);
      b.addEventListener("click", async () => {
        if (b.disabled) return;
        b.disabled = true;
        told.classList.remove("bad");
        setText(told, "");
        try { await go(); } catch (e) { told.classList.add("bad"); setText(told, (e as Error).message); }
        b.disabled = false;
      });
      return b;
    };
    const reload = async () => { all = (await api.list()).sort((a, b) => worth(b) - worth(a)); draw(); paint(); };
    const join = async (games: Shown) => {
      setText(told, "Getting the scores and working out the dan. This takes up to half a minute.");
      const entry = await c.join(games);
      setText(told, "");
      joined(entry);
      paint();
    };
    const logout = () => button("Log out", () => { c.logout(); proving = false; code = null; paint(); });
    const leave = () => {
      let sure = false;
      const b = button("Take me off", async () => {
        if (!sure) { sure = true; setText(b, "Press again to take your row off"); return; }
        await c.leave();
        setText(said, "");
        await reload();
      });
      return b;
    };
    const prove = (text: string) => button(text, () => { proving = true; paint(); box.querySelector("input")?.focus(); });

    function paint() {
      const { osu, etterna } = c.account();
      const row = all?.find((p) => (osu && p.osu?.name === osu) || (etterna && !p.only && p.name === etterna));
      if (proving) proof();
      else if (!osu && !etterna) box.replaceChildren(h("p", {}, "Log in to add yourself. Each player has one row, for one game or both."), button("Log in with osu!", () => c.login(), true), prove("Log in with EtternaOnline"));
      else {
        const who = osu && etterna ? `${etterna} on EtternaOnline and ${osu} on osu!` : osu ? `${osu} on osu!` : `${etterna} on EtternaOnline`;
        const both = row?.osu && !row.only;
        const parts: Node[] = [h("p", {}, both ? `Your row is ${row.name}, with ${row.osu!.name} on osu!.` : `Logged in as ${who}.`)];
        if (both) parts.push(button("Update", () => join(osu && etterna ? "both" : osu ? "osu" : "etterna")), button("Disconnect the games", async () => { await c.undo(); await reload(); }));
        else if (osu && etterna) parts.push(button(row ? "Connect the games" : "Add me", () => join("both"), true));
        else parts.push(button(row ? "Update" : "Add me", () => join(osu ? "osu" : "etterna"), !row), osu ? prove("Connect EtternaOnline") : button("Connect osu!", () => c.login()));
        if (row) parts.push(leave());
        box.replaceChildren(...parts, logout());
      }
      box.append(told);
    }

    /** The code that shows an EtternaOnline account is the visitor's */
    function proof() {
      const back = button("Back", () => { proving = false; code = null; paint(); });
      if (!code) {
        const name = h("input", { type: "text", maxlength: 80, placeholder: "EtternaOnline name", "aria-label": "Your EtternaOnline name", autocapitalize: "off", spellcheck: "false" });
        name.value = mine && !mine.startsWith("osu:") ? mine : "";
        const get = button("Get a code", async () => { if (!name.value.trim()) return; code = await c.code(name.value); paint(); }, true);
        name.addEventListener("keydown", (e) => { if (e.key === "Enter") get.click(); });
        box.replaceChildren(h("p", {}, "You show that the account is yours by putting a short code in its bio."), name, get, back);
        return;
      }
      const { name, code: text } = code;
      const copy = button("Copy the code", async () => { await navigator.clipboard.writeText(text); setText(copy, "Copied"); });
      box.replaceChildren(
        h("p", {}, "Put ", h("strong", {}, text), " in the bio of ", h("a", { href: `https://etternaonline.com/users/${encodeURIComponent(name)}`, target: "_blank", rel: "noreferrer" }, `${name} on EtternaOnline`), " and save it. Then press Check. You can take it out again afterwards."),
        copy, button("Check", async () => {
          await c.check(name);
          proving = false;
          code = null;
          paint();
          await join(c.account().osu ? "both" : "etterna");
        }, true), back);
    }
    repaint = () => { if (!proving) paint(); };
    paint();
    return box;
  }

  function rowOf(p: Entry, place: number) {
    const dan = (v: number | null, label: string, big = false) => {
      const cell = h("div", { class: big ? "c worth" : "c skill-dan", role: "cell", "data-name": label });
      if (v == null) { cell.append("-"); return cell; }
      const b = h("b", {}, fullName(v, "rc"));
      tint(b, v, "rc");
      cell.append(b, h("span", {}, v.toFixed(2) + (big && p.unknown > p.scores * ROUGH ? " rough" : "")));
      if (big && p.unknown > p.scores * ROUGH) cell.title = `${count(p.unknown)} of ${count(p.scores)} scores are on charts this site doesn't know`;
      return cell;
    };
    const cells = () => {
      const at = standing(p, show)!;
      return [dan(at.dan, "", true), ...["Jack", "Tech", "Speed", "Stamina"].map((label, i) => dan(at.skills[i], label))];
    };
    return h("div", { class: isMine(p) ? "row mine" : "row", role: "row" },
      h("div", { class: "c place", role: "cell" }, String(place)),
      h("div", { class: "c who", role: "cell" }, h("button", { type: "button", title: `See ${p.name}'s plays`, onclick: () => open(p) }, p.name), acc ? null : games(p)),
      h("div", { class: "c from", role: "cell" }, countryName(p.country)),
      ...(acc ? cleanCells(partOf(p)!, acc, dan) : cells()));
  }

  const GRADES: [string, (c: Part) => number][] = [["AAA", (c) => c.aaa], ["AAAA", (c) => c.aaaa], ["AAAAA", (c) => c.aaaaa ?? 0]];
  /** The columns after the country: what it ranks by, then what that is made of */
  const cleanHead = (by: Clean) => (by === "all" ? ["Accuracy dan", "Best run"] : by === "tight" ? ["UR", "Standard deviation"] : by === "aaa" ? ["AAA dan", "Hardest AAA"] : [...GRADES].reverse().map(([n]) => n));
  function cleanCells(c: Part, by: Clean, dan: (v: number | null, label: string, big?: boolean) => HTMLElement) {
    if (by === "grades") return [...GRADES].reverse().map(([label, n], i) => h("div", { class: i ? "c many" : "c many first", role: "cell", "data-name": label }, count(n(c))));
    if (by === "tight") {
      const { ms, have, need } = c.spread!;
      return [
        h("div", { class: "c worth", role: "cell" }, ms == null ? "-" : h("b", {}, (ms * 10).toFixed(1))),
        h("div", { class: "c hardest", role: "cell" }, h("span", {}, ms == null ? "Being measured" : `${ms.toFixed(2)} ms`), have < need && ms != null ? h("span", { class: "how-clean" }, `${have} of ${need} replays measured`) : null),
      ];
    }
    const { top, dan: v } = by === "all" ? c.all! : c;
    return [dan(v, "", true), h("div", { class: "c hardest", role: "cell" }, ...(top ? [h("span", {}, top.song), h("span", { class: "how-clean" }, `${(top.rate / 100).toFixed(2)}x, ${(Math.floor(top.wife * 1e5) / 1e3).toFixed(3)}%, ${fullName(top.dan, "rc")}`)] : ["-"]))];
  }

  /** Each game's own dan, for players with both */
  function games(p: Entry) {
    if (!p.osu) return api.osu ? h("span", { class: "both" }, "Etterna") : null;
    if (p.only) return h("span", { class: "both" }, p.osu.waiting ? "osu! being rated" : "osu!");
    const alone = (v: number) => `${fullName(v, "rc")} ${v.toFixed(2)}`;
    return h("span", { class: "both" }, h("span", {}, `Etterna ${alone(p.dan!)}`), h("span", {}, p.osu.waiting ? "osu! being rated" : `osu! ${p.osu.dan == null ? "no dan yet" : alone(p.osu.dan)}`));
  }

  let account: string | undefined;
  function draw() {
    if (!all) return;
    const listed = all.filter((p) => (acc ? cleanness(partOf(p), acc) != null : standing(p, show)));
    // redrawn only when the connection changed, so typing in it isn't lost
    const me = api.connect?.account();
    const own = me && all.find((p) => (me.osu && p.osu?.name === me.osu) || (me.etterna && !p.only && p.name === me.etterna));
    const now = JSON.stringify([me, own && keyOf(own), own?.osu?.name]);
    if (now !== account) { account = now; repaint(); }
    const per = new Map<string, number>();
    for (const p of listed) per.set(p.country ?? NONE, (per.get(p.country ?? NONE) ?? 0) + 1);
    if (country !== ALL && !per.has(country)) per.set(country, 0);
    const label = (c: string) => (c === NONE ? "No country" : countryName(c));
    const codes = [...per.keys()].sort((a, b) => label(a).localeCompare(label(b)));
    pick.replaceChildren(h("option", { value: ALL }, `All countries (${count(listed.length)})`), ...codes.map((c) => h("option", { value: c }, `${label(c)} (${count(per.get(c)!)})`)));
    pick.value = country;
    const list = country === ALL ? listed : listed.filter((p) => (p.country ?? NONE) === country);
    body.classList.toggle("one", country !== ALL);
    body.classList.toggle("clean", !!acc);
    body.classList.toggle("grades", acc === "grades");
    body.replaceChildren(...(list.length
      ? [h("div", { class: "row head", role: "row" }, ...["", "Player", "Country", ...(acc ? cleanHead(acc) : ["Dan", "Jack", "Tech", "Speed", "Stamina"])].map((n) => h("div", { class: "c", role: "columnheader" }, n))), ...list.slice(0, shown).map((p, i) => rowOf(p, i + 1))]
      : [h("p", { class: "none" }, listed.length ? "Nobody from here yet." : "Nobody is on it yet.")]));
    more.hidden = list.length <= shown;
  }

  more.hidden = true;
  const load = () => api.list().then((list) => { all = list.sort((a, b) => worth(b) - worth(a)); settle(); draw(); watch(); void renew(); }, (e) => { said.classList.add("bad"); setText(said, e.message); });
  /** Opens on the player's own country until they choose another */
  function settle() {
    const me = all?.find(isMine);
    if (me && !chosen) country = me.country ?? NONE;
  }
  void load();

  /** Someone looked up their dan: their row follows, or they hear how to get one */
  let renewed = "";
  async function renew() {
    if (!all || !mine || renewed === mine) return;
    renewed = mine;
    const me = all.find(isMine), who = mine.replace(/^osu:/, "");
    if (!me) { if (!said.textContent) setText(said, `${who} isn't on the leaderboard. Players add themselves by logging in.`); return; }
    if (Date.now() - me.at < OLD || me.osu?.waiting) return;
    const entry = await api.renew(who, mine.startsWith("osu:") ? "osu" : "etterna").catch(() => null);
    if (!entry || !all) return;
    all = withRow(entry);
    draw();
    watch();
  }

  return {
    el,
    /** The name of the result on the page, and the game it's from */
    me(n: string | undefined, from: Game = "etterna") {
      const to = n && (from === "osu" ? `osu:${n}` : n);
      if (!n || !to || to === mine) return;
      mine = to;
      said.classList.remove("bad");
      setText(said, "");
      settle();
      draw();
      void renew();
    },
  };
}
