"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useMemo, useState } from "react";
import { toast } from "sonner";
import { ProgressChart } from "@/components/ProgressChart";
import { SessionPicker } from "@/components/SessionPicker";
import { SolveActions } from "@/components/SolveActions";
import { SortTable, type Column } from "@/components/SortTable";
import { STATUS_LABEL, StatusChip } from "@/components/StatusChip";
import { Button } from "@/components/ui/button";
import { ALL_MODES, MODES, type Mode } from "@/lib/modes";
import { weakest } from "@/lib/practice";
import { activeAlg, caseName, type TimedSolve } from "@/lib/state";
import { editCases, moveSolves, restoreSolves, saveTrainer, useStore } from "@/lib/store";
import {
  averages,
  averageOf,
  formatResult,
  formatSolve,
  meanOf,
  MOVABLE_MODES,
  resultOf,
  rolling,
  solveMode,
  stageStats,
  summarize,
  type Result,
  type Summary,
} from "@/lib/times";
import { SETS, STATUSES, type Case, type Status } from "@/lib/types";

const TABS = ["Solves", "By case", "By session", "Graph", "Weak cases"] as const;
type Tab = (typeof TABS)[number];

// `c` is only used in modes of one case, and is missing for OLL and PLL times moved from another kind.
type SolveRow = { n: number; solve: TimedSolve; c?: Case; mo3: Result; ao5: Result; ao12: Result };
type CaseRow = { c: Case; stats: Summary; stages: Result[] };
type SessionRow = { id: string; name: string; stats: Summary };

/** Columns shared by the "By case" and "By session" tables. */
const summaryColumns = <T extends { stats: Summary }>(): Column<T>[] =>
  (
    [
      ["Best", "best"],
      ["Best average", "bestAo5"],
      ["Current average", "currentAo5"],
      ["Mean", "mean"],
      ["Best mean", "bestMo3"],
      ["Last", "last"],
    ] as const
  ).map(([name, key]) => ({
    name,
    value: (r) => r.stats[key],
    cell: (r) => formatResult(r.stats[key]),
  }));

function groupSolves(solves: TimedSolve[], key: (s: TimedSolve) => string) {
  const groups = new Map<string, number[]>();
  for (const s of solves) {
    const list = groups.get(key(s));
    if (list) list.push(resultOf(s));
    else groups.set(key(s), [resultOf(s)]);
  }
  return groups;
}

export default function TimesPage() {
  const { cases, solves, sessions, canWrite, sync, trainerSettings } = useStore();
  const [picked, setPicked] = useState<string | null>(null);
  const [pickedMode, setPickedMode] = useState<Mode | null>(null);
  const [filter, setFilter] = useState("all"); // "all", a set or a case id
  const [status, setStatus] = useState<Status | "all">("all");
  const [pickedSize, setSize] = useState<number | "all" | null>(null); // cases in a trainer round
  const [pickedTab, setTab] = useState<Tab>("Solves");
  const [selecting, setSelecting] = useState(false);
  const [selected, setSelected] = useState<ReadonlySet<string>>(new Set());

  // Different kinds of solve are never mixed. Starts on whatever was timed last.
  const last = solves.at(-1);
  const mode = pickedMode ?? (last ? solveMode(last) : "drill");
  const ofCase = MODES[mode].set !== undefined;
  const tabs = TABS.filter(
    (t) => (t !== "By case" || ofCase) && (t !== "Weak cases" || mode === "drill" || mode === "next"),
  );
  const tab = tabs.includes(pickedTab) ? pickedTab : "Solves";

  const wanted = picked ?? trainerSettings.sessionId;
  const session = wanted === "all" || sessions.some((s) => s.id === wanted) ? wanted : "all";
  const byId = useMemo(() => new Map(cases.map((c) => [c.id, c])), [cases]);
  // Rounds of different sizes are not compared, so this starts on the size of the latest round.
  const sizes = useMemo(
    () =>
      [...new Set(solves.filter((s) => solveMode(s) === "round").map((s) => s.count ?? 0))].sort(
        (a, b) => a - b,
      ),
    [solves],
  );
  const latestSize = solves.findLast((s) => solveMode(s) === "round")?.count ?? "all";
  const size =
    mode !== "round"
      ? "all"
      : pickedSize === "all" || (pickedSize !== null && sizes.includes(pickedSize))
        ? pickedSize
        : latestSize;

  // Everything except the session filter, so "By session" can compare them all.
  const matching = useMemo(
    () =>
      solves.filter((s) => {
        if (solveMode(s) !== mode) return false;
        if (size !== "all" && s.count !== size) return false;
        const c = byId.get(s.caseId);
        // Not a solve of one case, so the case filters do not apply; or a case that is not known,
        // which only "all" can include.
        if (!c) return !ofCase || (filter === "all" && status === "all");
        return (
          (filter === "all" || c.set === filter || c.id === filter) &&
          (status === "all" || c.status === status)
        );
      }),
    [solves, byId, filter, status, mode, ofCase, size],
  );
  const shown = useMemo(
    () => (session === "all" ? matching : matching.filter((s) => s.sessionId === session)),
    [matching, session],
  );
  const results = useMemo(() => shown.map(resultOf), [shown]);

  // Solves timed as the wrong kind can be moved, between kinds that are of the whole cube.
  const movable = canWrite && MOVABLE_MODES.some((m) => m === mode);
  const selectable = movable && selecting && tab === "Solves";
  // Filters can hide selected solves; only the ones in sight are moved.
  const chosen = shown.filter((s) => selected.has(s.id)).map((s) => s.id);
  function stopSelecting() {
    setSelecting(false);
    setSelected(new Set());
  }
  function moveTo(to: Mode) {
    const before = moveSolves(chosen, to);
    const n = Object.keys(before).length;
    stopSelecting();
    toast(`Moved ${n} ${n === 1 ? "solve" : "solves"} to ${MODES[to].name}`, {
      id: "moved",
      action: { label: "Undo", onClick: () => restoreSolves(before) },
    });
  }

  const solveRows = useMemo<SolveRow[]>(() => {
    const mo3 = rolling(results, 3, meanOf);
    const ao5 = rolling(results, 5, averageOf);
    const ao12 = rolling(results, 12, averageOf);
    return shown.map((solve, i) => ({
      n: i + 1,
      solve,
      c: byId.get(solve.caseId),
      mo3: mo3[i],
      ao5: ao5[i],
      ao12: ao12[i],
    }));
  }, [shown, results, byId]);
  const caseRows = useMemo<CaseRow[]>(
    () =>
      [...groupSolves(shown, (s) => s.caseId)].filter(([id]) => byId.has(id)).map(([id, xs]) => ({
        c: byId.get(id)!,
        stats: summarize(xs),
        stages: stageStats(
          shown.filter((s) => s.caseId === id),
          MODES[mode].stages,
        ).map((s) => s.mean),
      })),
    [shown, byId, mode],
  );
  const sessionRows = useMemo<SessionRow[]>(() => {
    const groups = groupSolves(matching, (s) => s.sessionId);
    return sessions.map((s) => ({ ...s, stats: summarize(groups.get(s.id) ?? []) }));
  }, [matching, sessions]);

  // Only worth columns when something was timed in stages.
  const staged = shown.some((s) => s.splits);
  const stageNames = useMemo(() => (staged ? MODES[mode].stages : []), [staged, mode]);
  const columns = useMemo(() => {
    const caseLink = (c: Case) => (
      <Link href={`/algs/${c.id}`} prefetch={false} className="underline">
        {caseName(c)}
      </Link>
    );
    const statusColumn = <T extends { c?: Case }>(): Column<T> => ({
      name: "Status",
      value: (r) => (r.c ? STATUSES.indexOf(r.c.status) : null),
      cell: ({ c }) =>
        c ? (
          <StatusChip
            status={c.status}
            name={c.displayName}
            onChange={canWrite ? (next) => editCases([c.id], { status: next }) : undefined}
          />
        ) : (
          "-"
        ),
    });
    const timeColumn = (name: string, get: (r: SolveRow) => Result): Column<SolveRow> => ({
      name,
      value: get,
      cell: (r) => formatResult(get(r)),
    });
    const solveColumns: Column<SolveRow>[] = [
      { name: "#", value: (r) => r.n, cell: (r) => r.n },
      {
        name: "Time",
        value: (r) => resultOf(r.solve),
        cell: (r) => <strong>{formatSolve(r.solve)}</strong>,
      },
      timeColumn("mo3", (r) => r.mo3),
      timeColumn("ao5", (r) => r.ao5),
      timeColumn("ao12", (r) => r.ao12),
      ...stageNames.map((name, i) =>
        timeColumn(name, (r) => r.solve.splits?.[i] ?? null),
      ),
      ...(mode === "round"
        ? [
            {
              name: "Cases",
              value: (r: SolveRow) => r.solve.count ?? null,
              cell: (r: SolveRow) => r.solve.count ?? "-",
            },
          ]
        : []),
      ...(ofCase
        ? [
            {
              name: "Case",
              value: (r: SolveRow) => r.c?.id ?? null,
              cell: (r: SolveRow) =>
                r.c ? caseLink(r.c) : <span className="text-muted-foreground">Not known</span>,
            },
            statusColumn<SolveRow>(),
          ]
        : []),
      {
        name: "Date",
        value: (r) => r.solve.at,
        cell: (r) =>
          new Date(r.solve.at).toLocaleString(undefined, { dateStyle: "short", timeStyle: "short" }),
      },
      ...(canWrite
        ? [{ name: "Edit", cell: (r: SolveRow) => <SolveActions solve={r.solve} /> }]
        : []),
      ...(mode === "drill" || mode === "next" || mode === "round"
        ? []
        : [
            {
              name: "Scramble",
              cell: (r: SolveRow) => <span className="alg">{r.solve.scramble ?? ""}</span>,
            },
          ]),
    ];
    const caseColumns: Column<CaseRow>[] = [
      { name: "Case", value: (r) => r.c.id, cell: (r) => caseLink(r.c) },
      statusColumn<CaseRow>(),
      { name: "Solves", value: (r) => r.stats.count, cell: (r) => r.stats.count },
      ...summaryColumns<CaseRow>(),
      ...stageNames.map((name, i) => ({
        name,
        value: (r: CaseRow) => r.stages[i],
        cell: (r: CaseRow) => formatResult(r.stages[i]),
      })),
      { name: "Alg", cell: (r) => <span className="alg">{activeAlg(r.c)}</span> },
    ];
    const sessionColumns: Column<SessionRow>[] = [
      { name: "Session", value: (r) => r.name, cell: (r) => r.name },
      { name: "Solves", value: (r) => r.stats.count, cell: (r) => r.stats.count },
      ...summaryColumns<SessionRow>(),
    ];
    return { solveColumns, caseColumns, sessionColumns };
  }, [canWrite, mode, ofCase, stageNames]);

  if (sync === "loading") return <main className="p-4 text-muted-foreground">Loading</main>;
  return (
    <main className="mx-auto flex max-w-7xl flex-col gap-6 px-6 pt-6 pb-16">
      <h1 className="text-2xl font-semibold">Times</h1>
      <div className="flex flex-wrap gap-2">
        <SessionPicker value={session} onChange={setPicked} allowAll />
        <select
          aria-label="Kind of solve"
          className="field w-auto"
          value={mode}
          onChange={(e) => {
            setPickedMode(e.target.value as Mode);
            stopSelecting();
          }}
        >
          {ALL_MODES.map((m) => (
            <option key={m} value={m}>
              {MODES[m].name}
            </option>
          ))}
        </select>
        {mode === "round" && (
          <select
            aria-label="Round size"
            className="field w-auto"
            value={size}
            onChange={(e) => setSize(e.target.value === "all" ? "all" : Number(e.target.value))}
          >
            <option value="all">Any size</option>
            {sizes.map((n) => (
              <option key={n} value={n}>{`${n} cases`}</option>
            ))}
          </select>
        )}
        {ofCase && (
          <>
            <select
              aria-label="Cases"
              className="field w-auto"
              value={filter}
              onChange={(e) => setFilter(e.target.value)}
            >
              <option value="all">All cases</option>
              {SETS.map((s) => (
                <option key={s} value={s}>{`All ${s}`}</option>
              ))}
              {cases.map((c) => (
                <option key={c.id} value={c.id}>
                  {caseName(c)}
                </option>
              ))}
            </select>
            <select
              aria-label="Status filter"
              className="field w-auto"
              value={status}
              onChange={(e) => setStatus(e.target.value as Status | "all")}
            >
              <option value="all">Any status</option>
              {STATUSES.map((s) => (
                <option key={s} value={s}>
                  {STATUS_LABEL[s]}
                </option>
              ))}
            </select>
          </>
        )}
      </div>

      <Stats results={results} />
      {MODES[mode].stages.length > 1 && <Stages solves={shown} stages={MODES[mode].stages} />}

      <div className="flex flex-wrap items-center gap-2">
        <div className="flex flex-wrap gap-2" role="group" aria-label="View">
          {tabs.map((t) => (
            <Button
              key={t}
              variant={t === tab ? "default" : "outline"}
              aria-pressed={t === tab}
              onClick={() => setTab(t)}
            >
              {t}
            </Button>
          ))}
        </div>
        {movable && tab === "Solves" && shown.length > 0 && (
          <Button
            variant="outline"
            className="ml-auto"
            aria-pressed={selecting}
            title="Pick solves to move to another kind, if they were timed as the wrong one"
            onClick={() => (selecting ? stopSelecting() : setSelecting(true))}
          >
            {selecting ? "Stop selecting" : "Select"}
          </Button>
        )}
      </div>
      {selectable && (
        <div
          className="sticky top-0 z-10 -mx-2 flex flex-wrap items-center gap-2 rounded-lg border bg-background px-3 py-2 text-sm"
          data-testid="move-bar"
        >
          <span className="tabular-nums">
            {chosen.length ? `${chosen.length} selected` : "Pick solves, or shift-click for a range"}
          </span>
          {MOVABLE_MODES.filter((m) => m !== mode).map((m) => (
            <Button key={m} size="sm" disabled={chosen.length === 0} onClick={() => moveTo(m)}>
              {`Move to ${MODES[m].name}`}
            </Button>
          ))}
        </div>
      )}
      {tab === "Weak cases" ? (
        <WeakCases solves={shown} />
      ) : tab === "Graph" ? (
        <section className="panel">
          <ProgressChart solves={shown} title="Progress" />
        </section>
      ) : tab !== "By session" && shown.length === 0 ? (
        <p className="text-muted-foreground">
          No times here yet.
        </p>
      ) : tab === "Solves" ? (
        <SortTable
          key="solves"
          label="Solves"
          rows={solveRows}
          columns={columns.solveColumns}
          rowKey={(r) => r.solve.id}
          initial="#"
          initialDescending
          selection={
            selectable
              ? { selected, onChange: setSelected, name: (r) => `solve ${r.n}, ${formatSolve(r.solve)}` }
              : undefined
          }
        />
      ) : tab === "By case" ? (
        <SortTable
          key="cases"
          label="Cases"
          rows={caseRows}
          columns={columns.caseColumns}
          rowKey={(r) => r.c.id}
          initial="Best"
        />
      ) : (
        <SortTable
          key="sessions"
          label="Sessions"
          rows={sessionRows}
          columns={columns.sessionColumns}
          rowKey={(r) => r.id}
          initial="Best"
        />
      )}
    </main>
  );
}

/** Judged on the solves that match the filters above. */
function WeakCases({ solves }: { solves: TimedSolve[] }) {
  const { cases, canWrite, trainerSettings } = useStore();
  const router = useRouter();
  const [openedAt] = useState(() => Date.now());
  const weak = useMemo(() => weakest(cases, solves, openedAt), [cases, solves, openedAt]);
  const byId = new Map(cases.map((c) => [c.id, c]));
  if (weak.length === 0)
    return (
      <p className="text-muted-foreground">
        Nothing weak yet. A case is listed once it has at least two times and they are slow, uneven,
        failed or old.
      </p>
    );
  return (
    <div className="flex flex-col items-start gap-3">
      <ol className="flex flex-col gap-2" data-testid="weak">
        {weak.map((n) => {
          const c = byId.get(n.id)!;
          return (
            <li key={n.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm">
              <Link href={`/algs/${c.id}`} prefetch={false} className="font-medium underline">
                {caseName(c)}
              </Link>
              <StatusChip status={c.status} name={c.displayName} />
              <span className="text-muted-foreground">{n.reason}</span>
            </li>
          );
        })}
      </ol>
      {canWrite && (
        <Button
          
          onClick={() => {
            saveTrainer({ ...trainerSettings, only: weak.map((n) => n.id) });
            router.push("/train");
          }}
        >
          Practise these
        </Button>
      )}
    </div>
  );
}

/** Where the time goes in solves that were timed stage by stage. */
function Stages({ solves, stages }: { solves: TimedSolve[]; stages: string[] }) {
  const rows = useMemo(() => stageStats(solves, stages), [solves, stages]);
  const count = rows[0].count;
  if (count === 0) return null;
  return (
    <section className="panel flex flex-col gap-2 overflow-x-auto" data-testid="stage-stats">
      <h2 className="font-semibold">{`Stages, from ${count} ${count === 1 ? "solve" : "solves"}`}</h2>
      <table className="w-full text-sm tabular-nums" aria-label="Stages">
        <thead>
          <tr className="border-b border-border text-left">
            {["Stage", "Best", "Mean", "Current ao5", "Best ao5", "Share of solve"].map((h) => (
              <th key={h} className="py-1 pr-3 font-medium whitespace-nowrap">
                {h}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.name}>
              <td className="py-1 pr-3 whitespace-nowrap">{r.name}</td>
              <td className="py-1 pr-3">{formatResult(r.best)}</td>
              <td className="py-1 pr-3 font-semibold">{formatResult(r.mean)}</td>
              <td className="py-1 pr-3">{formatResult(r.currentAo5)}</td>
              <td className="py-1 pr-3">{formatResult(r.bestAo5)}</td>
              <td className="py-1 pr-3">{r.share === null ? "-" : `${Math.round(r.share * 100)}%`}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </section>
  );
}

function Stats({ results }: { results: number[] }) {
  const rows = useMemo(() => averages(results), [results]);
  const s = useMemo(() => summarize(results), [results]);
  const totals: [string, string][] = [
    ["Solves", s.solved === s.count ? String(s.count) : `${s.solved} / ${s.count}`],
    ["Mean", formatResult(s.mean)],
    ["Best mean (mo3)", formatResult(s.bestMo3)],
    ["Deviation", formatResult(s.deviation)],
    ["Worst", formatResult(s.worst)],
  ];
  return (
    <section className="panel grid gap-4 md:grid-cols-2" data-testid="stats">
      <table className="text-sm tabular-nums" aria-label="Averages">
        <thead>
          <tr className="border-b border-border text-left">
            <th className="py-1 font-medium">Type</th>
            <th className="py-1 font-medium">Current</th>
            <th className="py-1 font-medium">Best</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.name} data-testid={`stat-${r.name}`}>
              <td className="py-1">{r.name}</td>
              <td className="py-1">{formatResult(r.current)}</td>
              <td className="py-1 font-semibold">{formatResult(r.best)}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <dl className="grid grid-cols-2 content-start gap-y-1 text-sm tabular-nums">
        {totals.map(([name, value]) => (
          <div key={name} className="contents">
            <dt className="text-muted-foreground">{name}</dt>
            <dd data-testid={`total-${name}`}>{value}</dd>
          </div>
        ))}
      </dl>
    </section>
  );
}
