// The running dan as a line, each day's form as a square.
import type { Day } from "../../src/calc/player.ts";
import { dateText } from "./data.ts";
import { canvas, COLOR, dan, el } from "./dom.ts";
import { danName } from "../../src/calc/labels.ts";

export function daysChart() {
  const read = el("p.read"), box = el("div.days");
  box.tabIndex = 0;
  box.setAttribute("role", "application");
  box.setAttribute("aria-label", "Days through time. Left and right arrows move between days.");
  read.setAttribute("aria-live", "polite");
  let days: Day[] = [], at = -1, said = "";
  const time = (d: Day) => Date.parse(d.date);
  let xs: number[] = [];

  const ask = canvas(box, (c, w, h) => {
    if (!days.length) return;
    const left = w < 720 ? 68 : 92, bottom = 24, right = 8;
    const values = days.flatMap((d) => (d.dan == null ? [d.level] : [d.level, d.dan]));
    const lo = Math.floor(Math.min(...values)) - 0.5, hi = Math.ceil(Math.max(...values)) + 0.5;
    const y = (v: number) => ((hi - v) / (hi - lo)) * (h - bottom);
    const t0 = time(days[0]), t1 = Math.max(time(days[days.length - 1]), t0 + 86400000 * 30);
    const x = (t: number) => left + 6 + ((t - t0) / (t1 - t0)) * (w - left - right - 12);
    xs = days.map((d) => x(time(d)));

    c.textBaseline = "middle";
    c.textAlign = "right";
    const every = Math.ceil(20 / ((h - bottom) / (hi - lo)));
    for (let v = Math.ceil(lo); v <= hi; v++) {
      if ((v - Math.ceil(hi - 1)) % every || v < 1) continue;
      c.fillStyle = COLOR.line; c.fillRect(left, Math.round(y(v)), w, 1);
      c.fillStyle = COLOR.muted; c.font = `${left < 80 ? 17 : 20}px "Jersey 10"`; c.fillText(danName(v, "rc").name, left - 9, y(v));
    }
    c.font = '14px "Onest"'; c.textAlign = "left";
    let end = 0;
    for (let year = new Date(t0).getUTCFullYear(); year <= new Date(t1).getUTCFullYear(); year++) {
      const px = Math.max(left, x(Date.UTC(year, 0, 1)));
      if (px < end || px > w - 34) continue;
      c.fillStyle = COLOR.muted; c.fillText(String(year), px, h - 9);
      end = px + 44;
    }
    c.fillStyle = "#9a75d6";
    days.forEach((d, i) => c.fillRect(Math.round(xs[i]) - 2, Math.round(y(d.level)) - 2, 5, 5));
    c.strokeStyle = COLOR.ice; c.lineWidth = 3; c.beginPath();
    let last: number | null = null;
    days.forEach((d, i) => {
      if (d.dan == null) return;
      const py = Math.round(y(d.dan)) + 0.5;
      if (last == null) c.moveTo(xs[i], py); else { c.lineTo(xs[i], last); c.lineTo(xs[i], py); }
      last = py;
    });
    c.stroke();
    const d = days[at];
    if (d) {
      const px = Math.round(xs[at]);
      c.fillStyle = "#7c6b8c"; c.fillRect(px, 0, 1, h - bottom);
      c.fillStyle = "#fff"; c.fillRect(px - 4, Math.round(y(d.level)) - 4, 9, 9);
      if (d.dan != null) c.fillRect(px - 4, Math.round(y(d.dan)) - 4, 9, 9);
    }
  });
  const show = (i: number) => {
    const d = days[i];
    if (!d || i === at) return;
    at = i;
    ask();
    const now = [d.date, d.plays, d.level, d.dan].join();
    if (now === said) return; // an update that changes nothing here stays silent
    said = now;
    read.replaceChildren(el("b", dateText(d.date)), el("span", `${d.plays} plays`), el("span", "form ", dan(d.level, "rc")), el("span.ice", "dan ", d.dan == null ? "none yet" : dan(d.dan, "rc")));
  };
  const point = (e: MouseEvent) => {
    const px = e.clientX - box.getBoundingClientRect().left;
    let best = 0;
    xs.forEach((v, i) => { if (Math.abs(v - px) < Math.abs(xs[best] - px)) best = i; });
    show(best);
  };
  box.addEventListener("pointermove", point);
  box.addEventListener("click", point);
  box.addEventListener("keydown", (e) => {
    const to = { ArrowLeft: at - 1, ArrowRight: at + 1, Home: 0, End: days.length - 1 }[e.key];
    if (to == null) return;
    e.preventDefault();
    show(Math.max(0, Math.min(days.length - 1, to)));
  });
  return {
    box, read,
    set(next: Day[]) {
      const follow = at < 0 || at === days.length - 1 || at >= next.length;
      days = next;
      const i = follow ? days.length - 1 : at;
      at = -1;
      show(i);
      ask();
    },
  };
}
