import { describe, expect, it } from "vitest";
import { isMove, needsReview, parseReconstruction } from "@/lib/moves";

const moves = [
  { move: "U'", tStart: 0, tEnd: 100, confidence: 1 },
  { move: "Rw2", tStart: 90, tEnd: 200, confidence: 0.5 },
];
const good = {
  solveId: "abc1",
  scramble: "R U",
  moves,
  overallConfidence: 0.9,
  flags: ["gap", "gap", 3, "<b>"],
};

describe("reconstructions", () => {
  it("knows every kind of move", () => {
    for (const m of ["R", "R'", "R2", "R2'", "r", "Rw'", "M2", "E", "S'", "x", "y2", "z'"])
      expect(isMove(m), m).toBe(true);
    for (const m of ["", "Q", "R3", "xw", "R U", "Mw"]) expect(isMove(m), m).toBe(false);
  });
  it("keeps known fields and defaults to the camera", () => {
    expect(parseReconstruction({ ...good, extra: 1 })).toEqual({
      ...good,
      source: "camera",
      flags: ["gap"],
    });
  });
  it("refuses bad shapes", () => {
    for (const patch of [
      { solveId: "../x" },
      { source: "guess" },
      { scramble: "R; drop" },
      { overallConfidence: 2 },
      { overallConfidence: NaN },
      { moves: "R" },
      { moves: [{ ...moves[0], move: "Q" }] },
      { moves: [{ ...moves[0], tEnd: -1 }] },
      { moves: [moves[1], moves[0]] }, // out of order
    ])
      expect(() => parseReconstruction({ ...good, ...patch }), JSON.stringify(patch)).toThrow();
  });
  it("asks for review when unsure", () => {
    expect(needsReview({ overallConfidence: 0.95, flags: [] })).toBe(false);
    expect(needsReview({ overallConfidence: 0.5, flags: [] })).toBe(true);
    expect(needsReview({ overallConfidence: 1, flags: ["not-solved"] })).toBe(true);
  });
});
