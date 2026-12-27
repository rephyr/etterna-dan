// What the app gives a design, and what a design can ask the app to do.
// A design is one function: mount(root, actions) returns update(state).

import type { Day, Play, Result } from "../calc/player.ts";

export interface View {
  name: string;
  /** Names of the profiles found; more than one only when a whole Etterna folder was opened */
  profiles: string[];
  profile: number;
  result: Result;
  days: Day[];
  /** Charts being rated right now in the background; the result updates as they finish */
  progress: { done: number; total: number } | null;
  /** result.unknown is not empty and the Songs folder would let the app rate those charts */
  needsSongs: boolean;
  /** Someone else's shared result: `result.plays` holds only a few of the best plays, `days` is empty, no share or profile controls */
  shared: boolean;
  /** Something the visitor just opened didn't work; the result stays as it was */
  error?: string;
}

export type State =
  | { kind: "start"; error?: string }
  | { kind: "reading"; /** Player being fetched from EtternaOnline */ online?: string }
  /** An Etterna folder with several profiles: the visitor picks one with pickProfile */
  | { kind: "choose"; profiles: { name: string; scores: number; last: string }[] }
  | { kind: "result"; view: View };

export interface Actions {
  /** Fetches a player's scores from EtternaOnline */
  openName(name: string): void;
  /** An Etterna.xml from an <input type=file> */
  openFile(file: File): void;
  /** Pass the drop event's dataTransfer straight on: Etterna.xml, or the Etterna, Save or Songs folder */
  openDrop(data: DataTransfer): void;
  /** Opens the browser's folder picker */
  openFolder(): void;
  pickProfile(index: number): void;
  /** Copies a link to the result; resolves to the link */
  share(): Promise<string>;
  /** Back to the start; removes what this browser remembered */
  forget(): void;
}

export type Mount = (root: HTMLElement, actions: Actions) => (state: State) => void;

export const SKILL_NAMES: Record<string, string> = {
  jack: "Jack", tech: "Tech", speed: "Speed", stamina: "Stamina",
  lnhybrid: "Hybrid", lntechnical: "Technical", lnwalls: "Walls", lnspeed: "Speed",
};

/** One plain sentence on why a play counts as it does */
export function explain(p: Play): string {
  const pct = (v: number) => `${(v * 100).toFixed(2)}%`;
  switch (p.status) {
    case "counts": return "Counts toward your dan.";
    case "outside": return "Credited, but 20 better plays already fill its skill.";
    case "repeat": return "You have a better play on this chart, and each chart counts once.";
    case "low": return `${pct(p.osu)} is too far under the ${pct(p.bar!)} pass line.`;
    case "failed": return "Failed, so it doesn't count.";
    case "unfinished": return "Not played to the end.";
    case "invalid": return "Etterna marked this score as not valid.";
    case "vibro": return "This chart can be vibrated at this rate, so it doesn't count.";
    case "rate": return "Only rates from 0.7x to 2.0x are rated.";
    case "unrated": return "The calculator gives this chart no dan.";
    case "unknown": return "The site doesn't know this chart. If you have it, add your Songs folder to rate it.";
  }
}
