// Days through time: a dot for each day's form, a line for the dan.
import { RICE } from "../../src/calc/labels.ts";
import type { Day } from "../../src/calc/player.ts";
import { day, h, month, plays, s } from "./dom.ts";
import { fullName, tint } from "./scale.ts";

const time = (date: string) => { const [y, m, d] = date.split("-").map(Number); return Date.UTC(y, m - 1, d); };

export function createDays() {
  const read = h("p", { class: "read", "aria-hidden": "true" });
  const svg = s("svg", {}) as SVGSVGElement;
  const chart = h("div", { class: "chart", tabindex: 0, role: "slider", "aria-label": "Day", "aria-valuemin": 1 }, svg);
  const el = h("section", { class: "days", "aria-labelledby": "days-h" },
    h("h2", { id: "days-h" }, "Your dan over time"),
    h("p", { class: "note" }, "Each dot is one day's form: the average of its three best plays. The line is your dan."),
    read, chart);
  let days: Day[] = [], at = 0, xs: number[] = [], ys: number[] = [], bottom = 0;
  const cursor = s("line", { class: "cursor" }), ring = s("circle", { class: "ring", r: 7 });

  function pick(i: number) {
    at = Math.max(0, Math.min(days.length - 1, i));
    const d = days[at];
    if (!d) return;
    const form = h("b", {}, fullName(d.level, "rc"));
    tint(form, d.level, "rc");
    const parts: (Node | string)[] = [h("span", {}, day(d.date)), h("span", {}, "form ", form, ` ${d.level.toFixed(2)}`)];
    if (d.dan != null) {
      const dan = h("b", {}, fullName(d.dan, "rc"));
      tint(dan, d.dan, "rc");
      parts.push(h("span", {}, "dan ", dan, ` ${d.dan.toFixed(2)}`));
    }
    parts.push(h("span", {}, plays(d.plays)));
    read.replaceChildren(...parts);
    for (const [k, v] of Object.entries({ x1: xs[at], x2: xs[at], y1: 8, y2: bottom })) cursor.setAttribute(k, String(v));
    ring.setAttribute("cx", String(xs[at])); ring.setAttribute("cy", String(ys[at]));
    chart.setAttribute("aria-valuenow", String(at + 1));
    chart.setAttribute("aria-valuetext", read.innerText.replace(/\s+/g, " ") || day(d.date));
  }

  function layout() {
    const W = chart.clientWidth;
    if (!W || !days.length) return;
    const H = W < 700 ? 260 : 340;
    const left = 66, right = 12, top = 10;
    bottom = H - 30;
    const all = days.flatMap((d) => (d.dan == null ? [d.level] : [d.level, d.dan]));
    const lo = Math.max(0.5, Math.min(...all) - 0.4), hi = Math.min(20.5, Math.max(...all) + 0.4);
    const t0 = time(days[0].date), t1 = Math.max(t0 + 864e5, time(days[days.length - 1].date));
    const x = (t: number) => left + ((t - t0) / (t1 - t0)) * (W - left - right);
    const y = (v: number) => bottom - ((v - lo) / (hi - lo)) * (bottom - top);
    svg.setAttribute("width", String(W)); svg.setAttribute("height", String(H));
    svg.replaceChildren();
    const every = (bottom - top) / (hi - lo) < 22 ? 2 : 1;
    for (let v = Math.ceil(lo); v <= hi; v += every) {
      const name = s("text", { x: left - 12, y: y(v) + 4, class: "lvl" }, RICE[v - 1]);
      tint(name, v, "rc");
      svg.append(s("line", { x1: left, x2: W - right, y1: y(v), y2: y(v), class: "grid" }), name);
    }
    const months = (t1 - t0) / 864e5 / 30.4;
    const step = [1, 2, 3, 6, 12, 24].find((n) => months / n < (W - left) / 95) ?? 24;
    const from = new Date(t0);
    for (let m = Math.ceil((from.getUTCFullYear() * 12 + from.getUTCMonth() + 0.01) / step) * step; ; m += step) {
      const t = Date.UTC(Math.floor(m / 12), m % 12, 1);
      if (t > t1) break;
      if (x(t) > W - 60) continue;
      svg.append(s("text", { x: x(t), y: H - 6, class: "when" }, step >= 12 ? String(Math.floor(m / 12)) : `${month(m % 12)} ${Math.floor(m / 12)}`));
    }
    xs = days.map((d) => x(time(d.date)));
    ys = days.map((d) => y(d.level));
    days.forEach((d, i) => {
      const dot = s("circle", { cx: xs[i], cy: ys[i], r: W < 700 ? 2.5 : 3.5, class: "dot" });
      tint(dot, d.level, "rc");
      svg.append(dot);
    });
    let path = "";
    days.forEach((d, i) => { if (d.dan != null) path += path ? `H${xs[i]}V${y(d.dan)}` : `M${xs[i]} ${y(d.dan)}`; });
    svg.append(s("path", { d: path, class: "line" }), cursor, ring);
    pick(at);
  }

  chart.addEventListener("pointermove", (e) => {
    const px = e.clientX - svg.getBoundingClientRect().left;
    let best = 0;
    xs.forEach((v, i) => { if (Math.abs(v - px) < Math.abs(xs[best] - px)) best = i; });
    if (best !== at) pick(best);
  });
  chart.addEventListener("pointerleave", () => pick(days.length - 1));
  chart.addEventListener("keydown", (e) => {
    const move: Record<string, number> = { ArrowLeft: at - 1, ArrowDown: at - 1, ArrowRight: at + 1, ArrowUp: at + 1, PageDown: at - 10, PageUp: at + 10, Home: 0, End: days.length - 1 };
    if (!(e.key in move)) return;
    e.preventDefault();
    pick(move[e.key]);
  });

  return {
    el, layout,
    set(list: Day[]) {
      el.hidden = list.length < 2;
      if (list === days) return;
      const last = at >= days.length - 1;
      days = list;
      if (last) at = days.length - 1;
      chart.setAttribute("aria-valuemax", String(days.length));
      layout();
    },
  };
}
