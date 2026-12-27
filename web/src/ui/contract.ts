// What the app gives a design, and what a design can ask the app to do.
// A design is one function: mount(root, actions) returns update(state).

import type { Day, Play, Result } from "../calc/player.ts";

/** A player with both games can look at them together or one at a time */
export type Shown = "both" | "etterna" | "osu";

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
  /** The scores are from osu! */
  osu?: boolean;
  /** Set when the player has both games: which one `result` is of, and the dan of each choice */
  games?: { osuName: string; show: Shown; dans: Record<Shown, number | null> };
  /** The EtternaOnline name the scores came from */
  online?: string;
  /** Something the visitor just opened didn't work; the result stays as it was */
  error?: string;
}

export type State =
  | { kind: "start"; error?: string }
  | { kind: "reading"; /** Player being fetched, and from where */ online?: string; from?: "EtternaOnline" | "osu!" | "EtternaOnline and osu!" }
  /** An Etterna folder with several profiles: the visitor picks one with pickProfile */
  | { kind: "choose"; profiles: { name: string; scores: number; last: string }[] }
  | { kind: "result"; view: View };

/** A player on the leaderboard */
export interface Entry {
  name: string;
  /** Two-letter code from EtternaOnline or osu! */
  country: string | null;
  /** Null while an osu! player's charts are being rated */
  dan: number | null;
  /** On the board with an osu! name alone: everything here is from osu! */
  only?: "osu";
  /** Jack, tech, speed, stamina */
  skills: (number | null)[];
  /** Scores the dan is made from, and how many of them are on charts the site doesn't know */
  scores: number;
  unknown: number;
  /** When it was worked out, in ms */
  at: number;
  /** The connected osu! account; `waiting` while its charts are being rated */
  osu?: { name: string; dan: number | null; skills?: (number | null)[]; waiting?: boolean };
  /** From the plays of both games together; `dan` and `skills` above are Etterna's */
  both?: { dan: number | null; skills: (number | null)[] };
}

/** A player's own row on the leaderboard. Logging in is with osu!, or with a code in the EtternaOnline bio. */
export interface Connect {
  /** The names this browser is logged in as */
  account(): { osu: string | null; etterna: string | null };
  /** Leaves the page for osu!'s login, which comes back to it */
  login(): void;
  logout(): void;
  /** What to put in the EtternaOnline bio */
  code(name: string): Promise<{ name: string; code: string }>;
  /** Looks for the code in the bio, and logs in */
  check(name: string): Promise<void>;
  /** Adds or updates the player's row; "both" makes it one row for both games */
  join(games: Shown): Promise<Entry>;
  /** Takes the two games apart */
  undo(): Promise<void>;
  leave(): Promise<void>;
}

export interface Actions {
  /** Whether scores can come from files on the visitor's computer; off for now, scores are only fetched by name */
  files: boolean;
  /** The leaderboard; missing when the site is built without one */
  board?: { list(): Promise<Entry[]>; /** Works out a row that is already there again */ renew(name: string, game: "etterna" | "osu"): Promise<Entry>; /** Whether osu! players can be on it */ osu: boolean; connect?: Connect };
  /** Fetches a player's scores from EtternaOnline */
  openName(name: string): void;
  /** Fetches a player's best 200 plays from osu!; missing when the site is built without its server */
  openOsu?(name: string): void;
  /** Both of a player's accounts, as one result */
  openBoth?(name: string, osuName: string): void;
  /** Adds a player's osu! plays to the Etterna result on the page; rejects with what went wrong */
  addOsu?(name: string): Promise<void>;
  removeOsu?(): void;
  /** The other way round: adds Etterna scores to the osu! result on the page */
  addEtterna?(name: string): Promise<void>;
  showGame?(show: Shown): void;
  /** An Etterna.xml from an <input type=file> */
  openFile(file: File): void;
  /** osu!stable's scores.db and osu!.db, chosen together */
  openOsuFiles?(files: File[]): void;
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
    case "invalid": return p.score.osu ? "Played with a mod that changes the chart or the timing." : "Etterna marked this score as not valid.";
    case "vibro": return "This chart can be vibrated at this rate, so it doesn't count.";
    case "rate": return "Only rates from 0.7x to 2.0x are rated.";
    case "unrated": return "The calculator gives this chart no dan.";
    case "unknown": return p.score.osu ? "This chart isn't rated yet, or couldn't be downloaded." : "The site doesn't know this chart.";
  }
}
