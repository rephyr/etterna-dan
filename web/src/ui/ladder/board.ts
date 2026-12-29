// The leaderboard: everyone who added themselves, all together or one country at a time.
import { SKILL_NAMES, type Actions, type Entry, type Shown } from "../contract.ts";
import { ACC_SKILLS, SETS } from "../../calc/clean.ts";
import { count, h, setText } from "./dom.ts";
import { PURE } from "../../calc/labels.ts";
import { countryName } from "./country.ts";
import { avatar, colour, flag } from "./person.ts";
import { danIcon } from "./icon.ts";
import { fullName, isJustice, tint } from "./scale.ts";

type Game = "etterna" | "osu";
/** A player's dan and skills, from both games together or from one; null when they aren't in that list */
function standing(p: Entry, show: Shown): { dan: number | null; over?: number; skills: (number | null)[] } | null {
  if (show === "both") return p.both ?? p;
  if (show === "etterna") return p.only ? null : p;
  return p.osu ? { dan: p.osu.dan, over: p.osu.over, skills: p.osu.skills ?? [null, null, null, null] } : null;
}
/** The same name can be someone else in the other game */
const keyOf = (p: Entry) => (p.only ? `osu:${p.name}` : p.name);
/** A row this old is worked out again when its player looks up their dan */
const OLD = 3600e3;
const PAGE = 25, ALL = "", NONE = "--";
/** A dan with more than this share of its scores on unknown charts is marked as rough */
const ROUGH = 0.2;
const saved = { get: () => { try { return localStorage.getItem("country"); } catch { return null; } }, set: (v: string) => { try { localStorage.setItem("country", v); } catch { /* private window */ } } };

export function createBoard(api: NonNullable<Actions["board"]>, open: (p: Entry, accuracy: boolean) => void) {
  let show: Shown = "both";
  /** Accuracy instead of dan; Etterna's scores only */
  let acc = false, by = 0;
  type Column = [name: string, get: (p: Entry) => number | null | undefined];
  const ACCURACY: Column[] = [
    ["Accuracy dan", (p) => p.acc?.dan],
    ...ACC_SKILLS.map((id, i): Column => [SKILL_NAMES[id], (p) => p.acc?.skills[i]]),
    ["UR", (p) => (p.acc?.spread?.ms == null ? null : -p.acc.spread.ms)],
  ];
  /** Etterna alone goes by Etterna's own skillsets */
  const DAN: Column = ["Dan", (p) => standing(p, show)?.dan];
  const ETTERNA: Column[] = [DAN, ...SETS.map((id, i): Column => [SKILL_NAMES[id], (p) => p.sets?.[i]])];
  const GAMES: Column[] = [DAN, ...["Jack", "Tech", "Speed", "Stamina"].map((name, i): Column => [name, (p) => standing(p, show)?.skills[i]])];
  /** What the list shows and can be ranked by, more is better; players without it come last */
  const columns = () => (acc ? ACCURACY : show === "etterna" ? ETTERNA : GAMES);
  const worth = (p: Entry) => columns()[by][1](p) ?? -1e9;
  let repaint = () => {};
  let all: Entry[] | null = null, mine: string | undefined, country = saved.get() ?? ALL, chosen = saved.get() != null, shown = PAGE;

  const shows = (["both", "etterna", "osu"] as Shown[]).map((g) => h("button", { type: "button", "aria-pressed": String(g === show), onclick: () => rank(g) }, g === "both" ? "Both" : g === "osu" ? "osu!" : "Etterna"));
  const filter = h("div", { class: "views", role: "group", "aria-label": "Rank by", hidden: !api.osu }, ...shows);
  const kinds = ["Dan", "Accuracy"].map((text, i) => h("button", { type: "button", "aria-pressed": String(!i), onclick: () => measure(!!i) }, text));
  const kind = h("div", { class: "views", role: "group", "aria-label": "Leaderboard of" }, ...kinds);
  const about = h("p", { class: "about", hidden: true }, "Etterna scores. Harder charts and tighter hits are worth more, and accuracy under a AAA quickly loses it. The dan is the average of the skills.");
  const order = h("select", { "aria-label": "Sort by" });
  order.addEventListener("change", () => sort(Number(order.value)));
  function sort(to: number) { by = to; rank(show); }
  function measure(to: boolean) {
    keep(() => { acc = to; });
    kinds.forEach((b, i) => b.setAttribute("aria-pressed", String(!!i === acc)));
    filter.hidden = acc || !api.osu;
    about.hidden = !acc;
    rank(show);
  }
  /** Changes the list, and stays on the same skill when the new one has it too */
  function keep(change: () => void) {
    const name = columns()[by][0];
    change();
    by = Math.max(0, columns().findIndex(([n]) => n === name));
    order.replaceChildren(...columns().map(([n], i) => h("option", { value: String(i) }, `By ${i ? n : n.toLowerCase()}`)));
    order.value = String(by);
  }
  /** Ranks by both games or by one of them */
  function rank(to: Shown) {
    keep(() => { show = to; });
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
    h("div", { class: "tools" }, kind, order, filter, pick), about, api.connect && connectBox(api.connect), said, body, more);

  /** The list with this row in it; connecting both accounts leaves no separate osu! row */
  const withRow = (entry: Entry) => [...(all ?? []).filter((p) => keyOf(p) !== keyOf(entry) && !(p.only && p.name === entry.osu?.name)), entry].sort((a, b) => worth(b) - worth(a));

  function joined(entry: Entry) {
    by = 0;
    if (acc) measure(false);
    rank("both");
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
      const names = acc ? PURE : undefined;
      const b = h("b", { class: acc && isJustice(v) ? "justice" : "" }, big && danIcon(v, "rc", true, names), h("span", {}, fullName(v, "rc", names)));
      tint(b, v, "rc");
      cell.append(b, h("span", {}, v.toFixed(2) + (big && p.unknown > p.scores * ROUGH ? " rough" : "")));
      if (big && p.unknown > p.scores * ROUGH) cell.title = `${count(p.unknown)} of ${count(p.scores)} scores are on charts this site doesn't know`;
      return cell;
    };
    const cells = () => columns().map(([label, get], i) => {
      const cell = label === "UR" ? spreadCell(p.acc!) : dan(get(p) ?? null, i ? label : "", !i);
      if (i) cell.classList.toggle("by", by === i);
      return cell;
    });
    const face = acc ? { dan: p.acc!.dan, over: p.acc!.over } : standing(p, show)!;
    const row = h("div", { class: isMine(p) ? "row mine" : "row", role: "row" },
      h("div", { class: "c place", role: "cell" }, String(place)),
      h("div", { class: "c who", role: "cell" }, avatar(p.name, p.avatar), h("div", { class: "called" }, h("span", { class: "named" }, h("button", { type: "button", title: `See ${p.name}'s plays`, onclick: () => open(p, acc) }, p.name), flag(p.country)), acc ? null : games(p))),
      ...cells());
    colour(row, face.dan, face.over);
    return row;
  }

  function spreadCell(c: NonNullable<Entry["acc"]>) {
    const { ms, have, need } = c.spread ?? { ms: null, have: 0, need: 0 };
    return h("div", { class: "c skill-dan ur", role: "cell", "data-name": "UR", title: `From the replays of ${have} of the ${need} runs in pure acc` },
      ...(ms == null ? ["-"] : [h("strong", {}, (ms * 10).toFixed(1)), h("span", {}, `${ms.toFixed(2)} ms`)]));
  }

  /** The games the player is here with */
  function games(p: Entry) {
    if (!p.osu) return api.osu ? h("span", { class: "both" }, "Etterna") : null;
    return h("span", { class: "both" }, `${p.only ? "" : "Etterna and "}osu!${p.osu.waiting ? " (being rated)" : ""}`);
  }

  let account: string | undefined;
  function draw() {
    if (!all) return;
    const listed = all.filter((p) => (acc ? p.acc?.dan != null && p.acc.skills.length === ACC_SKILLS.length : standing(p, show)));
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
    body.classList.toggle("clean", acc);
    body.classList.toggle("sets", !acc && show === "etterna");
    body.replaceChildren(...(list.length
      ? [h("div", { class: "row head", role: "row" }, ...["", "Player"].map((n) => h("div", { class: "c", role: "columnheader" }, n)),
        ...columns().map(([name], i) => h("div", { class: "c", role: "columnheader", "aria-sort": by !== i ? undefined : name === "UR" ? "ascending" : "descending" }, h("button", { type: "button", title: `Sort by ${i ? name : name.toLowerCase()}`, onclick: () => sort(i) }, name)))), ...list.slice(0, shown).map((p, i) => rowOf(p, i + 1))]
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
  keep(() => {});
  void load();

  /** A page left open gets the players who came after it was loaded */
  let looked = Date.now();
  async function refresh() {
    if (document.hidden || !el.checkVisibility() || Date.now() - looked < 30_000) return;
    looked = Date.now();
    if (!all) { said.classList.remove("bad"); setText(said, ""); return load(); }
    const before = all, list = await api.list().catch(() => null);
    // a row that changed here in the meantime is newer than this list
    if (!list || all !== before) return;
    all = list.sort((a, b) => worth(b) - worth(a));
    if (JSON.stringify(all) !== JSON.stringify(before)) { draw(); watch(); }
  }
  document.addEventListener("visibilitychange", () => void refresh());
  setInterval(() => void refresh(), 60_000);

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
    /** The leaderboard was opened */
    refresh,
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
