import { query } from "./db";
import { inChunks } from "./fields";
import { solveMode, solveStamp, type Solve } from "./times";

/* Server only. Solves as Postgres rows. `data` is the solve itself; the columns are for queries. */

const CHUNK = 1000;

const byId = (rows: Record<string, unknown>[]): Record<string, unknown> =>
  Object.fromEntries(rows.map((r) => [r.id, r.data]));

export async function allSolves() {
  return byId((await query("SELECT id, data FROM solves")).rows);
}
export async function solvesById(ids: string[]) {
  if (!ids.length) return {};
  return byId((await query("SELECT id, data FROM solves WHERE id = ANY($1)", [ids])).rows);
}
export async function solvesOfRecording(recordingId: string) {
  const sql = "SELECT id, data FROM solves WHERE recording_id = $1 AND NOT deleted";
  return byId((await query(sql, [recordingId])).rows);
}

/** Writes each solve unless the stored one is as new, so saves can arrive in any order. */
export async function putSolves(solves: Record<string, Solve>) {
  const rows = Object.entries(solves).map(([id, s]) => ({
    id,
    stamp: solveStamp(s),
    at: s.at,
    mode: solveMode(s),
    case_id: s.caseId,
    session_id: s.sessionId,
    recording_id: s.recordingId ?? null,
    ms: s.ms,
    penalty: s.penalty ?? null,
    deleted: s.deleted ?? false,
    data: s,
  }));
  for (const some of inChunks(rows, CHUNK))
    await query(
      `INSERT INTO solves (id, stamp, at, mode, case_id, session_id, recording_id, ms, penalty, deleted, data)
       SELECT id, stamp, at, mode, case_id, session_id, recording_id, ms, penalty, deleted, data
       FROM jsonb_to_recordset($1::jsonb) AS r(
         id text, stamp text, at timestamptz, mode text, case_id text, session_id text,
         recording_id text, ms integer, penalty text, deleted boolean, data jsonb)
       ON CONFLICT (id) DO UPDATE SET
         stamp = excluded.stamp, at = excluded.at, mode = excluded.mode,
         case_id = excluded.case_id, session_id = excluded.session_id,
         recording_id = excluded.recording_id, ms = excluded.ms, penalty = excluded.penalty,
         deleted = excluded.deleted, data = excluded.data
       WHERE excluded.stamp > solves.stamp`,
      [JSON.stringify(some)],
    );
}

export async function getMeta(name: string): Promise<string | null> {
  const { rows } = await query("SELECT value FROM meta WHERE name = $1", [name]);
  return (rows[0]?.value as string | undefined) ?? null;
}
export async function setMeta(name: string, value: string) {
  await query(
    `INSERT INTO meta (name, value) VALUES ($1, $2)
     ON CONFLICT (name) DO UPDATE SET value = excluded.value`,
    [name, value],
  );
}
