import { Pool } from "pg";

/* Server only. Postgres (Neon on Vercel). Connects lazily so the build needs no secrets. */

export type Query = (
  text: string,
  params?: unknown[],
) => Promise<{ rows: Record<string, unknown>[] }>;

// Two servers starting at once must not create the same table together.
const LOCK = 702133;
const SCHEMA = `
  BEGIN;
  SELECT pg_advisory_xact_lock(${LOCK});
  CREATE TABLE IF NOT EXISTS solves (
    id text PRIMARY KEY,
    stamp text NOT NULL,
    at timestamptz NOT NULL,
    mode text NOT NULL,
    case_id text NOT NULL,
    session_id text NOT NULL,
    recording_id text,
    ms integer NOT NULL,
    penalty text,
    deleted boolean NOT NULL,
    data jsonb NOT NULL
  );
  CREATE INDEX IF NOT EXISTS solves_at ON solves (at);
  CREATE INDEX IF NOT EXISTS solves_case ON solves (case_id);
  CREATE INDEX IF NOT EXISTS solves_recording ON solves (recording_id);
  CREATE TABLE IF NOT EXISTS reconstructions (
    solve_id text NOT NULL,
    source text NOT NULL,
    updated_at timestamptz NOT NULL DEFAULT now(),
    confidence real NOT NULL,
    oll_case text,
    pll_case text,
    cross_ms integer,
    f2l_ms integer,
    oll_ms integer,
    pll_ms integer,
    summary jsonb NOT NULL,
    data jsonb NOT NULL,
    PRIMARY KEY (solve_id, source)
  );
  CREATE INDEX IF NOT EXISTS reconstructions_oll ON reconstructions (oll_case);
  CREATE INDEX IF NOT EXISTS reconstructions_pll ON reconstructions (pll_case);
  CREATE TABLE IF NOT EXISTS meta (name text PRIMARY KEY, value text NOT NULL);
  COMMIT;
`;

const url = () => process.env.DATABASE_URL || process.env.POSTGRES_URL;
export const dbConfigured = () => Boolean(url());

/** Makes the tables if they are missing. */
export const createSchema = (run: (sql: string) => Promise<unknown>) => run(SCHEMA);

let replacement: Query | null = null;
/** Tests put an in-process Postgres here. */
export function setQueryForTests(q: Query | null) {
  replacement = q;
}

let pool: Pool | null = null;
let ready: Promise<unknown> | null = null;
function connect(): Pool {
  if (pool) return pool;
  pool = new Pool({
    connectionString: url(),
    max: 3,
    idleTimeoutMillis: 5000,
    connectionTimeoutMillis: 10000,
  });
  // A connection that dies while idle is replaced on the next query.
  pool.on("error", () => {});
  return pool;
}

export const query: Query = async (text, params = []) => {
  if (replacement) return replacement(text, params);
  const p = connect();
  ready ??= createSchema((sql) => p.query(sql)).catch((e) => {
    ready = null; // try again next time
    throw e;
  });
  await ready;
  return p.query(text, params);
};
