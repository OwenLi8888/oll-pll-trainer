import { needsReview, SOURCES, type MoveSource, type Reconstruction, type Source } from "./moves";
import type { Listed } from "./reconstructionDb";

/* Browser side of /api/solves. */

export type { Listed };

async function call(path: string, init?: RequestInit) {
  const res = await fetch(`/api/solves${path}`, { cache: "no-store", ...init });
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(body.error ?? `Failed (${res.status})`);
  return body;
}

export const fetchListed = async (): Promise<Listed[]> => (await call("")).solves;
export const fetchOf = async (solveId: string): Promise<Reconstruction[]> =>
  (await call(`?solve=${encodeURIComponent(solveId)}`)).reconstructions;
export const save = (r: Reconstruction): Promise<{ saved: Listed[] }> =>
  call("", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ solves: [r] }),
  });
export const remove = (solveId: string, source: Source) =>
  call(`?solve=${encodeURIComponent(solveId)}&source=${source}`, { method: "DELETE" });

/** What has been stored, by whichever source made it. */
export const storedSource = (source: Source): MoveSource => ({
  source,
  load: async (solveId) => (await fetchOf(solveId)).find((r) => r.source === source) ?? null,
});

const trust = (r: { source: Source }) => SOURCES.indexOf(r.source);
/** Most trusted source first. */
export const byTrust = <T extends { source: Source }>(list: T[]): T[] =>
  [...list].sort((a, b) => trust(a) - trust(b));

/** The one to use for each solve: the most trusted source. */
export function bestOfEach(list: Listed[]): Map<string, Listed> {
  const out = new Map<string, Listed>();
  for (const r of byTrust(list)) if (!out.has(r.solveId)) out.set(r.solveId, r);
  return out;
}

export type CaseAverage = { caseId: string; count: number; recognition: number; execution: number };
/** Mean recognition and execution of every case that came up. */
export function caseAverages(list: Listed[]): CaseAverage[] {
  const by = new Map<string, { recognition: number; execution: number }[]>();
  for (const { summary } of list)
    for (const c of summary.cases) by.set(c.caseId, [...(by.get(c.caseId) ?? []), c]);
  const mean = (xs: number[]) => xs.reduce((a, b) => a + b, 0) / xs.length;
  return [...by].map(([caseId, times]) => ({
    caseId,
    count: times.length,
    recognition: mean(times.map((t) => t.recognition)),
    execution: mean(times.map((t) => t.execution)),
  }));
}

export const trusted = (list: Listed[]) => list.filter((r) => !needsReview(r));
