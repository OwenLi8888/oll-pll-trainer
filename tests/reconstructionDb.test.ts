import { beforeEach, describe, expect, it } from "vitest";
import { setQueryForTests, type Query } from "@/lib/db";
import type { Reconstruction } from "@/lib/moves";
import {
  deleteReconstruction,
  listReconstructions,
  putReconstruction,
  reconstructionsOf,
} from "@/lib/reconstructionDb";
import { testDb } from "./pg";

const list = (alg: string) =>
  alg.split(" ").map((move, i) => ({ move, tStart: i * 200, tEnd: i * 200 + 150, confidence: 1 }));
// A T perm held white down: its scramble is a T perm on the other side of the cube.
const solve: Reconstruction = {
  solveId: "abc1",
  source: "camera",
  scramble: "L D L' D' L' F L2 D' L' D' L D L' F'",
  moves: list("z2 R U R' U' R' F R2 U' R' U' R U R' F'"),
  overallConfidence: 0.93,
  flags: ["alg-deviation"],
};

let pg: Query;
beforeEach(async () => {
  pg = await testDb();
  setQueryForTests(pg);
});

describe("reconstructions in Postgres", () => {
  it("stores the moves with what they come to", async () => {
    const saved = await putReconstruction(solve);
    expect(saved.summary.solved).toBe(true);
    expect(saved.summary.cases.map((c) => c.caseId)).toEqual(["PLL-T"]);
    expect(await reconstructionsOf("abc1")).toEqual([solve]);
    expect(await listReconstructions()).toEqual([saved]);
    const { rows } = await pg("SELECT solve_id FROM reconstructions WHERE pll_case = 'PLL-T' AND pll_ms < 3000");
    expect(rows).toEqual([{ solve_id: "abc1" }]);
  });
  it("replaces one sent again, and keeps each source apart", async () => {
    await putReconstruction(solve);
    await putReconstruction({ ...solve, overallConfidence: 0.5 });
    await putReconstruction({ ...solve, source: "manual", overallConfidence: 1 });
    expect((await listReconstructions()).map((r) => [r.source, r.overallConfidence]).sort()).toEqual([
      ["camera", 0.5],
      ["manual", 1],
    ]);
    await deleteReconstruction("abc1", "camera");
    expect((await listReconstructions()).map((r) => r.source)).toEqual(["manual"]);
  });
  it("flags moves that do not solve, and unflags ones that do", async () => {
    const short = await putReconstruction({ ...solve, moves: solve.moves.slice(0, -1) });
    expect(short.flags).toContain("not-solved");
    const full = await putReconstruction({ ...solve, flags: ["not-solved"] });
    expect(full.flags).toEqual([]);
  });
});
