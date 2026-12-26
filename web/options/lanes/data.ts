import { danName, type Side } from "../../src/calc/labels.ts";
import type { Play, Result, Skill } from "../../src/calc/player.ts";

export interface Note { play: Play; lit: boolean; /** Place in the lane, 1 is the best */ rank: number }
export interface Lane { skill: Skill; have: number; notes: Note[]; lit: number }

const credited = (p: Play) => p.dan != null && (p.status === "counts" || p.status === "outside");

/** The credited plays of each skill, best first; the lit ones make up the skill's dan (same cut as player.ts) */
export function lanesOf(result: Result, side: Side): Lane[] {
  const plays = result.plays.filter((p) => p.side === side && credited(p)).sort((a, b) => b.dan! - a.dan!);
  return (side === "ln" ? result.ln : result.rice).skills.map((skill) => {
    const list = plays.filter((p) => p.skills.includes(skill.id));
    const top = list.slice(0, 5);
    const cut = top.reduce((a, p) => a + p.dan!, 0) / (top.length || 1) - 5;
    const notes = list.map((play, i): Note => ({ play, rank: i + 1, lit: play.status === "counts" && i < 20 && (i < 4 || play.dan! >= cut) }));
    const main = side === "ln" ? list.length : list.filter((p) => p.skills[0] === skill.id).length;
    return { skill, notes, have: Math.max(skill.have, Math.min(20, main)), lit: notes.filter((n) => n.lit).length };
  });
}

export const hasLn = (r: Result) => r.ln.dan != null || r.plays.some((p) => p.side === "ln" && credited(p));

export const danText = (dan: number, side: Side) => { const d = danName(dan, side); return d.name + d.step; };
export const pct = (v: number) => `${(Math.floor(v * 10000 + 1e-6) / 100).toFixed(2)}%`;
export const rateText = (r: number) => `${(r / 100).toFixed(2)}x`;
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
export function dateText(when: string) {
  const m = /^(\d{4})-(\d\d)-(\d\d)/.exec(when);
  return m ? `${Number(m[3])} ${MONTHS[Number(m[2]) - 1]} ${m[1]}` : "";
}
export const ordinal = (n: number) => {
  const t = n % 100, u = n % 10;
  return n + (t > 10 && t < 14 ? "th" : u === 1 ? "st" : u === 2 ? "nd" : u === 3 ? "rd" : "th");
};
