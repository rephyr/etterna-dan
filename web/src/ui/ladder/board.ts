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
  const worth = (p: Entry) => standing(p, show)?.dan ?? 0;
  let repaint = () => {};
  let all: Entry[] | null = null, mine: string | undefined, country = saved.get() ?? ALL, chosen = saved.get() != null, shown = PAGE;

  const shows = (["both", "etterna", "osu"] as Shown[]).map((g) => h("button", { type: "button", "aria-pressed": String(g === show), onclick: () => rank(g) }, g === "both" ? "Both" : g === "osu" ? "osu!" : "Etterna"));
  const filter = h("div", { class: "views", role: "group", "aria-label": "Rank by", hidden: !api.osu }, ...shows);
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
  const name = h("input", { type: "text", required: true, maxlength: 80, placeholder: "EtternaOnline name", "aria-label": "EtternaOnline name to add", autocapitalize: "off", spellcheck: "false" });
  const add = h("button", { class: "btn" }, "Add me");
  let game: Game = "etterna";
  const games2 = (["etterna", "osu"] as Game[]).map((g) => h("button", { type: "button", onclick: () => play(g) }, g === "osu" ? "osu!" : "EtternaOnline"));
  const form = h("form", { class: "join" }, h("div", { class: "views", role: "group", "aria-label": "Which game's name", hidden: !api.osu }, ...games2), name, add);
  function play(to: Game) {
    game = to;
    games2.forEach((b, i) => b.setAttribute("aria-pressed", String((i === 1) === (game === "osu"))));
    name.placeholder = game === "osu" ? "osu! name" : "EtternaOnline name";
    name.setAttribute("aria-label", `${name.placeholder} to add`);
  }
  play(game);
  const isMine = (p: Entry) => !!mine && (keyOf(p) === mine || (mine.startsWith("osu:") && p.osu?.name === mine.slice(4)));
  const said = h("p", { class: "said", role: "status" });
  const body = h("div", { class: "rows", role: "table", "aria-labelledby": "board-h" });
  const more = h("button", { type: "button", class: "btn", onclick: () => { shown += PAGE * 2; draw(); } }, "Show more");
  const el = h("section", { class: "board", id: "board", "aria-labelledby": "board-h" },
    h("h2", { id: "board-h" }, "Leaderboard"),
    h("div", { class: "tools" }, filter, pick), form, said, api.connect && connectBox(api.connect), body, more);

  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    if (add.disabled || !name.value.trim()) return;
    add.disabled = true;
    said.classList.remove("bad");
    setText(said, "Getting the scores and working out the dan. This takes up to half a minute.");
    try {
      const entry = await api.join(name.value, game);
      joined(entry);
    } catch (error) {
      said.classList.add("bad");
      setText(said, (error as Error).message);
    }
    add.disabled = false;
  });

  /** The list with this row in it; connecting both accounts leaves no separate osu! row */
  const withRow = (entry: Entry) => [...(all ?? []).filter((p) => keyOf(p) !== keyOf(entry) && !(p.only && p.name === entry.osu?.name)), entry].sort((a, b) => worth(b) - worth(a));

  function joined(entry: Entry) {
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

  /** Log in with osu!, prove the EtternaOnline account with a code in its bio, done */
  function connectBox(c: NonNullable<typeof api.connect>) {
    const box = h("div", { class: "connect" });
    const told = h("p", { role: "status" });
    let code: { name: string; code: string } | null = null;
    const button = (text: string, go: () => unknown, main = false) => {
      const b = h("button", { type: "button", class: main ? "btn main" : "btn" }, text);
      b.addEventListener("click", async () => {
        b.disabled = true;
        told.classList.remove("bad");
        setText(told, "");
        try { await go(); } catch (e) { told.classList.add("bad"); setText(told, (e as Error).message); }
        b.disabled = false;
      });
      return b;
    };
    const logout = () => button("Log out of osu!", () => { c.logout(); code = null; paint(); });
    function paint() {
      const osu = c.account();
      const linked = osu && all?.find((p) => !p.only && p.osu?.name === osu);
      if (!osu) box.replaceChildren(h("p", {}, "Play both games? Connect your osu! account and your row counts both."), button("Log in with osu!", () => c.login()));
      else if (linked) box.replaceChildren(h("p", {}, `${linked.name} is connected to ${osu} on osu!.`), button("Disconnect", async () => {
        await c.undo();
        all = (await api.list()).sort((a, b) => worth(b) - worth(a));
        draw();
      }), logout());
      else if (!code) {
        const etterna = h("input", { type: "text", maxlength: 80, placeholder: "EtternaOnline name", "aria-label": "Your EtternaOnline name", autocapitalize: "off", spellcheck: "false" });
        etterna.value = mine && !mine.startsWith("osu:") ? mine : "";
        const get = button("Get a code", async () => { if (!etterna.value.trim()) return; code = await c.code(etterna.value); paint(); });
        etterna.addEventListener("keydown", (e) => { if (e.key === "Enter") get.click(); });
        box.replaceChildren(h("p", {}, `Logged in to osu! as ${osu}. Which EtternaOnline account is yours?`), etterna, get, logout());
      } else {
        const { name, code: text } = code;
        const copy = button("Copy the code", async () => { await navigator.clipboard.writeText(text); setText(copy, "Copied"); });
        box.replaceChildren(
          h("p", {}, "Put ", h("strong", {}, text), " in the bio of ", h("a", { href: `https://etternaonline.com/users/${encodeURIComponent(name)}`, target: "_blank", rel: "noreferrer" }, `${name} on EtternaOnline`), " and save it. Then press Check. You can take it out again afterwards."),
          copy, button("Check", async () => { const entry = await c.check(name); code = null; joined(entry); }, true),
          button("Use another name", () => { code = null; paint(); }));
      }
      box.append(told);
    }
    repaint = paint;
    paint();
    return box;
  }

  function rowOf(p: Entry, place: number) {
    const at = standing(p, show)!;
    const dan = (v: number | null, label: string, big = false) => {
      const cell = h("div", { class: big ? "c worth" : "c skill-dan", role: "cell", "data-name": label });
      if (v == null) { cell.append("-"); return cell; }
      const b = h("b", {}, fullName(v, "rc"));
      tint(b, v, "rc");
      cell.append(b, h("span", {}, v.toFixed(2) + (big && p.unknown > p.scores * ROUGH ? " rough" : "")));
      if (big && p.unknown > p.scores * ROUGH) cell.title = `${count(p.unknown)} of ${count(p.scores)} scores are on charts this site doesn't know`;
      return cell;
    };
    return h("div", { class: isMine(p) ? "row mine" : "row", role: "row" },
      h("div", { class: "c place", role: "cell" }, String(place)),
      h("div", { class: "c who", role: "cell" }, h("button", { type: "button", title: `See ${p.name}'s plays`, onclick: () => open(p) }, p.name), games(p)),
      h("div", { class: "c from", role: "cell" }, countryName(p.country)),
      dan(at.dan, "", true), ...["Jack", "Tech", "Speed", "Stamina"].map((label, i) => dan(at.skills[i], label)));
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
    const listed = all.filter((p) => standing(p, show));
    // redrawn only when the connection changed, so typing in it isn't lost
    const osu = api.connect?.account();
    const now = `${osu}/${all.find((p) => osu && !p.only && p.osu?.name === osu)?.name}`;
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
    body.replaceChildren(...(list.length
      ? [h("div", { class: "row head", role: "row" }, ...["", "Player", "Country", "Dan", "Jack", "Tech", "Speed", "Stamina"].map((n) => h("div", { class: "c", role: "columnheader" }, n))), ...list.slice(0, shown).map((p, i) => rowOf(p, i + 1))]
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
    if (!me) { if (!said.textContent) setText(said, `${who} isn't on the leaderboard yet. Press Add me.`); return; }
    if (Date.now() - me.at < OLD || me.osu?.waiting) return;
    const entry = await api.join(who, mine.startsWith("osu:") ? "osu" : "etterna").catch(() => null);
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
      name.value = n;
      if (api.osu) play(from);
      said.classList.remove("bad");
      setText(said, "");
      settle();
      draw();
      void renew();
    },
  };
}
