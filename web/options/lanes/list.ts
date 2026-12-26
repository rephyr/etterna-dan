// Every play as a row. Only the rows in view are in the DOM.
import { explain } from "../../src/ui/contract.ts";
import type { Play } from "../../src/calc/player.ts";
import { dateText, pct, rateText } from "./data.ts";
import { dan, el } from "./dom.ts";

export function list(onPick: (id: string) => void) {
  const box = el("div.list");
  box.tabIndex = 0;
  box.setAttribute("role", "listbox");
  box.setAttribute("aria-label", "Plays");
  const tall = el("div.tall"), empty = el("p.empty", "No plays match.");
  box.append(tall, empty);
  let plays: Play[] = [], picked: string | null = null;
  let rows = new Map<string, HTMLElement>();
  const height = () => (box.clientWidth < 520 ? 68 : 64);

  function row(p: Play, i: number) {
    const s = p.score, counts = p.status === "counts";
    const node = el("div.row",
      el("span.worth", p.dan == null ? el("span.none", "No dan") : dan(p.dan, p.side ?? "rc")),
      el("span.song", el("b", s.song || "Unknown song"), counts ? el("span", el("em", "Counts"), [s.pack, s.steps].filter(Boolean).join(", ")) : el("span", explain(p))),
      el("span.rate", rateText(s.rate)),
      el("span.acc", pct(s.wife)),
      el("span.osu", pct(p.osu)),
      el("span.date", dateText(s.when)));
    node.id = `play-${i}`;
    node.setAttribute("role", "option");
    if (counts) node.classList.add("counts");
    node.addEventListener("click", () => choose(i));
    return node;
  }
  function draw(fresh = false) {
    const h = height(), first = Math.max(0, Math.floor(box.scrollTop / h) - 4), last = Math.min(plays.length, Math.ceil((box.scrollTop + box.clientHeight) / h) + 4);
    const next = new Map<string, HTMLElement>();
    for (let i = first; i < last; i++) {
      const p = plays[i], key = `${i}:${p.score.id}`;
      const node = (!fresh && rows.get(key)) || row(p, i);
      node.style.transform = `translateY(${i * h}px)`;
      node.style.height = `${h}px`;
      node.setAttribute("aria-selected", String(p.score.id === picked));
      node.setAttribute("aria-setsize", String(plays.length));
      node.setAttribute("aria-posinset", String(i + 1));
      if (p.score.id === picked) box.setAttribute("aria-activedescendant", node.id);
      if (node.parentNode !== tall) tall.append(node);
      next.set(key, node);
    }
    for (const [key, node] of rows) if (next.get(key) !== node) node.remove();
    rows = next;
  }
  function choose(i: number) {
    const p = plays[i];
    if (!p) return;
    picked = p.score.id;
    onPick(picked);
    const h = height(), y = i * h;
    if (y < box.scrollTop) box.scrollTop = y;
    else if (y + h > box.scrollTop + box.clientHeight) box.scrollTop = y + h - box.clientHeight;
    draw();
  }
  box.addEventListener("scroll", () => draw(), { passive: true });
  new ResizeObserver(() => { tall.style.height = `${plays.length * height()}px`; if (box.clientHeight) draw(); }).observe(box);
  box.addEventListener("keydown", (e) => {
    const at = plays.findIndex((p) => p.score.id === picked), page = Math.max(1, Math.floor(box.clientHeight / height()) - 1);
    const to = { ArrowDown: at + 1, ArrowUp: at - 1, PageDown: at + page, PageUp: at - page, Home: 0, End: plays.length - 1 }[e.key];
    if (to == null) return;
    e.preventDefault();
    choose(Math.max(0, Math.min(plays.length - 1, to)));
  });
  return {
    el: box,
    step(by: number) { const i = plays.findIndex((p) => p.score.id === picked); choose(i < 0 ? 0 : i + by); },
    select(id: string | null) { picked = id; if (box.clientHeight) draw(); },
    top() { box.scrollTop = 0; },
    set(next: Play[]) {
      plays = next;
      empty.hidden = plays.length > 0;
      tall.style.height = `${plays.length * height()}px`;
      if (box.clientHeight) draw(true);
    },
  };
}
