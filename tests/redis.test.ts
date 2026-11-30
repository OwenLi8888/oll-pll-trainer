import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Query } from "@/lib/db";
import { emptyState, type AppState } from "@/lib/state";
import { testDb } from "./pg";

/* A stand-in for Upstash: values are stored as JSON, as the real client does. */
const db = vi.hoisted(() => new Map<string, string | Map<string, string>>());
vi.mock("@upstash/redis", () => ({
  Redis: class {
    async get(key: string) {
      const v = db.get(key);
      return typeof v === "string" ? JSON.parse(v) : null;
    }
    hash(key: string) {
      return (db.get(key) as Map<string, string> | undefined) ?? new Map<string, string>();
    }
    async hget(key: string, field: string) {
      const v = this.hash(key).get(field);
      return v === undefined ? null : JSON.parse(v);
    }
    async hmget(key: string, ...fields: string[]) {
      const out = Object.fromEntries(
        fields.map((f) => [f, this.hash(key).has(f) ? JSON.parse(this.hash(key).get(f)!) : null]),
      );
      return Object.values(out).every((v) => v === null) ? null : out;
    }
    async hgetall(key: string) {
      const h = this.hash(key);
      return h.size ? Object.fromEntries([...h].map(([f, v]) => [f, JSON.parse(v)])) : null;
    }
    async hset(key: string, values: Record<string, unknown>) {
      const h = this.hash(key);
      db.set(key, h);
      for (const [f, v] of Object.entries(values)) h.set(f, JSON.stringify(v));
    }
  },
}));

const T1 = "2026-01-01T00:00:00.000Z";
const T2 = "2026-01-02T00:00:00.000Z";
const T3 = "2026-01-03T00:00:00.000Z";
const OLD = "oll-pll-trainer:state";
const withCase = (notes: string, updatedAt: string): AppState => ({
  ...emptyState(),
  cases: { "PLL-T": { notes, updatedAt } },
});

// A fresh module each time, as after a deploy.
async function server() {
  vi.resetModules();
  return import("@/lib/redis");
}

beforeEach(() => {
  db.clear();
  process.env.UPSTASH_REDIS_REST_URL = "http://localhost";
  process.env.UPSTASH_REDIS_REST_TOKEN = "t";
});

describe("storage", () => {
  it("moves the old document over once, and leaves it alone", async () => {
    const old: AppState = {
      ...withCase("mine", T1),
      solves: { a1: { caseId: "PLL-T", sessionId: "default", ms: 900, at: T1 } },
    };
    const text = JSON.stringify(old);
    db.set(OLD, text);
    const first = await server();
    expect(await first.readState()).toEqual(old);
    expect(db.get(OLD)).toBe(text);
    await first.writeNewest(withCase("newer", T2));
    // A later server must not bring the old version back.
    const later = await server();
    expect((await later.readState()).cases["PLL-T"].notes).toBe("newer");
    expect(Object.keys((await later.readState()).solves)).toEqual(["a1"]);
    expect(db.get(OLD)).toBe(text);
  });
  it("reads old data that was saved before times existed", async () => {
    db.set(OLD, JSON.stringify({ version: 1, cases: { "OLL-1": { status: "green", updatedAt: T1 } }, trainer: null }));
    expect((await (await server()).readState()).cases["OLL-1"].status).toBe("green");
  });
  it("starts empty", async () => {
    expect(await (await server()).readState()).toEqual(emptyState());
  });
  it("keeps the newest version of each thing and reports it back", async () => {
    const s = await server();
    expect(await s.writeNewest(withCase("second", T2))).toEqual(emptyState());
    expect(await s.writeNewest(withCase("first", T1))).toEqual(withCase("second", T2));
    expect((await s.readState()).cases["PLL-T"].notes).toBe("second");
    expect(await s.writeNewest(withCase("third", T3))).toEqual(emptyState());
    expect((await s.readState()).cases["PLL-T"].notes).toBe("third");
  });
  it("takes thousands of solves in one go", async () => {
    const solves = Object.fromEntries(
      Array.from({ length: 1234 }, (_, i) => [`s${i}`, { caseId: "PLL-T", sessionId: "default", ms: i, at: T1 }]),
    );
    const s = await server();
    await s.writeNewest({ ...emptyState(), solves });
    expect(Object.keys((await s.readState()).solves)).toHaveLength(1234);
  });
});

describe("solves in Postgres", () => {
  const solve = (ms: number, at: string, editedAt?: string) => ({
    caseId: "PLL-T",
    sessionId: "default",
    ms,
    at,
    ...(editedAt ? { editedAt } : {}),
  });
  const withSolves = (solves: AppState["solves"]): AppState => ({ ...emptyState(), solves });
  const URL = "postgres://localhost/test";
  let pg: Query;
  async function pgServer() {
    const s = await server();
    (await import("@/lib/db")).setQueryForTests(pg);
    return s;
  }
  beforeEach(async () => {
    pg = await testDb();
    process.env.DATABASE_URL = URL;
  });
  afterEach(() => {
    delete process.env.DATABASE_URL;
  });

  it("moves Redis solves over once and keeps the Redis copy", async () => {
    delete process.env.DATABASE_URL;
    const old = { ...withCase("mine", T1), solves: { a1: solve(900, T1) } };
    await (await server()).writeNewest(old);
    process.env.DATABASE_URL = URL;
    const s = await pgServer();
    expect(await s.readState()).toEqual(old);
    const hash = db.get("oll-pll-trainer:data") as Map<string, string>;
    expect(hash.has("t:a1")).toBe(true);
    const after = { a1: solve(950, T1, T2), b2: solve(1, T2) };
    await s.writeNewest(withSolves(after));
    expect(hash.has("t:b2")).toBe(false);
    // A later server must not bring the Redis version back.
    expect((await (await pgServer()).readState()).solves).toEqual(after);
  });
  it("keeps the newest version and reports it back", async () => {
    const s = await pgServer();
    const newer = withSolves({ a1: solve(2, T1, T3) });
    expect(await s.writeNewest(newer)).toEqual(emptyState());
    expect(await s.writeNewest(withSolves({ a1: solve(1, T1, T2) }))).toEqual(newer);
    expect((await s.readState()).solves).toEqual(newer.solves);
  });
  it("takes thousands of solves and can be queried by case and date", async () => {
    const s = await pgServer();
    const many = Object.fromEntries(Array.from({ length: 2345 }, (_, i) => [`s${i}`, solve(i, T1)]));
    await s.writeNewest(withSolves(many));
    const filmed = { ...solve(5, T2), recordingId: "rec1", startedAt: 1767225600000.5 };
    await s.writeNewest(withSolves({ x1: filmed, x2: { ...solve(6, T2), deleted: true } }));
    const { rows } = await pg(
      "SELECT count(*)::int AS n FROM solves WHERE case_id = 'PLL-T' AND at >= $1 AND NOT deleted",
      [T1],
    );
    expect(rows[0].n).toBe(2346);
    expect((await s.readState()).solves.x1).toEqual(filmed);
  });
  it("keeps recordings with the rest", async () => {
    const s = await pgServer();
    const rec1 = { startedAt: 1767225600000, view: "UB" as const, beeps: true, updatedAt: T1 };
    await s.writeNewest({ ...emptyState(), recordings: { rec1 } });
    expect((await s.readState()).recordings).toEqual({ rec1 });
  });
});
