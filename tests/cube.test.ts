import { describe, expect, it } from "vitest";
import seed from "../data/seed.json";
import { AUFS, algFrom, aufOf, checkSameCase, cleanAlg, getKPuzzle, llOriented, solvedUpToAuf, lastLayerProblem, netRotation, parseAlg, setupMoves } from "@/lib/cube";
import type { SeedCase } from "@/lib/types";

const T = "R U R' U' R' F R2 U' R' U' R U R' F'";
const byId = (id: string) => (seed as SeedCase[]).find((c) => c.id === id)!;

describe("parsing", () => {
  it("accepts curly primes and tight brackets", async () => {
    expect(cleanAlg("(R U R’)(U’)")).toBe("(R U R') (U')");
    await parseAlg("R U(R' U')R");
  });
  it("rejects nonsense", async () => {
    await expect(parseAlg("R Q U")).rejects.toThrow();
    await expect(parseAlg("  ")).rejects.toThrow();
  });
});

describe("rotations", () => {
  it("finds the net rotation of algs that start with one", async () => {
    expect(await netRotation(await parseAlg("x R2 D2 x'"))).toBe("");
    expect(await netRotation(await parseAlg("y' R"))).toBe("y'");
    expect(await netRotation(await parseAlg("r"))).not.toBe("");
  });
  it("adds AUF to the setup", async () => {
    expect((await setupMoves(T, "U2")).endsWith("U2")).toBe(true);
  });
});

describe("saved angle", () => {
  it("counts clockwise and wraps", () => {
    expect([0, 1, 2, 3, 4, -1].map(aufOf)).toEqual(["", "U", "U2", "U'", "", "U'"]);
  });
  it("shows an alg that solves the case as drawn, for every angle", async () => {
    const solved = (await getKPuzzle()).defaultPattern();
    const oll = byId("OLL-21").jpermAlg;
    for (const auf of AUFS) {
      const pll = solved.applyAlg(await setupMoves(T, auf)).applyAlg(await parseAlg(algFrom(T, auf)));
      expect(solvedUpToAuf(pll)).toBe(true);
      const start = solved.applyAlg(await setupMoves(oll, auf));
      expect(llOriented(start)).toBe(false);
      expect(llOriented(start.applyAlg(await parseAlg(algFrom(oll, auf))))).toBe(true);
    }
  });
});

describe("checkSameCase", () => {
  it("accepts the same case with AUF or rotation", async () => {
    expect(await checkSameCase("PLL", `U ${T} U2`, T)).toEqual({ ok: true });
    expect(await checkSameCase("PLL", `y ${T}`, T)).toEqual({ ok: true });
  });
  it("rejects other cases, F2L breakers and no-ops", async () => {
    expect((await checkSameCase("PLL", byId("PLL-Ja").jpermAlg, T)).ok).toBe(false);
    expect((await checkSameCase("OLL", byId("OLL-21").jpermAlg, byId("OLL-57").jpermAlg)).ok).toBe(false);
    expect((await checkSameCase("PLL", "R U", T)).ok).toBe(false);
    expect((await checkSameCase("PLL", "U", T)).ok).toBe(false);
    expect((await checkSameCase("PLL", "", T)).ok).toBe(false);
  });
  it("knows an OLL alg is not a PLL alg", async () => {
    expect(await lastLayerProblem("PLL", byId("OLL-21").jpermAlg)).toMatch(/orientation/);
  });
});
