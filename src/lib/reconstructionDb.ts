import { analyze, summaryOf, type Summary } from "./analysis";
import { query } from "./db";
import type { Reconstruction, Source } from "./moves";
import { SEED } from "./state";

/* Server only. Reconstructed solves, with what they come to in columns that can be queried. */

/** A reconstruction without its moves. */
export type Listed = Pick<Reconstruction, "solveId" | "source" | "overallConfidence" | "flags"> & {
  updatedAt: string;
  summary: Summary;
};

/** One per solve and source: sending it again replaces it. Throws when the moves make no sense. */
export async function putReconstruction(r: Reconstruction): Promise<Listed> {
  const summary = summaryOf(await analyze(r, SEED));
  // What the moves really do is known here, whatever the sender thought.
  const flags = r.flags.filter((f) => f !== "not-solved");
  if (!summary.solved) flags.push("not-solved");
  const data: Reconstruction = { ...r, flags };
  const caseOf = (set: string) => summary.cases.find((c) => c.caseId.startsWith(set))?.caseId ?? null;
  const ms = (v: number | null) => (v === null ? null : Math.round(v));
  const { rows } = await query(
    `INSERT INTO reconstructions
       (solve_id, source, confidence, oll_case, pll_case, cross_ms, f2l_ms, oll_ms, pll_ms, summary, data)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10::jsonb, $11::jsonb)
     ON CONFLICT (solve_id, source) DO UPDATE SET
       updated_at = now(), confidence = excluded.confidence,
       oll_case = excluded.oll_case, pll_case = excluded.pll_case,
       cross_ms = excluded.cross_ms, f2l_ms = excluded.f2l_ms,
       oll_ms = excluded.oll_ms, pll_ms = excluded.pll_ms,
       summary = excluded.summary, data = excluded.data
     RETURNING updated_at`,
    [
      r.solveId,
      r.source,
      r.overallConfidence,
      caseOf("OLL"),
      caseOf("PLL"),
      ms(summary.splits.Cross),
      ms(summary.splits.F2L),
      ms(summary.splits.OLL),
      ms(summary.splits.PLL),
      JSON.stringify(summary),
      JSON.stringify(data),
    ],
  );
  return {
    solveId: r.solveId,
    source: r.source,
    overallConfidence: r.overallConfidence,
    flags,
    updatedAt: new Date(rows[0].updated_at as string).toISOString(),
    summary,
  };
}

export async function listReconstructions(): Promise<Listed[]> {
  const { rows } = await query(
    "SELECT solve_id, source, confidence, updated_at, summary, data->'flags' AS flags FROM reconstructions",
  );
  return rows.map((r) => ({
    solveId: r.solve_id as string,
    source: r.source as Source,
    overallConfidence: Math.round((r.confidence as number) * 1e4) / 1e4, // stored as a short float
    flags: r.flags as string[],
    updatedAt: new Date(r.updated_at as string).toISOString(),
    summary: r.summary as Summary,
  }));
}

export async function reconstructionsOf(solveId: string): Promise<Reconstruction[]> {
  const { rows } = await query("SELECT data FROM reconstructions WHERE solve_id = $1", [solveId]);
  return rows.map((r) => r.data as Reconstruction);
}

export async function deleteReconstruction(solveId: string, source: string) {
  await query("DELETE FROM reconstructions WHERE solve_id = $1 AND source = $2", [solveId, source]);
}
