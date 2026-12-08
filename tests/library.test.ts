import { describe, expect, it } from "vitest";
import { filterSearch, matchesFilter, NO_FILTER, parseFilter } from "@/lib/library";
import { buildCase, SEED } from "@/lib/state";

const cases = SEED.map((s) => buildCase(s, undefined));

describe("library filter", () => {
  it("goes into the address and comes back the same", () => {
    const f = {
      set: "OLL" as const,
      statuses: ["yellow" as const],
      groups: ["OLL: Sune"],
      query: "sune 2",
    };
    const search = filterSearch(f);
    expect(search.startsWith("?")).toBe(true);
    expect(parseFilter(new URLSearchParams(search))).toEqual(f);
  });

  it("leaves the address bare with no filter", () => {
    expect(filterSearch(NO_FILTER)).toBe("");
    expect(parseFilter(new URLSearchParams(""))).toEqual(NO_FILTER);
  });

  it("ignores values it does not know", () => {
    const f = parseFilter(new URLSearchParams("set=ZBLL&status=red&status=green&status=white"));
    expect(f.set).toBe("all");
    expect(f.statuses).toEqual(["white", "green"]);
  });

  it("matches by set, status and search", () => {
    const marked = cases.map((c) => ({
      ...c,
      status: c.id === "OLL-27" ? ("yellow" as const) : ("white" as const),
    }));
    const shown = marked.filter((c) =>
      matchesFilter(c, { ...NO_FILTER, set: "OLL", statuses: ["yellow"] }),
    );
    expect(shown.map((c) => c.id)).toEqual(["OLL-27"]);
    expect(cases.filter((c) => matchesFilter(c, { ...NO_FILTER, set: "PLL" }))).toHaveLength(21);
    expect(cases.some((c) => matchesFilter(c, { ...NO_FILTER, query: "27" }))).toBe(true);
  });
});
