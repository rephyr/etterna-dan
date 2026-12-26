// The playfield: four lanes, height is dan. One canvas, redrawn only when something changes.
import { danName, type Side } from "../../src/calc/labels.ts";
import type { Lane, Note } from "./data.ts";
import { canvas, COLOR, el, still } from "./dom.ts";

export interface Pick { id: string; lane: number }
interface Rect { x: number; y: number; w: number; h: number; lane: number; note: Note; faded: boolean }

const down = (d: number) => Math.floor((d - 0.1) / 0.2 + 1e-6) * 0.2 + 0.1; // to the edge of a dan step
const up = (d: number) => Math.ceil((d - 0.1) / 0.2 - 1e-6) * 0.2 + 0.1;

export function rangeOf(lanes: Lane[], all: boolean): [number, number] {
  const dans = lanes.flatMap((l) => (l.skill.dan == null ? [] : [l.skill.dan]));
  const notes = lanes.flatMap((l) => l.notes);
  const values = [...dans, ...notes.filter((n) => all || n.lit).map((n) => n.play.dan!)];
  if (!values.length) return [0.5, 10.5];
  const hi = up(Math.max(...values) + 0.12);
  return [Math.max(0.3, Math.min(down(Math.min(...values) - (all ? 0.1 : 0.45)), hi - 2)), hi];
}

export function field(onPick: (p: Pick) => void) {
  const box = el("div.field");
  box.tabIndex = 0;
  box.setAttribute("role", "application");
  box.setAttribute("aria-label", "Playfield. Up and down arrows move through a skill's plays, left and right change skill.");
  let lanes: Lane[] = [], side: Side = "rc", all = false, picked: Pick | null = null;
  let pinned: Pick | null = null; // what a click or key chose; hovering only looks
  let match: ((n: Note, lane: number) => boolean) | null = null;
  let shown = new Map<string, Rect>(), from: Map<string, Rect> | null = null, start = 0;
  let lines: (number | null)[] = [], fromLines: (number | null)[] = [], stale = true, size = "";

  const gutter = () => parseFloat(getComputedStyle(box).getPropertyValue("--gutter")) || 92; // the heads above use the same

  function place(w: number, h: number) {
    const [lo, hi] = rangeOf(lanes, all);
    const scale = h / (hi - lo), g = gutter(), lw = (w - g) / lanes.length;
    const row = Math.max(all ? 5 : 8, Math.min(h < 480 ? 9 : 13, Math.round(scale * 0.045)));
    const next = new Map<string, Rect>();
    // each dan line gets its own gap between two rows, so no note hides behind it
    const cuts = lanes.map((l) => (l.skill.dan == null ? null : Math.round(((hi - l.skill.dan) * scale) / row)));
    lanes.forEach((lane, i) => {
      const cut = cuts[i];
      const rows = new Map<number, Note[]>();
      for (const n of lane.notes) {
        let r = Math.floor(((hi - n.play.dan!) * scale) / row);
        if (cut != null) r = n.play.dan! >= lane.skill.dan! ? Math.min(r, cut - 1) : Math.max(r, cut);
        const list = rows.get(r);
        if (list) list.push(n); else rows.set(r, [n]);
      }
      const x0 = Math.round(g + i * lw) + 5, x1 = Math.round(g + (i + 1) * lw) - 4;
      for (const [r, list] of rows) {
        const cell = (x1 - x0 + 2) / list.length;
        list.forEach((note, k) => {
          const x = Math.round(x0 + k * cell), end = Math.round(x0 + (k + 1) * cell) - (cell > 5 ? 2 : 1);
          next.set(`${i}:${note.play.score.id}`, { x, y: r * row + 1 + (cut != null && r >= cut ? 5 : 0), w: Math.max(1, end - x), h: row - (row > 6 ? 3 : 2), lane: i, note, faded: !!match && !match(note, i) });
        });
      }
    });
    return { next, lines: cuts.map((cut) => (cut == null ? null : cut * row + 2)) };
  }

  const ask = canvas(box, (c, w, h) => {
    if (!lanes.length) return;
    const [lo, hi] = rangeOf(lanes, all), scale = h / (hi - lo), g = gutter(), lw = (w - g) / lanes.length;
    if (stale || size !== `${w}x${h}`) {
      const p = place(w, h);
      from = size === `${w}x${h}` && shown.size && !still.matches ? shown : null;
      fromLines = lines;
      shown = p.next; lines = p.lines; size = `${w}x${h}`; stale = false;
      start = performance.now();
    }
    const t = from ? Math.min(1, (performance.now() - start) / 320) : 1, k = 1 - (1 - t) ** 4;

    // dan steps: names on the left, a rule at each edge
    c.textBaseline = "middle";
    c.textAlign = "right";
    const fine = 0.2 * scale >= 17, small = g < 80;
    for (let d = lo; d < hi - 1e-6; d += 0.2) {
      const mid = d + 0.1, name = danName(mid, side), y = Math.round(h - (d - lo) * scale);
      const edge = name.step === "--";
      c.fillStyle = edge ? COLOR.line : COLOR.faint;
      if (edge || fine) c.fillRect(edge ? 0 : g, y - 1, w, 1);
      if (Math.abs(mid - name.level) < 0.45 && (fine || name.step === "")) {
        c.fillStyle = name.step === "" ? COLOR.text : COLOR.muted;
        c.font = `${small ? 14.5 : g > 100 ? 25 : 21}px "Jersey 10"`;
        c.letterSpacing = "0.5px";
        c.fillText(name.name + name.step.split("").join("\u200a"), g - (small ? 7 : 9), Math.max(11, Math.min(h - 10, h - (mid - lo) * scale)));
      }
    }
    c.letterSpacing = "0px";
    c.fillStyle = COLOR.line;
    for (let i = 0; i <= lanes.length; i++) c.fillRect(Math.min(w - 1, Math.round(g + i * lw)), 0, 1, h);

    let chosen: Rect[] = [];
    for (const [key, r] of shown) {
      const o = from?.get(key);
      const at = o && k < 1 ? { x: o.x + (r.x - o.x) * k, y: o.y + (r.y - o.y) * k, w: o.w + (r.w - o.w) * k, h: o.h + (r.h - o.h) * k } : r;
      if (at.y > h || at.y + at.h < 0) continue;
      if (picked?.id === r.note.play.score.id) chosen.push({ ...r, ...at });
      const tone = r.lane % 4;
      c.globalAlpha = r.faded ? 0.16 : 1;
      c.fillStyle = r.note.lit ? COLOR.lit[tone] : COLOR.dim[tone];
      c.fillRect(at.x, at.y, at.w, at.h);
      if (r.note.lit && at.h > 5) { c.fillStyle = COLOR.top[tone]; c.fillRect(at.x, at.y, at.w, 2); }
    }
    c.globalAlpha = 1;
    lines.forEach((y, i) => {
      if (y == null) return;
      const o = fromLines[i], at = Math.round(from && o != null ? o + (y - o) * k : y);
      const x = Math.round(g + i * lw) + 1, lineW = Math.round(lw) - 1;
      c.fillStyle = "#0c0910"; c.fillRect(x, at - 3, lineW, 6);
      c.fillStyle = COLOR.ice; c.fillRect(x, at - 2, lineW, 4);
    });
    for (const r of chosen) {
      c.fillStyle = "#0c0910"; c.fillRect(r.x - 4, r.y - 4, r.w + 8, r.h + 8);
      c.fillStyle = "#fff"; c.fillRect(r.x - 2, r.y - 2, r.w + 4, r.h + 4);
      c.fillRect(g - 5, r.y + r.h / 2 - 2, 6, 4);
    }
    if (t < 1) ask(); else from = null;
  });

  const select = (p: Pick | null) => {
    if (p?.id === picked?.id && p?.lane === picked?.lane) return;
    picked = pinned = p;
    ask();
  };
  function nearest(e: MouseEvent, reach: number): Pick | null {
    const b = box.getBoundingClientRect(), x = e.clientX - b.left, y = e.clientY - b.top;
    let best: Rect | null = null, far = reach * reach;
    for (const r of shown.values()) {
      if (r.faded) continue;
      const dx = Math.max(r.x - x, 0, x - r.x - r.w), dy = Math.max(r.y - y, 0, y - r.y - r.h), d = dx * dx + dy * dy;
      if (d < far) { far = d; best = r; }
    }
    return best && { id: best.note.play.score.id, lane: best.lane };
  }
  const choose = (p: Pick | null) => { if (p) { select(p); pinned = p; onPick(p); } };
  const look = (p: Pick | null) => {
    if (!p || (p.id === picked?.id && p.lane === picked.lane)) return;
    const keep = pinned;
    select(p); onPick(p);
    pinned = keep;
  };
  box.addEventListener("pointermove", (e) => { if (e.pointerType === "mouse") look(nearest(e, 8)); });
  box.addEventListener("pointerleave", (e) => { if (e.pointerType === "mouse") look(pinned); });
  box.addEventListener("click", (e) => choose(nearest(e, 40)));

  const open = (i: number) => (lanes[i]?.notes ?? []).filter((n) => !match || match(n, i));
  /** To the next note up (-1) or down (1) in the lane; false at the ends */
  function step(by: number): boolean {
    if (!picked) return false;
    const list = open(picked.lane), i = list.findIndex((n) => n.play.score.id === picked!.id), n = list[i < 0 ? 0 : i + by];
    if (n) choose({ id: n.play.score.id, lane: picked.lane });
    return !!n;
  }
  function across(by: number) {
    const here = picked && lanes[picked.lane]?.notes.find((n) => n.play.score.id === picked!.id);
    for (let i = (picked?.lane ?? -1) + by; i >= 0 && i < lanes.length; i += by) {
      const list = open(i);
      if (!list.length) continue;
      const near = here ? list.reduce((a, n) => (Math.abs(n.play.dan! - here.play.dan!) < Math.abs(a.play.dan! - here.play.dan!) ? n : a)) : list[0];
      return choose({ id: near.play.score.id, lane: i });
    }
  }
  box.addEventListener("keydown", (e) => {
    if (e.key === "ArrowUp") step(-1);
    else if (e.key === "ArrowDown") step(1);
    else if (e.key === "ArrowLeft") across(-1);
    else if (e.key === "ArrowRight") across(1);
    else return;
    e.preventDefault();
  });

  return {
    el: box, select, step,
    set(next: Lane[], s: Side, whole: boolean, m: typeof match) {
      if (s !== side) shown = new Map();
      lanes = next; side = s; all = whole; match = m; stale = true;
      ask();
    },
  };
}
