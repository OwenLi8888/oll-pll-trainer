import { Alg } from "cubing/alg";
import { describe, expect, it } from "vitest";
import { analyze, rollingTps, splitsOf, summaryOf, tpsBins } from "@/lib/analysis";
import { aufOf, cleanAlg, netRotation } from "@/lib/cube";
import type { TimedMove } from "@/lib/moves";
import { SEED } from "@/lib/state";

const leaves = (alg: string) =>
  [...new Alg(cleanAlg(alg)).experimentalLeafMoves()].map((m) => m.toString());

/** Moves 200 ms long with 50 ms between them, and any extra pause asked for before a move. */
function timed(alg: string, pauses: Record<number, number> = {}): TimedMove[] {
  let t = 0;
  return leaves(alg).map((move, i) => {
    t += pauses[i] ?? 0;
    const m = { move, tStart: t, tEnd: t + 200, confidence: 1 };
    t += 250;
    return m;
  });
}
/** The scrambled cube this solution solves. Scrambled the usual way up, whatever way it ends. */
async function solve(solution: string, pauses?: Record<number, number>) {
  const alg = new Alg(cleanAlg(solution));
  const scramble = leaves(`${await netRotation(alg)} ${alg.invert()}`).join(" ");
  return { scramble, moves: timed(solution, pauses) };
}

// Each takes one pair out and back in, so its inverse is a pair to insert. Cross on the bottom.
const PAIRS = ["R U R'", "L' U' L", "R' U' R", "L U L'"];
const alg = (id: string) => SEED.find((c) => c.id === id)!.jpermAlg;

describe("steps of a solve", () => {
  it("finds every step of a whole solve held white down", async () => {
    const solution = ["z2 D R F", ...PAIRS, "U", alg("OLL-27"), alg("PLL-T"), "U'"].join(" ");
    const a = await analyze(await solve(solution), SEED);
    expect(a.solved).toBe(true);
    expect(a.steps.map((s) => s.name)).toEqual([
      "Cross", "Pair 1", "Pair 2", "Pair 3", "Pair 4", "OLL", "PLL", "AUF",
    ]);
    expect(a.steps[0].to).toBe(4); // z2 D R F
    expect(a.ollCase).toBe("OLL-27");
    expect(a.pllCase).toBe("PLL-T");
    expect(a.steps.at(-1)!.moves).toBe(1);
    // Every move belongs to exactly one step, and the steps fill the solve.
    expect(a.steps.reduce((n, s) => n + s.to - s.from, 0)).toBe(leaves(solution).length);
    expect(a.steps.slice(1).every((s, i) => s.start === a.steps[i].end)).toBe(true);
    const splits = splitsOf(a);
    expect(splits.Cross! + splits.F2L! + splits.OLL! + splits.PLL!).toBe(a.end);
  });

  it("names all 78 last layer cases with any AUF, however the cube is turned", async () => {
    for (const [n, c] of SEED.filter((s) => s.set !== "F2L").entries()) {
      const hold = ["", "y", "y2", "y'"][(n >> 2) % 4];
      // Some algs end with the cube tipped, so it goes back upright before the AUF.
      const upright = new Alg(await netRotation(new Alg(cleanAlg(c.jpermAlg)))).invert().toString();
      const solution = ["z2", hold, aufOf(n), c.jpermAlg, upright, aufOf(n + 1)].filter(Boolean).join(" ");
      const a = await analyze(await solve(solution), SEED);
      expect(c.set === "OLL" ? a.ollCase : a.pllCase, c.id).toBe(c.id);
      expect(a.solved, c.id).toBe(true);
      if (c.set === "PLL") expect(a.ollCase, c.id).toBeNull(); // nothing to orient
    }
  });

  it("follows wide moves, slices and rotations in the middle", async () => {
    for (const s of ["z2 Rw U R' U R U2 Rw' y M2 U M U2 M' U M2", "x2 y' M' U M E2 S' U x y r d f'"])
      expect((await analyze(await solve(s), SEED)).solved, s).toBe(true);
  });

  it("times recognition and execution apart", async () => {
    const solution = `z2 ${alg("PLL-Ua")} U`;
    const last = leaves(solution).length - 1;
    const a = await analyze(await solve(solution, { 0: 300, [last]: 400 }), SEED);
    const pll = a.steps.find((s) => s.name === "PLL")!;
    expect(pll.recognition).toBe(300); // the rotation in front is the first thing done
    expect(pll.execution).toBe(pll.end - 300);
    expect(pll.moves).toBe(last - 1);
    expect(pll.tps).toBeCloseTo((pll.moves * 1000) / pll.execution);
    const auf = a.steps.at(-1)!;
    expect([auf.name, auf.recognition, auf.execution]).toEqual(["AUF", 450, 200]);
    expect(splitsOf(a)).toEqual({ Cross: 0, F2L: 0, OLL: 0, PLL: a.end });
    expect(summaryOf(a).cases).toEqual([
      { caseId: "PLL-Ua", recognition: 300, execution: pll.execution },
    ]);
  });

  it("stops at the last step reached and does not call it solved", async () => {
    const { scramble, moves } = await solve(`z2 D R F ${PAIRS.join(" ")}`);
    const a = await analyze({ scramble, moves: moves.slice(0, 5) }, SEED);
    expect(a.solved).toBe(false);
    expect(a.steps.map((s) => s.name)).toEqual(["Cross"]);
    expect(splitsOf(a)).toMatchObject({ F2L: null, OLL: null, PLL: null });
    expect((await analyze({ scramble: "R U F", moves: [] }, SEED)).steps).toEqual([]);
  });

  it("can look for another cross color", async () => {
    for (const [color, hold] of [
      ["white", "z2"], ["yellow", "y2"], ["green", "x'"], ["blue", "x"], ["red", "z"], ["orange", "z'"],
    ] as const) {
      const input = await solve(`${hold} F R D2`);
      const a = await analyze(input, SEED, color);
      expect(a.steps[0].to, color).toBe(4);
      const other = color === "white" ? "yellow" : "white";
      expect((await analyze({ ...input, moves: input.moves.slice(0, 3) }, SEED, color)).steps, color).toEqual([]);
      expect((await analyze(input, SEED, other)).solved).toBe(true);
    }
  });
});

describe("turns per second", () => {
  const moves = timed("R U x R' U'"); // starting at 0, 250, 500, 750 and 1000
  it("leaves rotations out and shortens the last bin", () => {
    expect(tpsBins(moves, 1200, 500).map((b) => [b.count, b.tps])).toEqual([[2, 4], [1, 2], [1, 5]]);
    expect(tpsBins([], 0, 500)).toHaveLength(1);
  });
  it("rolls", () => {
    const r = rollingTps(moves, 1200);
    expect(r[0]).toEqual({ t: 0, tps: 4 });
    expect(r.every((p) => Number.isFinite(p.tps))).toBe(true);
  });
});
