import type { Actions, Entry } from "../ui/contract.ts";

/** Address of the leaderboard Worker (board/), set when building */
const URL_ = (import.meta.env.VITE_BOARD as string | undefined)?.replace(/\/$/, "");

async function ask<T>(path: string, init?: RequestInit): Promise<T> {
  let r: Response;
  try { r = await fetch(URL_ + path, init); } catch { throw new Error("The leaderboard didn't answer. Try again later."); }
  const body = (await r.json().catch(() => null)) as (T & { error?: string }) | null;
  if (!r.ok || !body) throw new Error(body?.error ?? "The leaderboard has a problem. Try again later.");
  return body;
}

export const board: Actions["board"] = URL_ ? {
  list: () => ask<Entry[]>("/players"),
  join: (name) => ask<Entry>("/players", { method: "POST", body: JSON.stringify({ name }) }),
} : undefined;
