import { danName, type Side } from "../../src/calc/labels.ts";

type Child = Node | string | null | undefined | false;

/** el("p.note", "text", node); text always goes in as text */
export function el<K extends keyof HTMLElementTagNameMap>(spec: K | `${K}.${string}`, ...children: Child[]): HTMLElementTagNameMap[K] {
  const [tag, ...classes] = spec.split(".");
  const node = document.createElement(tag) as HTMLElementTagNameMap[K];
  if (classes.length) node.className = classes.join(" ");
  node.append(...children.filter((c): c is Node | string => !!c));
  return node;
}

export function button(text: string, cls: string, click: () => void) {
  const b = el("button", text);
  b.type = "button";
  b.className = cls;
  b.addEventListener("click", click);
  return b;
}

export function dan(value: number, side: Side, cls = "") {
  const d = danName(value, side);
  const node = el("span", d.name);
  node.className = `dan ${cls}`;
  if (d.step) node.append(el("span.step", d.step));
  return node;
}

/** A row of buttons where one is chosen */
export function choice(label: string, options: [string, string][], pick: (id: string) => void) {
  const node = el("div.choice");
  node.setAttribute("role", "group");
  node.setAttribute("aria-label", label);
  const all = options.map(([id, text]) => {
    const b = button(text, "", () => pick(id));
    b.dataset.id = id;
    node.append(b);
    return b;
  });
  return { node, set: (id: string) => { for (const b of all) b.setAttribute("aria-pressed", String(b.dataset.id === id)); } };
}

/** Calls draw with a context in CSS pixels, now and whenever the size changes */
export function canvas(box: HTMLElement, draw: (c: CanvasRenderingContext2D, w: number, h: number) => void) {
  const node = el("canvas");
  box.append(node);
  const c = node.getContext("2d")!;
  let frame = 0;
  const paint = () => {
    frame = 0;
    const w = box.clientWidth, h = box.clientHeight, r = Math.min(2, devicePixelRatio || 1);
    if (!w || !h) return;
    if (node.width !== Math.round(w * r) || node.height !== Math.round(h * r)) { node.width = Math.round(w * r); node.height = Math.round(h * r); }
    c.setTransform(r, 0, 0, r, 0, 0);
    c.clearRect(0, 0, w, h);
    draw(c, w, h);
  };
  const ask = () => { frame ||= requestAnimationFrame(paint); };
  new ResizeObserver(ask).observe(box);
  Promise.all([document.fonts.load('16px "Jersey 10"'), document.fonts.load('13px "Onest"')]).then(ask, ask);
  return ask;
}
export const still = matchMedia("(prefers-reduced-motion: reduce)");
export const COLOR = {
  text: "#f4e8f4", muted: "#ac9cb9", line: "#2b2036", faint: "#1b1424", ice: "#8be9ff",
  lit: ["#ff4f9e", "#bd93ff", "#bd93ff", "#ff4f9e"], top: ["#ff9cca", "#e0ccff", "#e0ccff", "#ff9cca"], dim: ["#742e54", "#54407a", "#54407a", "#742e54"],
};
