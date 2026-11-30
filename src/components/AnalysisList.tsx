"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useEffect, useMemo, useState } from "react";
import { CaseName } from "@/components/SolveAnalysis";
import { SortTable, type Column } from "@/components/SortTable";
import { Button } from "@/components/ui/button";
import { SPLITS, type Split } from "@/lib/analysis";
import { FLAG_TEXT, needsReview } from "@/lib/moves";
import { bestOfEach, caseAverages, fetchListed, type CaseAverage, type Listed } from "@/lib/reconstructions";
import type { TimedSolve } from "@/lib/state";
import { useStore } from "@/lib/store";
import { averageOf, formatResult, formatSolve, meanOf, resultOf, solveMode } from "@/lib/times";

type Row = { solve: TimedSolve; r: Listed | undefined };

const caseOf = (r: Listed | undefined, set: string) =>
  r?.summary.cases.find((c) => c.caseId.startsWith(set))?.caseId ?? null;

const COLUMNS: Column<Row>[] = [
  {
    name: "Date",
    value: (x) => x.solve.at,
    cell: (x) => new Date(x.solve.at).toLocaleString(undefined, { dateStyle: "short", timeStyle: "short" }),
  },
  {
    name: "Time",
    value: (x) => resultOf(x.solve),
    cell: (x) => (
      <Link href={`/analysis/${x.solve.id}`} className="font-medium underline">
        {formatSolve(x.solve)}
      </Link>
    ),
  },
  ...SPLITS.map(
    (s): Column<Row> => ({
      name: s,
      value: (x) => x.r?.summary.splits[s] ?? null,
      cell: (x) => formatResult(x.r?.summary.splits[s] ?? null),
    }),
  ),
  ...["OLL", "PLL"].map(
    (set): Column<Row> => ({
      name: `${set} case`,
      value: (x) => caseOf(x.r, set),
      cell: (x) => {
        const id = caseOf(x.r, set);
        return id ? (
          <Link href={`/algs/${id}`} className="underline">
            <CaseName id={id} />
          </Link>
        ) : (
          "-"
        );
      },
    }),
  ),
  {
    name: "Confidence",
    value: (x) => x.r?.overallConfidence ?? null,
    cell: ({ r }) =>
      r ? (
        <span title={r.flags.map((f) => FLAG_TEXT[f] ?? f).join(", ")}>
          {`${Math.round(r.overallConfidence * 100)}%`}
          {needsReview(r) && <span className="ml-2 font-medium text-warning">Needs review</span>}
          {!needsReview(r) && r.flags.length > 0 && (
            <span className="ml-2 text-muted-foreground">
              {r.flags.map((f) => FLAG_TEXT[f] ?? f).join(", ")}
            </span>
          )}
        </span>
      ) : (
        "No moves"
      ),
  },
];

const CASE_COLUMNS: Column<CaseAverage>[] = [
  {
    name: "Case",
    value: (c) => c.caseId,
    cell: (c) => (
      <Link href={`/algs/${c.caseId}`} className="underline">
        <CaseName id={c.caseId} />
      </Link>
    ),
  },
  { name: "Solves", value: (c) => c.count, cell: (c) => c.count },
  { name: "Recognition", value: (c) => c.recognition, cell: (c) => formatResult(c.recognition) },
  { name: "Execution", value: (c) => c.execution, cell: (c) => formatResult(c.execution) },
  {
    name: "Total",
    value: (c) => c.recognition + c.execution,
    cell: (c) => formatResult(c.recognition + c.execution),
  },
];

export function AnalysisList() {
  const { solves, state, canWrite, sync } = useStore();
  const router = useRouter();
  const session = useSearchParams().get("session") ?? "all";
  const [listed, setListed] = useState<Listed[] | null>(null);
  const [error, setError] = useState("");
  const [tab, setTab] = useState<"Solves" | "Cases">("Solves");
  const [withoutMoves, setWithoutMoves] = useState(false);
  const [doubtful, setDoubtful] = useState(false);
  useEffect(() => {
    let cancelled = false;
    fetchListed().then(
      (l) => {
        if (!cancelled) setListed(l);
      },
      (e: Error) => {
        if (cancelled) return;
        setListed([]);
        setError(e.message);
      },
    );
    return () => {
      cancelled = true;
    };
  }, []);

  const best = useMemo(() => bestOfEach(listed ?? []), [listed]);
  const all = useMemo<Row[]>(
    () =>
      solves
        .filter((s) => solveMode(s) === "333" && (s.recordingId || s.scramble))
        .map((solve) => ({ solve, r: best.get(solve.id) })),
    [solves, best],
  );
  const inSession = all.filter(
    (x) =>
      (session === "all" || x.solve.recordingId === session) &&
      // Every solve of a recorded session is listed, so what is missing shows.
      (x.r || withoutMoves || x.solve.recordingId),
  );
  // Doubtful solves stay out of every average unless asked for.
  const counts = (x: Row) => x.r !== undefined && (doubtful || !needsReview(x.r));
  const counted = inSession.filter(counts);
  const caseRows = caseAverages(all.filter(counts).map((x) => x.r!));
  const recordings = Object.entries(state.recordings)
    .filter(([, r]) => !r.deleted)
    .sort((a, b) => b[1].startedAt - a[1].startedAt);

  const lines: [string, number[]][] = [
    ["Total", counted.map((x) => resultOf(x.solve))],
    ...SPLITS.map((s: Split): [string, number[]] => [
      s,
      counted.map((x) => x.r!.summary.splits[s]).filter((v): v is number => v !== null),
    ]),
  ];
  const average = (xs: number[], n: number) => (xs.length < n ? null : averageOf(xs.slice(-n)));

  if (sync === "loading" || listed === null) return <p className="text-muted-foreground">Loading</p>;
  return (
    <div className="flex flex-col gap-5">
      <div className="flex flex-wrap items-center gap-3">
        <h1 className="text-xl font-semibold">Analysis</h1>
        <select
          className="field w-auto"
          aria-label="Session"
          value={session}
          onChange={(e) =>
            router.replace(e.target.value === "all" ? "/analysis" : `/analysis?session=${e.target.value}`)
          }
        >
          <option value="all">All solves</option>
          {recordings.map(([id, r]) => (
            <option key={id} value={id}>
              {new Date(r.startedAt).toLocaleString()}
            </option>
          ))}
        </select>
        {canWrite && (
          <Button asChild className="ml-auto">
            <Link href="/record">Recorded session</Link>
          </Button>
        )}
      </div>
      {error && <p className="text-sm text-warning" role="alert">{error}</p>}

      <div className="overflow-x-auto">
        <table className="w-full max-w-2xl text-sm tabular-nums" aria-label="Averages">
          <thead>
            <tr className="border-b text-left">
              {["", "Solves", "Best", "Mean", "ao5", "ao12"].map((h) => (
                <th key={h} className="px-2 py-2 font-medium">
                  {h}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {lines.map(([name, xs]) => (
              <tr key={name} className="border-b" data-testid={`average-${name}`}>
                <td className="px-2 py-1.5">{name}</td>
                <td className="px-2 py-1.5">{xs.length}</td>
                <td className="px-2 py-1.5">{formatResult(xs.length ? Math.min(...xs) : null)}</td>
                <td className="px-2 py-1.5">{formatResult(meanOf(xs.filter(Number.isFinite)))}</td>
                <td className="px-2 py-1.5">{formatResult(average(xs, 5))}</td>
                <td className="px-2 py-1.5">{formatResult(average(xs, 12))}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-sm">
        {(["Solves", "Cases"] as const).map((name) => (
          <Button
            key={name}
            variant={tab === name ? "default" : "outline"}
            aria-pressed={tab === name}
            onClick={() => setTab(name)}
          >
            {name}
          </Button>
        ))}
        <label className="flex min-h-6 items-center gap-2">
          <input type="checkbox" className="size-4" checked={doubtful} onChange={() => setDoubtful(!doubtful)} />
          Count solves that need review
        </label>
        {session === "all" && tab === "Solves" && (
          <label className="flex min-h-6 items-center gap-2">
            <input
              type="checkbox"
              className="size-4"
              checked={withoutMoves}
              onChange={() => setWithoutMoves(!withoutMoves)}
            />
            List every full solve
          </label>
        )}
      </div>

      {tab === "Cases" ? (
        caseRows.length ? (
          <SortTable
            label="Cases"
            rows={caseRows}
            columns={CASE_COLUMNS}
            rowKey={(c) => c.caseId}
            initial="Total"
            initialDescending
          />
        ) : (
          <p className="text-muted-foreground">No cases yet. They come from every session.</p>
        )
      ) : inSession.length ? (
        <SortTable
          label="Solves"
          rows={inSession}
          columns={COLUMNS}
          rowKey={(x) => x.solve.id}
          initial="Date"
          initialDescending
        />
      ) : (
        <p className="text-muted-foreground">
          Nothing here yet. Film a recorded session, or list every full solve and type in its moves.
        </p>
      )}
    </div>
  );
}
