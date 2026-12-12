import { describe, expect, it } from "vitest";
import seed from "../data/seed.json";
import { aufOf, caseSignature, checkSameCase, cleanAlg, caseProblem, getKPuzzle, netRotation, parseAlg, readableAlg, setupMoves, signatureOf } from "@/lib/cube";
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
    expect(await caseProblem("PLL", byId("OLL-21").jpermAlg)).toMatch(/orientation/);
  });
  it("matches F2L algs by the front right pair, whatever the rotation or AUF", async () => {
    // F2L 3 is the same insert seen from the side, and an AUF does not change a case.
    expect(await checkSameCase("F2L", "F' U' F", "y' R' U' R")).toEqual({ ok: true });
    expect(await checkSameCase("F2L", "U2 R U R'", "R U R'")).toEqual({ ok: true });
    expect((await checkSameCase("F2L", "R U R'", "U R U' R'")).ok).toBe(false);
    expect(await caseProblem("F2L", "L U L'")).toMatch(/another slot/);
    expect(await caseProblem("F2L", "U")).toMatch(/front right/);
    expect(await caseProblem("F2L", byId("PLL-T").jpermAlg)).toMatch(/front right/);
  });
});

describe("F2L numbering", () => {
  // Setup moves from https://speedcubedb.com/a/3x3/F2L, for cases SpeedCube numbers differently.
  const SETUPS: Record<number, string> = {
    1: "F R' F' R",
    2: "R' F R F'",
    3: "F' U F",
    10: "R U' R' U' R U' R' U",
    13: "r U2 R' U R U' R' U M",
    26: "F' U' F U R U R' U'",
    37: "R U' R U2 F R2 F' U2 R2",
    40: "R U R' F U R U' R' F' R U R'",
  };
  const f2l = (seed as SeedCase[]).filter((c) => c.set === "F2L");

  it("numbers the cases 1 to 41 in order, as SpeedCubeDB does", () => {
    expect(f2l.map((c) => c.number)).toEqual(Array.from({ length: 41 }, (_, i) => i + 1));
    expect(new Set(f2l.map((c) => c.group))).toEqual(
      new Set(["Free Pairs", "Connected Pairs", "Disconnected Pairs", "Corner In Slot", "Edge In Slot", "Pieces In Slot"]),
    );
  });

  it("gives each number the case SpeedCubeDB shows for it", async () => {
    const kpuzzle = await getKPuzzle();
    for (const [n, setup] of Object.entries(SETUPS)) {
      const c = f2l.find((x) => x.number === Number(n))!;
      expect(c.jpermName).toBe(`F2L ${n}`);
      expect(await caseSignature("F2L", c.jpermAlg)).toBe(signatureOf("F2L", kpuzzle.algToTransformation(setup)));
    }
  });
});

describe("notation of my own", () => {
  it("falls back to an alg that can be read", async () => {
    expect(await readableAlg("Sexy Sledge", "R U R' U'")).toBe("R U R' U'");
    expect(await readableAlg("r U R' U' r' F R F'", "R")).toBe("r U R' U' r' F R F'");
  });
});
