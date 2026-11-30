import { describe, expect, it } from "vitest";
import { entryText, parseEntry } from "@/lib/entry";
import { bestOfEach, caseAverages, trusted, type Listed } from "@/lib/reconstructions";

const starts = (text: string, total = 1000) => parseEntry(text, total).moves.map((m) => m.tStart);

describe("moves typed by hand", () => {
  it("reads pasted reconstructions", () => {
    const { moves, estimated } = parseEntry("z2 // inspection\n(R U R’) U2' [M] // pair", 600);
    expect(moves.map((m) => m.move)).toEqual(["z2", "R", "U", "R'", "U2'", "M"]);
    expect(estimated).toBe(true);
  });
  it("spreads moves without a time", () => {
    expect(starts("R U R' U'")).toEqual([0, 250, 500, 750]);
    expect(parseEntry("R U", 1000).moves.at(-1)!.tEnd).toBe(1000);
    expect(starts("R@0.2 U R'@0.8 U'")).toEqual([200, 500, 800, 900]);
    expect(starts("R U@0.5 F")).toEqual([0, 500, 750]);
  });
  it("keeps given times and ends a turn before the next one", () => {
    const { moves, estimated } = parseEntry("R@0.100 U@0.2 F@0.9", 1000);
    expect(estimated).toBe(false);
    expect(moves.map((m) => [m.tStart, m.tEnd])).toEqual([[100, 200], [200, 400], [900, 1000]]);
    expect(parseEntry(entryText(moves, true), 1000).moves).toEqual(moves);
  });
  it("says what is wrong", () => {
    for (const [text, why] of [
      ["", "first"], ["R Q", "Q"], ["R@x", "seconds"], ["R@0.5 U@0.2", "before"], ["R@2", "after the end"], ["R@1@2", "R@1@2"],
    ])
      expect(() => parseEntry(text, 1000), text).toThrow(why);
  });
});

describe("lists of reconstructions", () => {
  const listed = (solveId: string, source: Listed["source"], overallConfidence: number, recognition: number): Listed => ({
    solveId,
    source,
    overallConfidence,
    flags: [],
    updatedAt: "",
    summary: {
      end: 1,
      moves: 1,
      solved: true,
      splits: { Cross: 1, F2L: 1, OLL: 1, PLL: 1 },
      cases: [{ caseId: "PLL-T", recognition, execution: 1000 }],
    },
  });
  it("prefers the most trusted source and leaves doubtful ones out", () => {
    const all = [listed("a", "camera", 0.9, 1), listed("a", "manual", 1, 2), listed("b", "camera", 0.4, 3)];
    expect(bestOfEach(all).get("a")!.source).toBe("manual");
    expect(trusted(all).map((r) => r.solveId)).toEqual(["a", "a"]);
  });
  it("averages cases", () => {
    expect(caseAverages([listed("a", "camera", 1, 400), listed("b", "camera", 1, 600)])).toEqual([
      { caseId: "PLL-T", count: 2, recognition: 500, execution: 1000 },
    ]);
  });
});
