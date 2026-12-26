import type { Day } from "../../src/calc/player.ts";
import { count, danText, dateText, fill, h, svg } from "./dom.ts";

/** Running dan as a line, each day's form as dots. Drawn at real size, so text and strokes never stretch. */
export function timeChart() {
  const HINT = "Point at or tap the chart to see a day.";
  const read = h("p", { class: "time-read" }, HINT);
  const reached = h("ol", { class: "reached" });
  const plot = h("div", { class: "plot", tabindex: "0", role: "slider", "aria-label": "Your days", "aria-orientation": "horizontal" });
  const el = h("section", { class: "time", "aria-labelledby": "time-title" },
    h("div", { class: "time-text" }, h("h2", { id: "time-title" }, "Over time"),
      h("p", null, "The line is your dan. Each dot is a day\u2019s form, the average of its 3 best plays. The line jumps at the start, until every skill has enough charts."), reached),
    h("div", { class: "time-chart" }, read, plot));
  let days: Day[] = [], x = (_: number) => 0, y = (_: number) => 0, chosen = -1, size = "";
  let mark: SVGElement | null = null, dot: SVGElement | null = null;

  function draw() {
    const W = plot.clientWidth, H = plot.clientHeight;
    if (!W || !H || days.length < 2) return;
    const t = days.map((d) => Date.parse(d.date)), t0 = t[0], t1 = t[t.length - 1];
    const all = days.flatMap((d) => (d.dan == null ? [d.level] : [d.level, d.dan]));
    const low = Math.floor(Math.min(...all)), high = Math.ceil(Math.max(...all) + 0.2);
    const left = 4, right = 4.6 * parseFloat(getComputedStyle(document.documentElement).fontSize), top = 12, bottom = 30;
    x = (i) => left + ((t[i] - t0) / Math.max(1, t1 - t0)) * (W - left - right);
    y = (v) => top + ((high - v) / (high - low)) * (H - top - bottom);
    const s = svg("svg", { width: W, height: H, "aria-hidden": "true" });
    const every = Math.max(1, Math.ceil(24 / ((H - top - bottom) / (high - low))));
    for (let l = high; l >= Math.max(1, low); l -= every) {
      s.append(svg("line", { class: "grid", x1: 0, x2: W - right, y1: y(l), y2: y(l) }),
        svg("text", { x: W - right + 14, y: y(l) + 5 }, danText(l, "rc")));
    }
    const y0 = new Date(t0).getUTCFullYear(), y1 = new Date(t1).getUTCFullYear();
    let lastLabel = -99;
    const xOf = (time: number) => left + ((time - t0) / Math.max(1, t1 - t0)) * (W - left - right);
    const label = (time: number, text: string) => {
      const px = xOf(time);
      if (px - lastLabel < 60 || px > W - right - 30) return;
      lastLabel = px;
      s.append(svg("text", { x: px, y: H - 6 }, text));
    };
    if (y1 > y0) { if (xOf(Date.UTC(y0 + 1, 0, 1)) - left >= 60) label(t0, String(y0)); for (let yy = y0 + 1; yy <= y1; yy++) label(Date.UTC(yy, 0, 1), String(yy)); }
    else { label(t0, dateText(days[0].date)); label(t1 - (t1 - t0) * 0.12, dateText(days[days.length - 1].date)); }
    for (let i = 0; i < days.length; i++) s.append(svg("circle", { class: "form", cx: x(i), cy: y(days[i].level), r: 2.2 }));
    let path = "", prev = 0;
    days.forEach((d, i) => {
      if (d.dan == null) return;
      path += path ? `H${x(i)}V${y(d.dan)}` : `M${x(i)} ${y(d.dan)}`;
      prev = i;
    });
    if (path) s.append(svg("path", { class: "run", d: path }), svg("circle", { class: "now", cx: x(prev), cy: y(days[prev].dan!), r: 4 }));
    mark = svg("line", { class: "mark", y1: top, y2: H - bottom, x1: 0, x2: 0 });
    dot = svg("circle", { class: "mark-dot", r: 5 });
    s.append(mark, dot);
    plot.replaceChildren(s);
    choose(chosen);
  }
  function choose(i: number) {
    chosen = i;
    const d = days[i];
    for (const m of [mark, dot]) m?.setAttribute("visibility", d ? "visible" : "hidden");
    if (!d) { read.textContent = HINT; plot.setAttribute("aria-valuetext", "No day chosen"); return; }
    mark?.setAttribute("x1", String(x(i))); mark?.setAttribute("x2", String(x(i)));
    dot?.setAttribute("cx", String(x(i))); dot?.setAttribute("cy", String(y(d.level)));
    const text = `${dateText(d.date)}: form ${danText(d.level, "rc")} (${d.level.toFixed(2)}) from ${count(d.plays, "play")}. ${d.dan == null ? "No dan yet." : `Dan ${danText(d.dan, "rc")} (${d.dan.toFixed(2)}).`}`;
    read.textContent = text;
    plot.setAttribute("aria-valuetext", text);
    plot.setAttribute("aria-valuenow", String(i + 1));
  }
  const point = (e: PointerEvent) => {
    const at = e.clientX - plot.getBoundingClientRect().left;
    let best = 0;
    for (let i = 1; i < days.length; i++) if (Math.abs(x(i) - at) < Math.abs(x(best) - at)) best = i;
    if (best !== chosen) choose(best);
  };
  plot.addEventListener("pointermove", point);
  plot.addEventListener("pointerdown", point);
  plot.addEventListener("pointerleave", (e) => { if (e.pointerType === "mouse" && document.activeElement !== plot) choose(-1); });
  plot.addEventListener("focus", () => { if (chosen < 0) choose(days.length - 1); });
  plot.addEventListener("blur", () => choose(-1));
  plot.addEventListener("keydown", (e) => {
    const step = { ArrowLeft: -1, ArrowDown: -1, ArrowRight: 1, ArrowUp: 1, PageDown: -10, PageUp: 10, Home: -1e6, End: 1e6 }[e.key];
    if (!step) return;
    e.preventDefault();
    choose(Math.max(0, Math.min(days.length - 1, chosen + step)));
  });
  new ResizeObserver(() => {
    const now = `${plot.clientWidth}x${plot.clientHeight}`;
    if (now !== size) { size = now; draw(); }
  }).observe(plot);

  return { el, update(next: Day[]) {
    days = next; chosen = -1;
    el.hidden = days.length < 2;
    if (el.hidden) return;
    plot.setAttribute("aria-valuemin", "1"); plot.setAttribute("aria-valuemax", String(days.length)); plot.setAttribute("aria-valuenow", String(days.length));
    // the day each level was first reached, newest first
    const first = new Map<number, Day>();
    let top = -1;
    for (const d of days) if (d.dan != null && Math.round(d.dan) > top) { top = Math.round(d.dan); first.set(top, d); }
    fill(reached, ...[...first].reverse().slice(0, 5).map(([l, d]) => h("li", null, h("span", null, danText(l, "rc")), h("span", { class: "dim" }, dateText(d.date)))));
    draw();
  } };
}
