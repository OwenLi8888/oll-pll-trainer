import { describe, expect, it } from "vitest";
import { diffImport, parseImport } from "@/lib/importer";
import { buildCases, emptyState } from "@/lib/state";

describe("import", () => {
  it("reads CSV with a header, quotes and an optional name", () => {
    const { rows, errors } = parseImport(`set,number,alg,name\npll,13,R U R',"T, mine"\nOLL,1,F R U`);
    expect(errors).toEqual([]);
    expect(rows).toEqual([
      { set: "PLL", number: 13, alg: "R U R'", name: "T, mine" },
      { set: "OLL", number: 1, alg: "F R U" },
    ]);
  });
  it("reads JSON", () => {
    expect(parseImport(`[{"set":"OLL","number":21,"alg":"R U"}]`).rows).toHaveLength(1);
  });
  it("reports bad rows", () => {
    const { rows, errors } = parseImport("XLL,1,R\nOLL,58,R\nPLL,1,\nOLL,2,R\nOLL,2,U");
    expect(rows).toHaveLength(1);
    expect(errors).toHaveLength(4);
    expect(parseImport("[oops").errors).toHaveLength(1);
  });
  it("only lists real changes", () => {
    const cases = buildCases(emptyState());
    const same = { set: "OLL" as const, number: 1, alg: cases[0].defaultAlg };
    expect(diffImport([same], cases)).toHaveLength(0);
    expect(diffImport([{ ...same, name: "X" }], cases)).toHaveLength(1);
    expect(diffImport([{ ...same, alg: "R U R'" }], cases)).toHaveLength(1);
  });
});
