import { describe, expect, it } from "vitest";
import { Alg } from "cubing/alg";
import seed from "../data/seed.json";
import { AUFS, f2lSolved, getKPuzzle, llOriented, netRotation, parseAlg, solvedUpToAuf } from "@/lib/cube";
import { caseScramble, fullScramble, lastLayerPattern } from "@/lib/scramble";
import type { SeedCase } from "@/lib/types";

const cases = (seed as SeedCase[]).filter((c) => c.set !== "F2L");
const solved = async () => (await getKPuzzle()).defaultPattern();
const tPerm = cases.find((c) => c.id === "PLL-T")!.jpermAlg;

describe("last layer scrambles", () => {
  it("leaves only the last layer for every case", async () => {
    for (const c of cases) {
      const p = await lastLayerPattern(c.jpermAlg, "U", "U2", c.set === "OLL" ? { alg: tPerm, auf: "U'" } : undefined);
      expect(f2lSolved(p), c.id).toBe(true);
      expect(llOriented(p), c.id).toBe(c.set === "PLL");
      expect(solvedUpToAuf(p), c.id).toBe(false);
    }
  });
  it("gives a scramble whose case the alg really solves", async () => {
    for (const id of ["OLL-21", "OLL-1", "OLL-57", "PLL-T", "PLL-Aa", "PLL-H"]) {
      const c = cases.find((x) => x.id === id)!;
      const text = await caseScramble(c.jpermAlg, "", "", c.set === "OLL" ? tPerm : undefined);
      const start = (await solved()).applyAlg(await parseAlg(text));
      expect(f2lSolved(start), id).toBe(true);
      // No rotations or slices, so it can be read and done like any scramble.
      expect(text).toMatch(/^([UDLRFB][2']? ?)+$/);
      const alg = await parseAlg(c.jpermAlg);
      const upright = new Alg(await netRotation(alg)).invert();
      const after = start.applyAlg(alg).applyAlg(upright);
      expect(c.set === "OLL" ? llOriented(after) : solvedUpToAuf(after), id).toBe(true);
    }
  }, 60000);
  it("honors the angle", async () => {
    for (const auf of AUFS) {
      const start = (await solved()).applyAlg(await parseAlg(await caseScramble(tPerm, auf, "")));
      const undo = { "": "", U: "U'", U2: "U2", "U'": "U" }[auf];
      expect(solvedUpToAuf(start.applyAlg(undo).applyAlg(await parseAlg(tPerm)))).toBe(true);
    }
  }, 60000);
});

describe("full scrambles", () => {
  it("are different each time", async () => {
    const [a, b] = [await fullScramble(), await fullScramble()];
    expect(a).not.toBe(b);
    expect(a.split(" ").length).toBeGreaterThan(12);
    expect(f2lSolved((await solved()).applyAlg(await parseAlg(a)))).toBe(false);
  }, 60000);
});
