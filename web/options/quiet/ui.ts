import "./fonts/font.css";
import "./style.css";
import type { Mount, State } from "../../src/ui/contract.ts";
import { fill, h } from "./dom.ts";
import { startPage } from "./start.ts";
import { resultPage } from "./result.ts";

export const mount: Mount = (root, actions) => {
  const page = h("div", { class: "page" });
  const drop = h("div", { class: "drop", "aria-hidden": "true" }, h("p", null, "Let go to open it"));
  root.replaceChildren(page, drop);

  // Files can be dropped anywhere, in every state but reading
  let kind: State["kind"] | null = null, depth = 0;
  const files = (e: DragEvent) => kind !== "reading" && !!e.dataTransfer?.types.includes("Files");
  const over = (on: boolean) => { if (!on) depth = 0; drop.classList.toggle("on", on); };
  window.addEventListener("dragenter", (e) => { if (files(e)) { e.preventDefault(); depth++; over(true); } });
  window.addEventListener("dragleave", (e) => { if (files(e) && --depth <= 0) over(false); });
  window.addEventListener("dragover", (e) => { if (files(e)) { e.preventDefault(); e.dataTransfer!.dropEffect = "copy"; } });
  window.addEventListener("drop", (e) => { if (!files(e)) return; e.preventDefault(); over(false); actions.openDrop(e.dataTransfer!); });

  let update: ((s: State) => void) | null = null;
  return (state) => {
    if (state.kind !== kind) {
      const first = kind == null;
      kind = state.kind;
      over(false);
      if (kind === "start") update = startPage(page, actions);
      else if (kind === "result") update = resultPage(page, actions);
      else {
        fill(page, h("main", { class: "reading", role: "status" }, h("h1", { tabindex: "-1" }, "Reading your scores"), h("div", { class: "reading-line" })));
        update = null;
      }
      update?.(state);
      if (!first) {
        scrollTo(0, 0);
        page.querySelector("h1")?.focus({ preventScroll: true });
      }
    } else update?.(state);
  };
};
