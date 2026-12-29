// What the app gives a design, and what a design can ask the app to do.
// A design is one function: mount(root, actions) returns update(state).

import type { OwnPlay } from "../osu/scores.ts";
import type { Clean } from "../calc/clean.ts";
import type { Day, Play, Result } from "../calc/player.ts";

export type Game = "etterna" | "osu" | "quaver";
/** A player with several games can look at them together ("both", also for three) or one at a time */
export type Shown = "both" | Game;
export const GAMES: Record<Game, string> = { etterna: "Etterna", osu: "osu!", quaver: "Quaver" };
/** Names of a player in one or more games */
export type Names = Partial<Record<Game, string>>;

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
  /** Picture and country from the first of the games that has them */
  avatar?: string | null;
  country?: string | null;
  /** The names the scores were fetched by; empty when they are from files */
  names?: Names;
  /** Set when the player has several games here: which one `result` is of, and the dan of each choice */
  games?: { show: Shown; dans: Partial<Record<Shown, number | null>> };
  /** Plays from scores.db: used, left out because they aren't 4K, left out because osu!.db lacks the chart, and on charts only the osu! folder can rate */
  osuFiles?: { used: number; keys: number; gone: number; unrated: number; /** Ranked and loved maps whose plays can go on the leaderboard, once osu! has confirmed them; empty while charts are being rated */ maps: number[]; /** The best plays on unranked maps, for the leaderboard too */ own: OwnPlay[]; /** Remembered from before the site kept which charts are ranked: the files have to be opened again for the leaderboard */ old?: boolean };
  /** Something the visitor just opened didn't work; the result stays as it was */
  error?: string;
}

export type State =
  | { kind: "start"; error?: string }
  | { kind: "reading"; /** Player being fetched, and from where */ online?: string; from?: string }
  /** An Etterna folder with several profiles: the visitor picks one with pickProfile */
  | { kind: "choose"; profiles: { name: string; scores: number; last: string }[] }
  | { kind: "result"; view: View };

/** A player on the leaderboard */
export interface Entry {
  name: string;
  /** Two-letter code from EtternaOnline or osu! */
  country: string | null;
  /** Address of the picture on EtternaOnline or osu! */
  avatar?: string | null;
  /** Null while an osu! player's charts are being rated */
  dan: number | null;
  /** How many of the plays behind the dan are worth a higher one */
  over?: number;
  /** On the board with an osu! name alone: everything here is from osu! */
  only?: "osu";
  /** Jack, tech, speed, stamina */
  skills: (number | null)[];
  /** From the AAAs on EtternaOnline; missing for osu! players and for rows from before it was there */
  acc?: Clean;
  /** Scores the dan is made from, and how many of them are on charts the site doesn't know */
  scores: number;
  unknown: number;
  /** When it was worked out, in ms */
  at: number;
  /** The connected osu! account; `waiting` while its charts are being rated */
  osu?: { name: string; dan: number | null; over?: number; skills?: (number | null)[]; waiting?: boolean; /** Plays behind the osu! dan that osu! can't confirm: unranked maps, from the player's scores.db */ own?: number };
  /** From the plays of both games together; `dan` and `skills` above are Etterna's */
  both?: { dan: number | null; over?: number; skills: (number | null)[] };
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
  /** Has osu! confirm the player's scores on these maps, for the leaderboard, and adds the ones on unranked maps as they are; resolves to how many were taken and about how long it takes */
  plays(maps: number[], own: OwnPlay[]): Promise<{ maps: number; own: number; minutes: number }>;
  /** Takes the two games apart */
  undo(): Promise<void>;
  leave(): Promise<void>;
}

export interface Actions {
  /** Whether scores can come from files on the visitor's computer */
  files: boolean;
  /** The leaderboard; missing when the site is built without one */
  board?: { list(): Promise<Entry[]>; /** Works out a row that is already there again */ renew(name: string, game: "etterna" | "osu"): Promise<Entry>; /** Whether osu! players can be on it */ osu: boolean; connect?: Connect };
  /** The games scores can be fetched from; osu! and Quaver need the site's server */
  games: Game[];
  /** Fetches a player's scores by name, from one game or several as one result */
  openNames(names: Names): void;
  /** Adds another game to the result on the page; rejects with what went wrong */
  add(game: Game, name: string): Promise<void>;
  remove(game: Game): void;
  showGame?(show: Shown): void;
  /** The accuracy dan of the player on the page, from their Etterna scores */
  accuracy(): Promise<Result>;
  /** Spread of the hits of one EtternaOnline score in ms, from its replay */
  spread(id: number): Promise<number | null>;
  /** An Etterna.xml from an <input type=file> */
  openFile(file: File): void;
  /** osu!stable's scores.db and osu!.db, chosen together */
  openOsuFiles?(files: File[]): void;
  /** Pass the drop event's dataTransfer straight on: Etterna.xml, or the Etterna, Save or Songs folder */
  openDrop(data: DataTransfer): void;
  /** Opens the browser's folder picker */
  openFolder(osu?: boolean): void;
  pickProfile(index: number): void;
  /** Copies a link to the result; resolves to the link */
  share(): Promise<string>;
  /** Back to the start; removes what this browser remembered */
  forget(): void;
}

export type Mount = (root: HTMLElement, actions: Actions) => (state: State) => void;

export const SKILL_NAMES: Record<string, string> = {
  jack: "Jack", tech: "Tech", speed: "Speed", stamina: "Stamina", pure: "Pure acc",
  stream: "Stream", jumpstream: "Jumpstream", handstream: "Handstream", stam: "Stamina", jackspeed: "JackSpeed", chordjack: "Chordjack", technical: "Technical",
  lnhybrid: "Hybrid", lntechnical: "Technical", lnwalls: "Walls", lnspeed: "Speed",
};

/** One plain sentence on why a play counts as it does */
export function explain(p: Play): string {
  const pct = (v: number) => `${(v * 100).toFixed(2)}%`;
  switch (p.status) {
    case "counts": return "Counts toward your dan.";
    case "outside": return "Credited, but 20 better plays already fill its skill.";
    case "repeat": return "You have a better play on this chart, and each chart counts once.";
    case "low":
      if (p.bar == null) return `${pct(p.score.wife)} is too far under a AAA (99.70%) to count toward accuracy.`;
      if (p.osu > p.bar - 0.05) return "Part of this chart can be vibrated, and without those notes the accuracy is too low.";
      return `${pct(p.osu)} is too far under the ${pct(p.bar)} pass line.`;
    case "failed": return "Failed, so it doesn't count.";
    case "unfinished": return "Not played to the end.";
    case "invalid": return p.score.osu ? "Played with a mod that changes the chart or the timing." : "Etterna marked this score as not valid.";
    case "vibro": return "This chart can be vibrated at this rate, so it doesn't count.";
    case "rate": return "Only rates from 0.7x to 2.0x are rated.";
    case "unrated": return "The calculator gives this chart no dan.";
    case "unknown": return p.score.osu ? "This chart isn't rated yet, or couldn't be downloaded." : "The site doesn't know this chart.";
  }
}
