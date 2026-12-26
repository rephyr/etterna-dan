// Small DOM helpers and the dan's written form. Text always goes in as text nodes.
import { danName, type Side } from "../../src/calc/labels.ts";
import type { Play } from "../../src/calc/player.ts";

export type Child = Node | string | null | false | undefined;
type Props = Record<string, string | boolean | number | null | undefined | ((e: Event) => void)>;

export function h<K extends keyof HTMLElementTagNameMap>(tag: K, props?: Props | null, ...children: Child[]): HTMLElementTagNameMap[K] {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(props ?? {})) {
    if (typeof v === "function") el.addEventListener(k, v);
    else if (v != null && v !== false) el.setAttribute(k, v === true ? "" : String(v));
  }
  add(el, ...children);
  return el;
}
export const add = (el: Element, ...children: Child[]) => { for (const c of children) if (c != null && c !== false) el.append(c); };
export const fill = (el: Element, ...children: Child[]) => { el.replaceChildren(); add(el, ...children); };

export function svg(tag: string, props: Record<string, string | number>, text?: string): SVGElement {
  const el = document.createElementNS("http://www.w3.org/2000/svg", tag);
  for (const [k, v] of Object.entries(props)) el.setAttribute(k, String(v));
  if (text != null) el.textContent = text;
  return el;
}

export const pct = (v: number) => `${(v * 100).toFixed(2)}%`;
export const rateText = (rate: number) => `${(rate / 100).toFixed(2)}x`;
export const num = (v: number) => v.toLocaleString("en-US");
export const count = (n: number, one: string, many = `${one}s`) => `${num(n)} ${n === 1 ? one : many}`;
const DATE = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });
export const dateText = (when: string) => {
  const t = Date.parse(when.slice(0, 10));
  return Number.isNaN(t) ? "" : DATE.format(t);
};

/** Gamma− with a real minus sign, as wide as the plus */
export const danText = (dan: number, side: Side) => { const d = danName(dan, side); return d.name + d.step.replaceAll("-", "\u2212"); };
/** The dan in a sentence, in the accent when it is one of yours */
export const danWord = (dan: number, side: Side, accent = false) => h("span", { class: accent ? "dan mine" : "dan" }, danText(dan, side));
/** Name and exact value, for tables */
export const danCell = (dan: number, side: Side) => h("span", { class: "dan-cell" }, h("span", null, danText(dan, side)), h("span", { class: "dim" }, dan.toFixed(2)));

const STEPS = [-0.3, -0.1, 0.1, 0.3, 0.5];
/** The next step up the ladder and how far it is */
export function nextStep(dan: number, side: Side): { name: string; away: number } | null {
  const now = danText(dan, side), level = Math.round(dan);
  for (const s of STEPS) {
    const at = level + s;
    if (at <= dan + 1e-6) continue;
    const name = danText(at + 1e-4, side);
    if (name !== now) return { name, away: Math.max(0.01, Math.ceil((at - dan) * 100 - 1e-6) / 100) };
  }
  return null;
}

/** Plays a skill's average is made of, best first */
export function groupCounted(plays: Play[]): Map<string, Play[]> {
  const out = new Map<string, Play[]>();
  for (const p of plays) {
    if (p.status !== "counts" || p.dan == null) continue;
    for (const id of p.skills) out.set(id, [...(out.get(id) ?? []), p]);
  }
  for (const [id, list] of out) {
    list.sort((a, b) => b.dan! - a.dan!);
    const best = list.slice(0, 20);
    // the calculator leaves out strays more than 5 under the top five
    const cut = best.slice(0, 5).reduce((a, p) => a + p.dan!, 0) / Math.min(5, best.length) - 5;
    while (best.length > 4 && best[best.length - 1].dan! < cut) best.pop();
    out.set(id, best);
  }
  return out;
}
