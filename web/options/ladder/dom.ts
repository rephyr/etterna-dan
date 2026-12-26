type Child = Node | string | null | false | undefined;
type Props = Record<string, string | number | boolean | EventListener | undefined>;

/** Element with attributes, on* listeners and children; strings always become text nodes */
export function h<K extends keyof HTMLElementTagNameMap>(tag: K, props: Props = {}, ...kids: Child[]): HTMLElementTagNameMap[K] {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (v === undefined || v === false) continue;
    if (typeof v === "function") el.addEventListener(k.slice(2), v);
    else el.setAttribute(k, v === true ? "" : String(v));
  }
  el.append(...kids.filter((c): c is Node | string => c != null && c !== false));
  return el;
}

export function s(tag: string, props: Record<string, string | number> = {}, text?: string): SVGElement {
  const el = document.createElementNS("http://www.w3.org/2000/svg", tag);
  for (const [k, v] of Object.entries(props)) el.setAttribute(k, String(v));
  if (text != null) el.textContent = text;
  return el;
}

export function setText(el: Element, text: string) { if (el.textContent !== text) el.textContent = text; }

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
/** "2024-11-23 14:41:43" to "23 Nov 2024", as written, without time zones */
export function day(when: string): string {
  const [y, m, d] = when.slice(0, 10).split("-").map(Number);
  return y && m && d ? `${d} ${MONTHS[m - 1]} ${y}` : "";
}
export const month = (m: number) => MONTHS[m];
export const count = (n: number) => n.toLocaleString("en-US");
export const plays = (n: number) => `${count(n)} ${n === 1 ? "play" : "plays"}`;
