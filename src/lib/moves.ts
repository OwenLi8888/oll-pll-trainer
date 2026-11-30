/* A reconstructed solve: the moves and when each one happened. Where it came from does not matter. */

export const SOURCES = ["manual", "smartcube", "camera"] as const; // most trusted first
export type Source = (typeof SOURCES)[number];

/** Times are in ms from the start of the solve. */
export type TimedMove = { move: string; tStart: number; tEnd: number; confidence: number };

export type Reconstruction = {
  solveId: string;
  source: Source;
  scramble: string;
  moves: TimedMove[]; // rotations included
  overallConfidence: number;
  flags: string[];
};

/**
 * Anything that can say which moves made up a solve. The analysis only ever sees a
 * Reconstruction, so a Bluetooth cube can be added here without touching it.
 */
export interface MoveSource {
  readonly source: Source;
  /** Null when this source knows nothing about the solve. */
  load(solveId: string): Promise<Reconstruction | null>;
}

export const FLAG_TEXT: Record<string, string> = {
  "low-confidence": "Low confidence",
  "not-solved": "Moves do not solve the cube",
  "alg-deviation": "Alg deviation",
  "times-estimated": "Times estimated",
  gap: "Moves missing",
};
export const REVIEW_BELOW = 0.8;
const REVIEW_FLAGS = ["low-confidence", "not-solved", "gap"];
export const needsReview = (r: Pick<Reconstruction, "overallConfidence" | "flags">) =>
  r.overallConfidence < REVIEW_BELOW || r.flags.some((f) => REVIEW_FLAGS.includes(f));

const MOVE = /^(?:[UDLRFB]w?|[udlrfb]|[MESxyz])(?:2'?|')?$/;
export const isMove = (s: string) => MOVE.test(s);
export const isRotation = (s: string) => /^[xyz]/.test(s);

const MAX_MOVES = 500;
const MAX_MS = 60 * 60 * 1000;
const isObject = (v: unknown): v is Record<string, unknown> =>
  typeof v === "object" && v !== null && !Array.isArray(v);
const between = (v: unknown, low: number, high: number): v is number =>
  typeof v === "number" && v >= low && v <= high;

/** Throws a readable message when the shape is wrong. Unknown fields are dropped. */
export function parseReconstruction(raw: unknown): Reconstruction {
  if (!isObject(raw)) throw new Error("Not a reconstruction");
  const { solveId, scramble, moves, overallConfidence, flags } = raw;
  const source = raw.source ?? "camera";
  if (typeof solveId !== "string" || !/^[a-z0-9]{1,24}$/.test(solveId)) throw new Error("Bad solveId");
  if (!SOURCES.includes(source as Source)) throw new Error("Bad source");
  if (typeof scramble !== "string" || !/^[UDLRFB2' ]{0,200}$/.test(scramble))
    throw new Error("Bad scramble");
  if (!Array.isArray(moves) || moves.length > MAX_MOVES) throw new Error("Bad moves");
  if (!between(overallConfidence, 0, 1)) throw new Error("Bad overallConfidence");
  let before = 0;
  const clean = moves.map((m: unknown, i): TimedMove => {
    if (
      !isObject(m) ||
      typeof m.move !== "string" ||
      !isMove(m.move) ||
      !between(m.tStart, before, MAX_MS) ||
      !between(m.tEnd, m.tStart, MAX_MS) ||
      !between(m.confidence, 0, 1)
    )
      throw new Error(`Bad move ${i + 1}`);
    before = m.tStart;
    return { move: m.move, tStart: m.tStart, tEnd: m.tEnd, confidence: m.confidence };
  });
  return {
    solveId,
    source: source as Source,
    scramble: scramble.trim(),
    moves: clean,
    overallConfidence,
    flags: Array.isArray(flags)
      ? [
          ...new Set(
            flags.filter((f): f is string => typeof f === "string" && /^[a-z-]{1,40}$/.test(f)),
          ),
        ].slice(0, 20)
      : [],
  };
}
