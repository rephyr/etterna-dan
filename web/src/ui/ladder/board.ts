// The leaderboard: everyone who added themselves, all together or one country at a time.
import type { Actions, Entry } from "../contract.ts";
import { count, h, setText } from "./dom.ts";
import { fullName, tint } from "./scale.ts";

const PAGE = 25, ALL = "", NONE = "--";
/** A dan with more than this share of its scores on unknown charts is marked as rough */
const ROUGH = 0.2;
const names = new Intl.DisplayNames(["en"], { type: "region" });
export function countryName(code: string | null): string {
  if (!code) return "No country";
  try { return names.of(code) ?? code; } catch { return code; }
}
const saved = { get: () => { try { return localStorage.getItem("country"); } catch { return null; } }, set: (v: string) => { try { localStorage.setItem("country", v); } catch { /* private window */ } } };

export function createBoard(api: NonNullable<Actions["board"]>, open: (name: string) => void) {
  let all: Entry[] | null = null, mine: string | undefined, country = saved.get() ?? ALL, chosen = saved.get() != null, shown = PAGE;

  const pick = h("select", { "aria-label": "Country" });
  pick.addEventListener("change", () => { country = pick.value; chosen = true; saved.set(country); shown = PAGE; draw(); });
  const name = h("input", { type: "text", required: true, maxlength: 80, placeholder: "EtternaOnline name", "aria-label": "EtternaOnline name to add", autocapitalize: "off", spellcheck: "false" });
  const add = h("button", { class: "btn" }, "Add me");
  const form = h("form", { class: "join" }, name, add);
  const said = h("p", { class: "said", role: "status" });
  const body = h("div", { class: "rows", role: "table", "aria-labelledby": "board-h" });
  const more = h("button", { type: "button", class: "btn", onclick: () => { shown += PAGE * 2; draw(); } }, "Show more");
  const el = h("section", { class: "board", id: "board", "aria-labelledby": "board-h" },
    h("h2", { id: "board-h" }, "Leaderboard"),
    h("div", { class: "tools" }, pick, form), said, body, more);

  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    if (add.disabled || !name.value.trim()) return;
    add.disabled = true;
    said.classList.remove("bad");
    setText(said, "Getting the scores and working out the dan. This takes up to half a minute.");
    try {
      const entry = await api.join(name.value);
      all = [...(all ?? []).filter((p) => p.name !== entry.name), entry].sort((a, b) => b.dan - a.dan);
      mine = entry.name;
      country = entry.country ?? NONE;
      chosen = true;
      saved.set(country);
      const place = all.filter((p) => (p.country ?? NONE) === country).findIndex((p) => p.name === entry.name) + 1;
      shown = Math.max(PAGE, place);
      setText(said, `${entry.name} is number ${place} in ${entry.country ? countryName(entry.country) : "players without a country"}, with ${fullName(entry.dan, "rc")} (${entry.dan.toFixed(2)}).`);
      draw();
    } catch (error) {
      said.classList.add("bad");
      setText(said, (error as Error).message);
    }
    add.disabled = false;
  });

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
    return h("div", { class: p.name === mine ? "row mine" : "row", role: "row" },
      h("div", { class: "c place", role: "cell" }, String(place)),
      h("div", { class: "c who", role: "cell" }, h("button", { type: "button", title: `See ${p.name}'s plays`, onclick: () => open(p.name) }, p.name)),
      h("div", { class: "c from", role: "cell" }, countryName(p.country)),
      dan(p.dan, "", true), ...["Jack", "Tech", "Speed", "Stamina"].map((label, i) => dan(p.skills[i], label)));
  }

  function draw() {
    if (!all) return;
    const per = new Map<string, number>();
    for (const p of all) per.set(p.country ?? NONE, (per.get(p.country ?? NONE) ?? 0) + 1);
    if (country !== ALL && !per.has(country)) per.set(country, 0);
    const label = (c: string) => (c === NONE ? "No country" : countryName(c));
    const codes = [...per.keys()].sort((a, b) => label(a).localeCompare(label(b)));
    pick.replaceChildren(h("option", { value: ALL }, `All countries (${count(all.length)})`), ...codes.map((c) => h("option", { value: c }, `${label(c)} (${count(per.get(c)!)})`)));
    pick.value = country;
    const list = country === ALL ? all : all.filter((p) => (p.country ?? NONE) === country);
    body.classList.toggle("one", country !== ALL);
    body.replaceChildren(...(list.length
      ? [h("div", { class: "row head", role: "row" }, ...["", "Player", "Country", "Dan", "Jack", "Tech", "Speed", "Stamina"].map((n) => h("div", { class: "c", role: "columnheader" }, n))), ...list.slice(0, shown).map((p, i) => rowOf(p, i + 1))]
      : [h("p", { class: "none" }, all.length ? "Nobody from here yet." : "Nobody is on it yet.")]));
    more.hidden = list.length <= shown;
  }

  more.hidden = true;
  const load = () => api.list().then((list) => { all = list.sort((a, b) => b.dan - a.dan); settle(); draw(); }, (e) => { said.classList.add("bad"); setText(said, e.message); });
  /** Opens on the player's own country until they choose another */
  function settle() {
    const me = all?.find((p) => p.name === mine);
    if (me && !chosen) country = me.country ?? NONE;
  }
  void load();

  return {
    el,
    /** The EtternaOnline name of the result on the page */
    me(n: string | undefined) {
      if (n === mine && n) return;
      if (n) { mine = n; if (!name.value) name.value = n; settle(); draw(); }
    },
  };
}
