// How the accuracy leaderboard works, in full. The numbers come from the calculation itself, so they are always the ones in use.
import { ASKED, pureOf, spreadOf, worthOf } from "../../calc/clean.ts";
import { PURE } from "../../calc/labels.ts";
import { h } from "./dom.ts";
import { GRADES } from "./person.ts";
import { fullName } from "./scale.ts";

const LONG = 1500, EXAMPLE = 0.9994;
const ROWS = [0.99, 0.995, 0.997, 0.998, 0.9985, 0.999, 0.9994, 0.99955, 0.9997, 0.9998, 0.9999, 0.999935];
const LENGTHS = [100, 250, 500, 1000, 2000];
const pct = (v: number) => `${+(v * 100).toFixed(4)}%`;
const adds = (wife: number, notes = LONG) => worthOf(0, wife, notes);
const signed = (v: number) => (v < 0 ? "−" : "+") + Math.abs(v).toFixed(1);
const pure = (wife: number, notes = LONG) => { const v = pureOf(wife, notes); return v <= 0 ? "0" : `${fullName(v, "rc", PURE)} ${v.toFixed(1)}`; };

const table = (caption: string, head: string[], rows: string[][]) => h("table", {}, h("caption", {}, caption),
  h("thead", {}, h("tr", {}, ...head.map((t) => h("th", { scope: "col" }, t)))),
  h("tbody", {}, ...rows.map(([first, ...rest]) => h("tr", {}, h("th", { scope: "row" }, first), ...rest.map((t) => h("td", {}, t))))));
const part = (name: string, ...body: (string | Node)[]) => h("div", {}, h("h3", {}, name), ...body.map((b) => (typeof b === "string" ? h("p", {}, b) : b)));

export function accuracyDoc(): HTMLElement {
  const grade = (wife: number) => GRADES.find(([, least]) => least === wife)?.[0];
  return h("section", { class: "doc", id: "accuracy", "aria-labelledby": "accuracy-h" },
    h("h2", { id: "accuracy-h" }, "Accuracy leaderboard"),
    part("Which scores are used",
      `Your most accurate EtternaOnline scores from ${pct(ASKED)} up, and the accurate ones among your best 1,000 or so. osu! and Quaver plays aren't used, because they don't have Etterna's accuracy.`,
      "The chart has to be one this site knows, at a rate from 0.7x to 2.0x. Failed and invalid scores, long note charts and charts that can be vibrated don't count."),
    part("Accuracy as hit spread",
      "Etterna's accuracy is first turned into a hit spread: how far from the beat your hits usually are, in milliseconds. The closer you get to 100%, the smaller the steps in accuracy, but the spread keeps showing the difference: 99.85% is " + spreadOf(0.9985).toFixed(1) + " ms and 99.94% is " + spreadOf(0.9994).toFixed(1) + " ms.",
      "It is worked out from the accuracy alone, so misses make it wider. It isn't the UR in the list of plays."),
    part("What a run is worth",
      "The chart's dan plus what the accuracy adds. The accuracy part is exponential: each ms tighter is worth 31% more than the ms before it, and there is no upper limit.",
      `For example, ${pct(EXAMPLE)} on a long chart rated 8 is worth 8 + ${adds(EXAMPLE).toFixed(1)} = ${(8 + adds(EXAMPLE)).toFixed(1)}.`,
      table(`Hit spread in ms and worth, on a chart with ${LONG.toLocaleString("en")} notes`, ["Accuracy", "ms", "Adds", "Pure acc"],
        ROWS.map((w) => [pct(w) + (grade(w) ? ` ${grade(w)}` : ""), spreadOf(w).toFixed(1), signed(adds(w)), pure(w)]))),
    part("Under a AAA",
      "There is no cutoff at 99.7%. A run just under it loses almost nothing, and the loss grows exponentially from there. A run that ends up at 0 or less doesn't count."),
    part("Short charts",
      "It is easier to be very accurate for a few notes, so what the accuracy adds shrinks on short charts. It goes note by note, with no minimum length.",
      table("A AAAA on charts of different lengths", ["Notes", "Adds", "Pure acc"], LENGTHS.map((n) => [n.toLocaleString("en"), signed(adds(0.99955, n)), pure(0.99955, n)]))),
    part("Skillsets",
      "They are Etterna's own. Jack charts count in JackSpeed, Chordjack and Stamina. All other charts count in Stream, Jumpstream, Handstream, Technical and Stamina. This site's calculator decides which charts are jacks, because Etterna gives chordjack charts a high Technical too.",
      "A run gives its full worth to the skillset the chart has most of, and a share to the others. If a chart has 22 Jumpstream and 11 Stream, a run worth 12 counts as 12 in Jumpstream and 6 in Stream."),
    part("Pure acc",
      "Only the accuracy and the length count here, so an easy chart is worth as much as a hard one. It has a gentler curve of its own: each ms tighter is worth 10% more than the ms before it.",
      "On a long chart a AAA is about 4 and a AAAA about Beta. Above Kappa there is one more tier, Justice, which takes 20 runs around AAAAA. It is named after the player who has them."),
    part("UR and ms on the leaderboard",
      "The average spread of the hits in the runs in your pure acc, measured from their EtternaOnline replays, without misses. UR is ten times the ms. It is only shown and doesn't change the dan. New replays are measured a few at a time, so it can take some minutes."),
    part("The accuracy dan",
      "Each skill is the average of your 20 best runs in it. Every play counts, so the same chart can be in there more than once, at different rates. With fewer than 20 it is the average of what is there, and it takes 4 to have a dan.",
      "The accuracy dan is the average of all eight skills: the seven skillsets and pure acc. A skill with fewer than 4 runs is 0."),
    part("Where the numbers come from",
      "The 31% curve was fitted on 9,500 runs of 15 players: how much easier a chart has to be before the same player hits it that tight. Those runs go down to about 6.5 ms, and tighter than that the curve just continues.",
      "The penalty under a AAA and the pure acc scale were set by feel."));
}
