// A player as they look on the site: picture, flag, and a name in the colour of their dan.
import { countryName } from "./country.ts";
import { h } from "./dom.ts";
import { tint, tintNext } from "./scale.ts";

/** The end of the name takes the next dan's colour: a little for one play worth that much, most of it for ten */
const lean = (over: number) => (over ? Math.min(0.85, 0.25 + over * 0.06) : 0);

/** Colours an element's own `--l --c --h`, and `--l2 --c2 --h2` for where it leans */
export function colour(el: HTMLElement, dan: number | null, over = 0) {
  el.classList.toggle("tinted", dan != null);
  if (dan == null) return;
  tint(el, dan, "rc");
  tintNext(el, dan);
  el.style.setProperty("--lean", lean(over).toFixed(2));
}

export function avatar(name: string, src: string | null | undefined): HTMLElement {
  const box = h("span", { class: "avatar", "aria-hidden": "true" }, h("span", {}, [...name][0]?.toUpperCase() ?? ""));
  if (src?.startsWith("https://")) {
    const img = h("img", { src, alt: "", loading: "lazy", decoding: "async", referrerpolicy: "no-referrer" });
    img.addEventListener("error", () => img.remove());
    box.append(img);
  }
  return box;
}

export function flag(code: string | null | undefined): HTMLElement | null {
  if (!code || !/^[A-Z]{2}$/.test(code)) return null;
  const img = h("img", { class: "flag", src: `${import.meta.env.BASE_URL}flags/${code}.svg`, alt: countryName(code), title: countryName(code), width: 24, height: 16, loading: "lazy" });
  img.addEventListener("error", () => img.remove());
  return img;
}

/** AAA, AAAA and AAAAA in Etterna's own colours */
export const GRADES = [["AAAAA", 0.999935], ["AAAA", 0.99955], ["AAA", 0.997]] as const;
export const gradeOf = (wife: number) => GRADES.find(([, least]) => wife >= least)?.[0] ?? "";
