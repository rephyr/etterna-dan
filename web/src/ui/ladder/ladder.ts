// The ladder: the dan by name, the steps filled up to it, and its skills under them.
import { ACC_SKILLS } from "../../calc/clean.ts";
import { danName, PURE, RICE, type Side } from "../../calc/labels.ts";
import type { Skill } from "../../calc/player.ts";
import { SKILL_NAMES } from "../contract.ts";
import { h, setText } from "./dom.ts";
import { danIcon } from "./icon.ts";
import { along, fullName, isJustice, next, tint, topOf } from "./scale.ts";

export type Mode = "start" | "result";
const still = matchMedia("(prefers-reduced-motion: reduce)");

const ACC = Object.fromEntries(ACC_SKILLS.map((id) => [id, true]));
export function createLadder(side: Side, onSkill: (id: string) => void, before: Node[] = [], after: Node[] = []) {
  const steps = topOf(side);
  const names = Array.from({ length: steps }, (_, i) => (side === "ln" ? String(i + 1) : RICE[i]));
  const row = (cls: string) => h("div", { class: `steps ${cls}`, "aria-hidden": "true" }, ...names.map((n, i) => {
    const el = h("div", { class: i >= 10 && side === "rc" ? "step greek" : "step" }, h("span", {}, n));
    tint(el, i + 1, side);
    el.style.setProperty("--i", String(i));
    return el;
  }));
  const base = row("base"), fill = row("fill");
  const badge = h("span", { class: "badge" }), big = h("span", { class: "big" }), value = h("span", {}), away = h("span", { class: "away" });
  const sub = h("span", { class: "sub" }, value, away);
  const label = h("div", { class: "name", "aria-hidden": "true" }, badge, h("div", {}, big, sub));
  const stage = h("div", { class: "stage" }, base, fill);
  const about = h("div", { class: "about" }, ...before, h("div", { class: "says" }, label, h("div", { class: "aside" }, ...after)));
  const skillsBox = h("div", { class: "skills", role: "group", "aria-label": side === "ln" ? "Long note skills" : "Skills" });
  const el = h("div", { class: `ladder ${side}` }, about, stage, skillsBox);

  const usual = side === "ln" ? "LN dan" : "osu!mania dan";
  let word = usual;
  let mode: Mode = "start", dan: number | null = null, shown = 0.5, frame = 0, ends = 0;
  let skills: Skill[] = [];
  let width = 0, low = 0, high = 0, bend = 1;
  const buttons = new Map<string, { el: HTMLButtonElement; dan: HTMLElement; more: HTMLElement }>();

  const heightOf = (i: number) => low + (high - low) * (Math.max(0, Math.min(steps - 1, i)) / (steps - 1)) ** bend;
  /** Height of the steps at a distance from the left edge */
  const heightAt = (x: number) => heightOf(Math.floor((x / Math.max(1, width)) * steps));

  /** Puts the fill, the line and the name at one point on the ladder */
  function put(v: number, done: boolean) {
    shown = v;
    fill.style.clipPath = `inset(0 ${(100 - along(v, side) * 100).toFixed(3)}% 0 0)`;
    // the step it ends in is lit enough for its name to be read on both sides of the end
    const now = Math.min(steps - 1, Math.floor(along(v, side) * steps));
    [...base.children].forEach((c, i) => c.classList.toggle("now", i === now));
    const up = done ? next(v, side) : null;
    const level = String(danName(v, side).level);
    if (badge.dataset.level !== level) { badge.dataset.level = level; badge.replaceChildren(danIcon(v, side)); }
    setText(big, fullName(v, side));
    setText(value, `${word} ${v.toFixed(2)}`);
    setText(away, up ? `${up.away.toFixed(2)} to ${up.name}` : "\u00a0");
    tint(label, v, side);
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
      high = wide ? Math.max(260, Math.min(innerHeight * 0.5, 620)) : 150;
      bend = 1.9;
    } else {
      low = 30;
      high = side === "ln" ? 84 : wide ? Math.max(140, Math.min(190, width * 0.12)) : 118;
      bend = 1;
    }
    el.classList.toggle("tight", width / steps < 62);
    for (const box of [base, fill]) [...box.children].forEach((c, i) => { (c as HTMLElement).style.height = `${heightOf(i)}px`; });
    const has = mode === "result" && dan != null;
    label.hidden = fill.hidden = !has;
    about.hidden = skillsBox.hidden = mode !== "result";
    stage.style.height = `${high}px`;
    if (has) put(ends ? shown : dan!, !ends); // a running move goes on from where it is
  }

  function set(to: { dan: number | null; skills: Skill[]; selected: string; /** What the dan is called, when not the usual */ word?: string }, arrive: boolean) {
    word = to.word ?? usual;
    const was = dan, entering = mode !== "result";
    const selected = to.selected;
    ({ dan, skills } = to);
    mode = "result";
    // an accuracy page has a skill more than the others
    for (const [id, b] of buttons) if (!skills.some((k) => k.id === id)) { b.el.remove(); buttons.delete(id); }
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
      const top = k.id in ACC && isJustice(k.dan);
      b.dan.replaceChildren(...(top ? [danIcon(k.dan!, side, true, PURE), h("span", {}, fullName(k.dan!, side, PURE))] : [k.dan == null ? "no dan" : fullName(k.dan, side)]));
      b.dan.classList.toggle("justice", top);
      b.dan.classList.toggle("nodan", k.dan == null);
      if (k.dan != null) tint(b.el, k.dan, side);
      b.more.replaceChildren(h("span", { class: "num" }, k.dan == null ? "" : k.dan.toFixed(2)), k.have < k.need ? h("span", {}, `${k.have} of ${k.need} plays`) : "");
      b.el.setAttribute("aria-pressed", String(k.id === selected));
    }
    skillsBox.style.setProperty("--n", String(skills.length > 5 ? 4 : skills.length));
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
