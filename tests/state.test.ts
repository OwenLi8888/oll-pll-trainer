import { describe, expect, it } from "vitest";
import { fromFields, inChunks, toFields } from "@/lib/fields";
import { DEFAULTS, DEFAULTS_SINCE, MAX_ALGS, SEED, activeAlg, changesSince, buildCase, buildCases, chooseAlg, removeAlg, saveAlg, emptyState, isAhead, mergeStates, parseState, restoreBackup, seenAgain } from "@/lib/state";
import { DEFAULT_SETTINGS, blockedBag, earnedGreen, groupKey, reviewIds, casesPerMinute, cleanTrainerSettings, secondsFor, turnFor, inPool, inScramblePool, shuffleBag } from "@/lib/trainer";

const T1 = "2026-01-01T00:00:00.000Z";
const T2 = "2026-01-02T00:00:00.000Z";
const T3 = "2026-01-03T00:00:00.000Z";
/** Every case set to white, so the defaults do not matter. */
const white = Object.fromEntries(SEED.map((c) => [c.id, { status: "white" as const, updatedAt: T1 }]));
const withCase = (id: string, status: "white" | "yellow" | "green", updatedAt: string) => ({
  ...emptyState(),
  cases: { [id]: { status, updatedAt } },
});

describe("overlay", () => {
  it("starts every case with its default alg and status", () => {
    const cases = buildCases(emptyState());
    expect(cases).toHaveLength(119);
    expect(cases.every((c) => c.myAlg === null && c.notes === "")).toBe(true);
    for (const c of cases) {
      const d = DEFAULTS[c.id];
      expect([activeAlg(c), c.status], c.id).toEqual([d?.alg ?? c.jpermAlg, d?.status ?? "white"]);
    }
    expect(cases.filter((c) => !DEFAULTS[c.id] && c.set !== "F2L").map((c) => c.id)).toEqual(["OLL-13", "OLL-39", "OLL-55"]);
    expect(activeAlg(cases[2])).toBe("f R U R' U' f' U' F R U R' U' F'");
    expect(cases[0].displayName).toBe(SEED[0].jpermName);
  });
  it("merges newest per case in either order", () => {
    const a = { ...withCase("OLL-1", "yellow", T1), cases: { "OLL-1": { status: "yellow" as const, updatedAt: T1 }, "OLL-2": { status: "green" as const, updatedAt: T3 } } };
    const b = withCase("OLL-1", "green", T2);
    for (const m of [mergeStates(a, b), mergeStates(b, a)]) {
      expect(m.cases["OLL-1"].status).toBe("green");
      expect(m.cases["OLL-2"].status).toBe("green");
    }
    expect(isAhead(b, a)).toBe(true);
    expect(isAhead(a, mergeStates(a, b))).toBe(false);
  });
  it("drops unknown cases and fields, caps future clocks, rejects junk", () => {
    const s = parseState({
      version: 1,
      cases: {
        nope: { status: "green", updatedAt: T1 },
        "PLL-T": { status: "purple", notes: "n", evil: 1, updatedAt: "2999-01-01T00:00:00Z" },
      },
    });
    expect(Object.keys(s.cases)).toEqual(["PLL-T"]);
    expect(s.cases["PLL-T"]).not.toHaveProperty("evil");
    expect(s.cases["PLL-T"].status).toBeUndefined();
    expect(s.cases["PLL-T"].updatedAt <= new Date().toISOString()).toBe(true);
    for (const bad of [null, [], "x", {}, { version: 2, cases: {} }]) expect(() => parseState(bad)).toThrow();
  });
  it("restoring an old backup beats newer edits", () => {
    const current = { ...emptyState(), cases: { "OLL-1": { status: "green" as const, updatedAt: T2 }, "OLL-2": { status: "green" as const, updatedAt: T2 } } };
    const restored = restoreBackup(current, withCase("OLL-1", "yellow", T1), T3);
    const merged = buildCases(mergeStates(current, restored));
    expect(merged[0].status).toBe("yellow");
    expect(merged[1].status).toBe(DEFAULTS["OLL-2"].status);
  });
});

describe("several algs per case", () => {
  const seed = SEED.find((s) => s.id === "PLL-Aa")!;
  const apply = (edit: object, patch: object) => ({ ...edit, ...patch, updatedAt: T1 });
  it("saves, switches and removes without losing the others", () => {
    let edit = apply({}, saveAlg(buildCase(seed, undefined), "R"));
    edit = apply(edit, { turns: 2 });
    edit = apply(edit, saveAlg(buildCase(seed, edit), "L"));
    let c = buildCase(seed, edit);
    expect([c.algs, activeAlg(c), c.turns]).toEqual([["R", "L"], "L", 0]);
    edit = apply(edit, chooseAlg(c, seed.jpermAlg));
    c = buildCase(seed, edit);
    expect([c.algs, activeAlg(c)]).toEqual([["R", "L"], seed.jpermAlg]);
    edit = apply(edit, chooseAlg(c, "R"));
    edit = apply(edit, removeAlg(buildCase(seed, edit), "R"));
    c = buildCase(seed, edit);
    expect([c.algs, activeAlg(c)]).toEqual([["L"], seed.jpermAlg]);
  });
  it("keeps an alg from before lists, and does not repeat known ones", () => {
    expect(buildCase(seed, { myAlg: "old", updatedAt: T1 }).algs).toEqual(["old"]);
    const alt = seed.jpermAltAlgs[0];
    expect(saveAlg(buildCase(seed, undefined), alt)).toEqual({ myAlg: alt, turns: 0, algs: [alt] });
    expect(saveAlg(buildCase(seed, undefined), seed.jpermAlg)).toEqual({ algs: [] });
    expect(chooseAlg(buildCase(seed, undefined), seed.jpermAlg)).toEqual({});
  });
  it("keeps JPerm's alg as a choice next to another default", () => {
    const other = SEED.find((s) => s.id === "OLL-3")!;
    const c = buildCase(other, { algs: [DEFAULTS["OLL-3"].alg, other.jpermAlg, "R"], updatedAt: T1 });
    expect([activeAlg(c), c.algs]).toEqual([DEFAULTS["OLL-3"].alg, ["R"]]);
    const edit = apply({}, chooseAlg(c, other.jpermAlg));
    expect(activeAlg(buildCase(other, edit))).toBe(other.jpermAlg);
    expect(chooseAlg(buildCase(other, edit), c.defaultAlg)).toEqual({ myAlg: null, turns: 0 });
  });
  it("forgets an angle saved for JPerm's alg where the default is now another", () => {
    const turns = (id: string, edit: object) =>
      parseState({ version: 1, cases: { [id]: { turns: 1, updatedAt: T1, ...edit } } }).cases[id].turns;
    expect(turns("OLL-3", {})).toBeUndefined();
    expect(turns("OLL-3", { updatedAt: DEFAULTS_SINCE })).toBe(1);
    expect(turns("OLL-3", { myAlg: "R" })).toBe(1);
    expect(turns("PLL-T", {})).toBe(1); // same alg as before
  });
  it("limits what it reads", () => {
    const s = parseState({ version: 1, cases: { "PLL-T": { algs: ["", 5, ...Array(30).fill("R")], turns: 7, updatedAt: T1 } } });
    expect(s.cases["PLL-T"].algs).toHaveLength(MAX_ALGS);
    expect(s.cases["PLL-T"].turns).toBeUndefined();
  });
});

describe("sending only changes", () => {
  const solve = (at: string) => ({ caseId: "PLL-T", sessionId: "default", ms: 1, at });
  const full = {
    ...emptyState(),
    cases: { "OLL-1": { status: "green" as const, updatedAt: T2 }, "PLL-T": { notes: "a:b", updatedAt: T1 } },
    sessions: { abc: { name: "x", updatedAt: T1 } },
    solves: { s1: solve(T1), s2: { ...solve(T1), deleted: true as const, editedAt: T3 } },
    seen: { "PLL-T": seenAgain(undefined, T2) },
    trainer: { settings: DEFAULT_SETTINGS, updatedAt: T2 },
  };
  it("finds what the other side is missing", () => {
    expect(changesSince(full, emptyState())).toEqual(full);
    expect(changesSince(full, full)).toEqual(emptyState());
    const old = { ...full, solves: { s1: solve(T1), s2: solve(T1) }, trainer: null };
    expect(changesSince(full, old)).toEqual({ ...emptyState(), solves: { s2: full.solves.s2 }, trainer: full.trainer });
    expect(mergeStates(old, changesSince(full, old))).toEqual(full);
    expect(isAhead(full, mergeStates(old, changesSince(full, old)))).toBe(false);
  });
  it("survives being split into fields", () => {
    expect(Object.keys(toFields(full))).toHaveLength(7);
    expect(parseState(fromFields(JSON.parse(JSON.stringify(toFields(full)))))).toEqual(full);
    expect(parseState(fromFields({}))).toEqual(emptyState());
    expect(parseState(fromFields({ moved: T1, "x:1": {}, "c:nope": {}, "c:OLL-1": null }))).toEqual(emptyState());
    expect(inChunks([1, 2, 3], 2)).toEqual([[1, 2], [3]]);
  });
});

describe("times seen", () => {
  it("counts, merges and survives a round trip", () => {
    const once = seenAgain(undefined, T1);
    const twice = seenAgain({ ...once, since: 0 }, T2); // marked yellow in between
    expect(twice).toEqual({ count: 2, since: 1, lastAt: T2, updatedAt: T2 });
    const a = { ...emptyState(), seen: { "PLL-T": twice } };
    const b = { ...emptyState(), seen: { "PLL-T": once, "PLL-E": once } };
    for (const m of [mergeStates(a, b), mergeStates(b, a)])
      expect(m.seen).toEqual({ "PLL-T": twice, "PLL-E": once });
    expect(isAhead(a, b)).toBe(true);
    expect(parseState(JSON.parse(JSON.stringify(a)))).toEqual(a);
    expect(parseState({ version: 1, cases: {}, seen: { nope: once, "PLL-T": { count: -1, since: "x" } } }).seen).toEqual({
      "PLL-T": { count: 0, since: 0, lastAt: null, updatedAt: "1970-01-01T00:00:00.000Z" },
    });
  });
  it("cannot overwrite an edit made elsewhere", () => {
    const edited = { ...emptyState(), cases: { "PLL-T": { myAlg: "R", updatedAt: T1 } } };
    const flipped = { ...emptyState(), seen: { "PLL-T": seenAgain(undefined, T3) } };
    expect(buildCases(mergeStates(flipped, edited)).find((c) => c.id === "PLL-T")).toMatchObject({
      myAlg: "R",
      seen: { count: 1 },
    });
  });
});

describe("trainer", () => {
  it("cleans settings", () => {
    expect(cleanTrainerSettings(null)).toEqual(DEFAULT_SETTINGS);
    expect(cleanTrainerSettings({ seconds: 99 }).seconds).toBe(30);
    expect(cleanTrainerSettings({ seconds: 2.4 }).seconds).toBe(2.4);
  });
  it("converts pace both ways for every slider stop", () => {
    expect([casesPerMinute(3), secondsFor(20)]).toEqual([20, 3]);
    for (let n = 2; n <= 60; n++) {
      expect(casesPerMinute(secondsFor(n))).toBe(n);
      expect(cleanTrainerSettings({ seconds: secondsFor(n) }).seconds).toBe(secondsFor(n));
    }
  });
  it("blocks by group only when asked", () => {
    const cases = buildCases(emptyState());
    const byId = new Map(cases.map((c) => [c.id, c]));
    const bag = blockedBag(cases);
    expect([...bag].sort()).toEqual(cases.map((c) => c.id).sort());
    const runs = bag.map((id) => groupKey(byId.get(id)!)).filter((g, i, a) => g !== a[i - 1]);
    expect(new Set(runs).size).toBe(runs.length); // each group is one unbroken run
    expect(DEFAULT_SETTINGS.blocked).toBe(false);
    for (let i = 0; i < 30; i++) expect(blockedBag(cases, "PLL-T")[0]).not.toBe("PLL-T");
  });
  it("reviews learning cases and stale learned ones", () => {
    const now = Date.parse(T1) + 10 * 86400000;
    const at = (days: number) => new Date(now - days * 86400000).toISOString();
    const seen = (lastAt: string) => ({ count: 1, since: 1, lastAt, updatedAt: lastAt });
    const edit = (status: "white" | "yellow" | "green") => ({ status, updatedAt: T1 });
    const cases = buildCases({
      ...emptyState(),
      cases: { ...white, "PLL-T": edit("yellow"), "PLL-E": edit("green"), "PLL-F": edit("green"), "PLL-V": edit("green"), "PLL-Y": edit("white") },
      seen: { "PLL-T": seen(at(0)), "PLL-E": seen(at(8)), "PLL-F": seen(at(6)), "PLL-Y": seen(at(30)) },
    });
    expect(reviewIds(cases, now).sort()).toEqual(["PLL-E", "PLL-T", "PLL-V"]); // V was never seen
  });
  it("asks before green until the third showing in a row", () => {
    const withSeen = (since: number) =>
      buildCase(SEED[0], undefined, { count: 9, since, lastAt: T1, updatedAt: T1 });
    expect([0, 1, 2, 3].map((n) => earnedGreen(withSeen(n)))).toEqual([false, false, true, true]);
    expect(earnedGreen({ ...withSeen(0), status: "green" })).toBe(true);
  });
  it("picks only the orientations asked for", () => {
    const all = [0, 0.25, 0.5, 0.75, 0.999];
    const turns = (s: object) => [...new Set(all.map((r) => turnFor({ ...DEFAULT_SETTINGS, ...s }, r)))];
    expect(turns({})).toEqual([0, 1, 2, 3]);
    expect(turns({ turns: [1, 3] })).toEqual([1, 3]);
    expect(turns({ turns: [] })).toEqual([0, 1, 2, 3]);
    expect(turns({ orientation: "best", turns: [2] })).toEqual([0]);
    // The setting this replaced still counts.
    expect(cleanTrainerSettings({ randomAuf: false }).orientation).toBe("best");
    expect(cleanTrainerSettings({ randomAuf: true }).orientation).toBe("random");
    expect(cleanTrainerSettings({ turns: [9, 2] }).turns).toEqual([2]);
  });
  it("chooses which cases OLL and PLL scrambles give", () => {
    const cases = buildCases({ ...emptyState(), cases: { ...white, "PLL-T": { status: "green", updatedAt: T1 } } });
    const n = (mode: "oll" | "pll", s: object) =>
      cases.filter((c) => inScramblePool(c, mode, { ...DEFAULT_SETTINGS, ...s })).length;
    expect([n("oll", {}), n("pll", {})]).toEqual([57, 21]);
    expect(n("pll", { scrambleStatuses: ["green"] })).toBe(1);
    expect(n("oll", { scrambleStatuses: ["green"] })).toBe(0);
    const scrambleGroups = ["OLL: Dot"];
    expect([n("oll", { scrambleGroups }), n("pll", { scrambleGroups })]).toEqual([8, 21]);
    expect(cleanTrainerSettings({ solveMode: "drill" }).solveMode).toBe("333");
    expect(cleanTrainerSettings({ solveMode: "pair" }).solveMode).toBe("pair");
    expect(cleanTrainerSettings({ trackStages: true }).splitStages).toBe(false); // the old default
  });
  it("filters by any combination", () => {
    const cases = buildCases({ ...emptyState(), cases: { ...white, "PLL-T": { status: "green", updatedAt: T1 } } });
    const n = (s: object) => cases.filter((c) => inPool(c, { ...DEFAULT_SETTINGS, ...s })).length;
    expect(n({})).toBe(78); // F2L is not in the trainer until picked
    expect(n({ sets: ["F2L"] })).toBe(41);
    expect(n({ sets: ["PLL"] })).toBe(21);
    expect(n({ statuses: ["green"] })).toBe(1);
    expect(n({ statuses: [] })).toBe(0);
    expect(n({ groups: ["OLL: Dot"] })).toBe(8);
    expect(n({ only: ["PLL-T", "OLL-1"], sets: [], statuses: [] })).toBe(2);
    expect(cleanTrainerSettings({ only: ["PLL-T", "bad", 3] }).only).toEqual(["PLL-T"]);
  });
  it("shows every case once per round without a back to back repeat", () => {
    const ids = SEED.map((c) => c.id);
    let last: string | undefined;
    for (let i = 0; i < 200; i++) {
      const bag = shuffleBag(ids.slice(0, 5), last);
      expect([...bag].sort()).toEqual(ids.slice(0, 5).sort());
      expect(bag[0]).not.toBe(last);
      last = bag[4];
    }
  });
});
