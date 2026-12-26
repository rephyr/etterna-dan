import type { Actions, State } from "../../src/ui/contract.ts";
import { fill, h, svg } from "./dom.ts";
import { RICE } from "../../src/calc/labels.ts";

/** The two buttons, where the file is, and that it stays here. Also used under a friend's result. */
export function picker(actions: Actions): HTMLElement {
  const input = h("input", { type: "file", accept: ".xml,text/xml", hidden: true, change: () => {
    const file = input.files?.[0];
    input.value = "";
    if (file) actions.openFile(file);
  } });
  return h("div", { class: "picker" },
    h("div", { class: "buttons" },
      h("button", { type: "button", class: "button main", click: () => input.click() }, "Choose Etterna.xml"),
      h("button", { type: "button", class: "button", click: () => actions.openFolder() }, "Choose the Etterna folder"), input),
    h("p", null, "Etterna.xml is inside your Etterna folder, at ", h("span", { class: "path" }, "Save/", h("wbr"), "LocalProfiles/", h("wbr"), "00000000/", h("wbr"), "Etterna.xml"), "."),
    h("p", null, "Your files are read in this browser. Nothing is uploaded."));
}

export function howItWorks(): HTMLElement {
  const row = (term: string, ...text: (string | Node)[]) => h("div", null, h("dt", null, term), h("dd", null, ...text));
  return h("section", { class: "how", "aria-labelledby": "how-title" },
    h("h2", { id: "how-title" }, "How it works"),
    h("dl", null,
      row("Dans", "They run from 1 to 10, then Alpha (11) to Kappa (20). Each has five steps: \u2212\u2212, \u2212, plain, + and ++. The number beside a dan is its exact value, so 12.85 is Gamma\u2212."),
      row("Charts", "Every chart is rated at the rate you played it, with ", h("a", { href: "https://mania-tracker.com", rel: "noreferrer" }, "Mania Tracker"), "\u2019s open source dan calculator."),
      row("Accuracy", "Your hits are converted to osu! accuracy at OD 8. 96% is a pass and is worth the chart\u2019s dan. Well above that is worth more, a little below is worth less."),
      row("Your dan", "Each skill is the average of your 20 best charts, and needs 4 before it gets a dan. Your dan is the average of the skills."),
      row("Long notes", "They have their own dan, LN 1 to 17. Etterna doesn\u2019t record releases, so it is rougher.")));
}

export function startPage(page: HTMLElement, actions: Actions) {
  const error = h("p", { class: "error", role: "alert" });
  fill(page,
    h("header", { class: "top" }, h("span", { class: "site" }, "Etterna Dan")),
    h("main", { class: "start" },
      h("h1", { tabindex: "-1" }, "See your osu!mania dan from your Etterna scores"),
      h("div", { class: "start-do" },
        error,
        h("p", { class: "lead" }, "Drop your Etterna folder or Etterna.xml anywhere on this page, or choose it here."),
        h("p", { class: "touch" }, "Your scores are on the computer you play Etterna on, so open this page there."),
        picker(actions)),
      h("div", { class: "ladder" }, h("p", { id: "ladder" }, "The dans, lowest first"), h("ol", { "aria-labelledby": "ladder" }, ...RICE.map((n) => h("li", null, n))))),
    howItWorks());
  return (state: State) => {
    if (state.kind !== "start") return;
    fill(error, state.error && icon(), state.error);
    error.hidden = !state.error;
  };
}
function icon() {
  const s = svg("svg", { viewBox: "0 0 20 20", class: "icon", "aria-hidden": "true" });
  s.append(svg("path", { d: "M10 3 18 17H2Z M10 8v4 M10 14.4v.1" }));
  return s;
}
