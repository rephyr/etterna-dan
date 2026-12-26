// The ladder: steps across the full width, filled to a dan, with the skills hung under it.
import { RICE, type Side } from "../../src/calc/labels.ts";
import type { Skill } from "../../src/calc/player.ts";
import { SKILL_NAMES } from "../../src/ui/contract.ts";
import { h, s, setText } from "./dom.ts";
import { along, fullName, next, tint, topOf } from "./scale.ts";

export type Mode = "start" | "result";
const still = matchMedia("(prefers-reduced-motion: reduce)");

export function createLadder(side: Side, onSkill: (id: string) => void) {
  const steps = topOf(side);
  const names = Array.from({ length: steps }, (_, i) => (side === "ln" ? String(i + 1) : RICE[i]));
  const row = (cls: string) => h("div", { class: `steps ${cls}`, "aria-hidden": "true" }, ...names.map((n, i) => {
    const el = h("div", { class: i >= 10 && side === "rc" ? "step greek" : "step" }, h("span", {}, n));
    tint(el, i + 1, side);
    el.style.setProperty("--i", String(i));
    return el;
  }));
  const base = row("base"), fill = row("fill");
  const needle = h("div", { class: "needle", "aria-hidden": "true" });
  const big = h("span", { class: "big" }), value = h("span", {}), away = h("span", { class: "away" });
  const sub = h("span", { class: "sub" }, value, away);
  const label = h("div", { class: "name", "aria-hidden": "true" }, big, sub);
  const stage = h("div", { class: "stage" }, base, fill, needle, label);
  const leads = s("svg", { class: "leads", "aria-hidden": "true" });
  const skillsBox = h("div", { class: "skills", role: "group", "aria-label": side === "ln" ? "Long note skills" : "Skills" });
  const el = h("div", { class: `ladder ${side}` }, stage, leads, skillsBox);

  let mode: Mode = "start", dan: number | null = null, shown = 0.5, frame = 0, ends = 0, selected = "";
  let skills: Skill[] = [];
  let width = 0, low = 0, high = 0, bend = 1;
  const buttons = new Map<string, { el: HTMLButtonElement; dan: HTMLElement; more: HTMLElement }>();

  const heightOf = (i: number) => low + (high - low) * (Math.max(0, Math.min(steps - 1, i)) / (steps - 1)) ** bend;
  /** Height of the steps at a distance from the left edge */
  const heightAt = (x: number) => heightOf(Math.floor((x / Math.max(1, width)) * steps));

  /** Puts the fill, the line and the name at one point on the ladder */
  function put(v: number, done: boolean) {
    shown = v;
    const x = along(v, side) * width;
    fill.style.clipPath = `inset(0 ${(100 - along(v, side) * 100).toFixed(3)}% 0 0)`;
    const up = done ? next(v, side) : null;
    setText(big, fullName(v, side));
    setText(value, `${side === "ln" ? "LN dan" : "osu!mania dan"} ${v.toFixed(2)}`);
    setText(away, up ? `${up.away.toFixed(2)} to ${up.name}` : "\u00a0");
    tint(label, v, side);
    const w = label.offsetWidth;
    const left = Math.max(0, Math.min(width - w, x - w / 2));
    const y = heightAt(left + w - 1) + 18;
    label.style.transform = `translate(${left}px, ${-y}px)`;
    // near an end the narrower line slides toward the point instead of staying centred
    for (const part of [big, sub]) {
      const room = (w - part.offsetWidth) / 2;
      part.style.transform = `translateX(${Math.max(-room, Math.min(room, x - left - w / 2))}px)`;
    }
    // ends on top of the step, so it never crosses the step's name
    const top = heightAt(Math.min(x, width - 1));
    needle.style.height = `${Math.max(0, y - 6 - top)}px`;
    needle.style.transform = `translate(${Math.min(x, width - 1) - 1}px, ${-top}px)`;
  }

  function go(to: number, ms: number) {
    cancelAnimationFrame(frame);
    ends = 0;
    if (still.matches || document.hidden) return put(to, true);
    ends = performance.now() + ms;
    const from = shown;
    let t0 = 0;
    const tick = (now: number) => {
      t0 ||= now;
      const t = Math.min(1, (now - t0) / ms);
      if (t === 1) { ends = 0; return put(to, true); }
      put(from + (to - from) * (1 - (1 - t) ** 4), false);
      frame = requestAnimationFrame(tick);
    };
    put(from, false);
    frame = requestAnimationFrame(tick);
  }

  function layout() {
    width = stage.clientWidth;
    if (!width) return;
    const wide = width >= 900;
    if (mode === "start") {
      low = wide ? 52 : 34;
      high = wide ? Math.max(320, Math.min(innerHeight * 0.66, 900)) : 170;
      bend = 1.9;
    } else {
      const small = side === "ln" ? 0.6 : 1;
      low = wide ? 46 : 30;
      high = Math.max(low + 40, (wide ? Math.max(180, Math.min(300, width * 0.13)) : 118) * small);
      bend = 1;
    }
    el.classList.toggle("tight", width / steps < 62);
    for (const box of [base, fill]) [...box.children].forEach((c, i) => { (c as HTMLElement).style.height = `${heightOf(i)}px`; });
    const has = mode === "result" && dan != null;
    label.hidden = needle.hidden = fill.hidden = !has;
    if (has && !big.textContent) { setText(big, fullName(dan!, side)); setText(value, dan!.toFixed(2)); setText(away, "\u00a0"); } // so its height is known
    stage.style.height = `${high + (has ? label.offsetHeight + 18 : 0)}px`;
    if (has) put(ends ? shown : dan!, !ends); // a running move goes on from where it is
    hang();
  }

  /** Hangs each skill as near its own point as the others allow, with a line up to that point */
  function hang() {
    leads.replaceChildren();
    skillsBox.hidden = mode !== "result";
    leads.style.display = mode === "result" && skills.some((k) => k.dan != null) ? "" : "none";
    if (mode !== "result" || !skills.length) return;
    const four = width < 960; // no room to hang freely: four equal columns
    el.classList.toggle("four", four);
    const gap = four ? 0 : 28;
    const items = skills.map((k) => {
      const b = buttons.get(k.id)!;
      b.el.style.width = four ? `${width / skills.length}px` : "";
      return { k, b, w: b.el.offsetWidth, x: k.dan == null ? -1 : along(k.dan, side) * width };
    }).sort((a, b) => a.x - b.x);
    type Group = { items: typeof items; w: number; left: number };
    const groups: Group[] = [];
    const settle = (g: Group) => {
      let at = 0, sum = 0;
      for (const it of g.items) { sum += Math.max(0, it.x - it.w / 2) - at; at += it.w + gap; }
      g.w = at - gap;
      g.left = Math.max(0, Math.min(width - g.w, sum / g.items.length));
    };
    for (const it of items) {
      let g: Group = { items: [it], w: it.w, left: 0 };
      settle(g);
      while (groups.length && groups[groups.length - 1].left + groups[groups.length - 1].w + gap > g.left) {
        g = { items: [...groups.pop()!.items, ...g.items], w: 0, left: 0 };
        settle(g);
      }
      groups.push(g);
    }
    const H = four ? 40 : 56;
    leads.setAttribute("width", String(width));
    leads.setAttribute("height", String(H));
    for (const g of groups) {
      let left = g.left;
      for (const it of g.items) {
        it.b.el.style.transform = `translateX(${left}px)`;
        if (it.k.dan != null) {
          const to = left + (four ? it.w / 2 : 22);
          const line = s("path", { d: `M${it.x} 5C${it.x} ${H * 0.7} ${to} ${H * 0.3} ${to} ${H}`, class: it.k.id === selected ? "on" : "" });
          tint(line, it.k.dan, side);
          const dot = s("circle", { cx: it.x, cy: 5, r: it.k.id === selected ? 5 : 3.5 });
          tint(dot, it.k.dan, side);
          leads.append(line, dot);
        }
        left += it.w + gap;
      }
    }
  }

  function set(to: { dan: number | null; skills: Skill[]; selected: string }, arrive: boolean) {
    const was = dan, entering = mode !== "result";
    ({ dan, skills, selected } = to);
    mode = "result";
    for (const k of skills) {
      let b = buttons.get(k.id);
      if (!b) {
        const name = h("span", { class: "dan" }), more = h("span", { class: "more" });
        const button = h("button", { class: "skill", type: "button", onclick: () => onSkill(k.id) },
          h("span", { class: "who" }, SKILL_NAMES[k.id] ?? k.id), name, more);
        b = { el: button, dan: name, more };
        buttons.set(k.id, b);
        skillsBox.append(button);
      }
      setText(b.dan, k.dan == null ? "no dan" : fullName(k.dan, side));
      b.dan.classList.toggle("nodan", k.dan == null);
      if (k.dan != null) tint(b.el, k.dan, side);
      b.more.replaceChildren(h("span", { class: "num" }, k.dan == null ? "" : k.dan.toFixed(2)), h("span", {}, `${k.have} of ${k.need}`, h("span", { class: "unit" }, " plays")));
      b.el.setAttribute("aria-pressed", String(k.id === selected));
    }
    skillsBox.classList.toggle("choosing", skills.some((k) => k.id === selected));
    const from = shown;
    if (dan == null) { cancelAnimationFrame(frame); ends = 0; }
    layout();
    if (dan == null) return;
    if (arrive) { shown = 0.5; go(dan, 1700); }
    else if (!entering && was != null && was !== dan) { shown = from; go(dan, Math.max(500, ends - performance.now())); }
  }

  function empty() {
    cancelAnimationFrame(frame);
    ends = 0;
    mode = "start"; dan = null; skills = []; shown = 0.5;
    layout();
  }

  return { el, set, empty, layout, heightAt };
}
