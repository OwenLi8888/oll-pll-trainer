import { isMove, type TimedMove } from "./moves";

/* Moves typed or pasted by hand. A move can carry the second it started at: R@1.25 */

export type Entry = { moves: TimedMove[]; estimated: boolean };
const LENGTH_MS = 200; // how long a turn lasts when only its start is known

/** Reads notation with comments, brackets and times. Moves without a time are spread between the others. */
export function parseEntry(text: string, totalMs: number): Entry {
  const tokens = text
    .replace(/\/\/.*$/gm, " ")
    .replace(/[‘’ʹ′`]/g, "'")
    .replace(/[()[\]]/g, " ")
    .split(/\s+/)
    .filter(Boolean);
  if (!tokens.length) throw new Error("Type the moves first.");
  const parsed = tokens.map((token) => {
    const [move, time, ...rest] = token.split("@");
    if (!isMove(move) || rest.length) throw new Error(`"${token}" is not a move.`);
    if (time === undefined) return { move, at: null };
    if (!/^\d+(\.\d+)?$/.test(time)) throw new Error(`"${token}" does not have a time in seconds.`);
    return { move, at: Math.round(Number(time) * 1000) };
  });
  let last = 0;
  for (const p of parsed)
    if (p.at !== null) {
      if (p.at < last) throw new Error(`${p.move}@${p.at / 1000} is before the move in front of it.`);
      if (p.at > totalMs) throw new Error(`${p.move}@${p.at / 1000} is after the end of the solve.`);
      last = p.at;
    }
  const starts = parsed.map((p) => p.at);
  for (let i = 0; i < starts.length; i++) {
    if (starts[i] !== null) continue;
    let next = i;
    while (next < starts.length && starts[next] === null) next++;
    const from = i ? starts[i - 1]! : 0;
    const to = starts[next] ?? totalMs;
    // The move in front already has its moment, so the gap is shared with it.
    const parts = next - i + (i ? 1 : 0);
    for (let k = i; k < next; k++)
      starts[k] = Math.round(from + ((to - from) * (k - i + (i ? 1 : 0))) / parts);
  }
  const moves = parsed.map(({ move, at }, i) => {
    const tStart = starts[i]!;
    const limit = starts[i + 1] ?? totalMs;
    const tEnd = Math.max(tStart, at === null ? limit : Math.min(limit, tStart + LENGTH_MS));
    return { move, tStart, tEnd, confidence: 1 };
  });
  return { moves, estimated: parsed.some((p) => p.at === null) };
}

/** The other way around, for editing. */
export const entryText = (moves: TimedMove[], timed: boolean) =>
  moves.map((m) => (timed ? `${m.move}@${(m.tStart / 1000).toFixed(3)}` : m.move)).join(" ");
