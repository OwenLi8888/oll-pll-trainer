"use client";

import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { SolveReplay } from "@/components/SolveReplay";
import { TpsChart } from "@/components/TpsChart";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { analyze, type Analysis } from "@/lib/analysis";
import { entryText, parseEntry } from "@/lib/entry";
import { FLAG_TEXT, needsReview, type Reconstruction, type Source } from "@/lib/moves";
import { byTrust, fetchOf, remove, save } from "@/lib/reconstructions";
import { caseName, SEED, type TimedSolve } from "@/lib/state";
import { useStore } from "@/lib/store";
import { formatResult, formatSolve } from "@/lib/times";

export const SOURCE_TEXT: Record<Source, string> = {
  camera: "Camera",
  manual: "Typed in",
  smartcube: "Smart cube",
};
const SPEEDS = [0.25, 0.5, 1];

export function SolveAnalysis({ id }: { id: string }) {
  const { solves, canWrite, sync } = useStore();
  const solve = solves.find((s) => s.id === id);
  const [list, setList] = useState<Reconstruction[] | null>(null);
  const [error, setError] = useState("");
  const [picked, setPicked] = useState<Source | null>(null);
  const [editing, setEditing] = useState(false);

  const load = async () => {
    try {
      setList(byTrust(await fetchOf(id)));
      setError("");
    } catch (e) {
      setList([]);
      setError((e as Error).message);
    }
  };
  useEffect(() => {
    let cancelled = false;
    fetchOf(id).then(
      (found) => {
        if (!cancelled) setList(byTrust(found));
      },
      (e: Error) => {
        if (cancelled) return;
        setList([]);
        setError(e.message);
      },
    );
    return () => {
      cancelled = true;
    };
  }, [id]);

  if (sync === "loading" || list === null) return <p className="text-muted-foreground">Loading</p>;
  if (!solve) return <p className="text-muted-foreground">This solve does not exist.</p>;
  const shown = list.find((r) => r.source === picked) ?? list[0];
  return (
    <div className="flex flex-col gap-5">
      <div className="flex flex-wrap items-baseline gap-x-4 gap-y-1">
        <Link
          href={solve.recordingId ? `/analysis?session=${solve.recordingId}` : "/analysis"}
          className="text-sm underline"
        >
          All solves
        </Link>
        <h1 className="font-mono text-4xl font-semibold tabular-nums">{formatSolve(solve)}</h1>
        <span className="text-sm text-muted-foreground">{new Date(solve.at).toLocaleString()}</span>
      </div>
      <p className="alg" data-testid="scramble">{`Scramble: ${solve.scramble ?? "not saved"}`}</p>
      {error && <p className="text-sm text-warning" role="alert">{error}</p>}

      <div className="flex flex-wrap items-center gap-2">
        {list.length > 1 &&
          list.map((r) => (
            <Button
              key={r.source}
              variant={r.source === shown?.source ? "default" : "outline"}
              aria-pressed={r.source === shown?.source}
              onClick={() => setPicked(r.source)}
            >
              {SOURCE_TEXT[r.source]}
            </Button>
          ))}
        {shown && (
          <span className="flex flex-wrap items-center gap-x-3 text-sm" data-testid="confidence">
            {list.length === 1 && <span>{SOURCE_TEXT[shown.source]}</span>}
            <span className="tabular-nums">{`Confidence ${Math.round(shown.overallConfidence * 100)}%`}</span>
            {needsReview(shown) && <span className="font-medium text-warning">Needs review</span>}
            {shown.flags.map((f) => (
              <span key={f} className="text-warning">
                {FLAG_TEXT[f] ?? f}
              </span>
            ))}
          </span>
        )}
        {canWrite && !editing && solve.scramble && (
          <Button variant="outline" onClick={() => setEditing(true)}>
            {list.some((r) => r.source === "manual") ? "Edit the moves" : "Type in the moves"}
          </Button>
        )}
        {canWrite && shown && !editing && (
          <Button
            variant="outline"
            onClick={async () => {
              if (!window.confirm(`Delete these moves (${SOURCE_TEXT[shown.source]})?`)) return;
              try {
                await remove(id, shown.source);
                await load();
              } catch (e) {
                setError((e as Error).message);
              }
            }}
          >
            Delete these moves
          </Button>
        )}
      </div>

      {editing && (
        <MoveForm
          solve={solve}
          from={shown}
          onClose={() => setEditing(false)}
          onSaved={async () => {
            await load();
            setPicked("manual");
            setEditing(false);
          }}
        />
      )}
      {shown ? (
        <Report key={shown.source} r={shown} />
      ) : (
        !editing && <p className="text-muted-foreground">No moves for this solve yet.</p>
      )}
    </div>
  );
}

function MoveForm({
  solve,
  from,
  onClose,
  onSaved,
}: {
  solve: TimedSolve;
  from: Reconstruction | undefined;
  onClose: () => void;
  onSaved: () => Promise<void>;
}) {
  const [text, setText] = useState(() =>
    from ? entryText(from.moves, !from.flags.includes("times-estimated")) : "",
  );
  const [problem, setProblem] = useState("");
  const [busy, setBusy] = useState(false);
  const submit = async () => {
    setBusy(true);
    try {
      const { moves, estimated } = parseEntry(text, solve.ms);
      await save({
        solveId: solve.id,
        source: "manual",
        scramble: solve.scramble ?? "",
        moves,
        overallConfidence: 1,
        flags: estimated ? ["times-estimated"] : [],
      });
      await onSaved();
    } catch (e) {
      setProblem((e as Error).message);
      setBusy(false);
    }
  };
  return (
    <form
      className="panel flex flex-col gap-3"
      onSubmit={(e) => {
        e.preventDefault();
        void submit();
      }}
    >
      <label htmlFor="moves" className="font-medium">
        Moves of this solve
      </label>
      <p className="text-sm text-muted-foreground">
        Start with the rotation from white top and green front, such as z2. Add the second a move
        started at to time it, such as R@1.25. Text after // is ignored.
      </p>
      <Textarea
        id="moves"
        className="min-h-32 font-mono"
        value={text}
        spellCheck={false}
        autoCapitalize="off"
        onChange={(e) => setText(e.target.value)}
      />
      {problem && <p className="text-sm text-destructive" role="alert">{problem}</p>}
      <div className="flex gap-2">
        <Button type="submit" disabled={busy}>
          Save moves
        </Button>
        <Button type="button" variant="outline" onClick={onClose}>
          Cancel
        </Button>
      </div>
    </form>
  );
}

function Report({ r }: { r: Reconstruction }) {
  const [analysis, setAnalysis] = useState<Analysis | null>(null);
  const [problem, setProblem] = useState("");
  const [t, setT] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [speed, setSpeed] = useState(1);
  useEffect(() => {
    let cancelled = false;
    analyze(r, SEED).then(
      (a) => {
        if (!cancelled) setAnalysis(a);
      },
      (e: Error) => {
        if (!cancelled) setProblem(e.message);
      },
    );
    return () => {
      cancelled = true;
    };
  }, [r]);
  const end = analysis?.end ?? 0;
  useEffect(() => {
    if (!playing) return;
    let before: number | null = null;
    let request = requestAnimationFrame(function step(now) {
      const passed = before === null ? 0 : (now - before) * speed;
      before = now;
      setT((was) => Math.min(end, was + passed));
      request = requestAnimationFrame(step);
    });
    return () => cancelAnimationFrame(request);
  }, [playing, speed, end]);
  const atEnd = t >= end;
  const running = playing && !atEnd;
  const current = useMemo(() => r.moves.findLastIndex((m) => m.tStart <= t), [r, t]);

  if (problem) return <p className="text-destructive">{problem}</p>;
  if (!analysis) return <p className="text-muted-foreground">Working it out</p>;
  const cases = [
    ["OLL", analysis.ollCase],
    ["PLL", analysis.pllCase],
  ].map(([set, caseId]) => {
    const reached = analysis.steps.some((s) => s.name === set);
    return { set: set!, c: SEED.find((c) => c.id === caseId), reached };
  });
  return (
    <div className="flex flex-col gap-5">
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-[18rem_minmax(0,1fr)]">
        <div className="flex flex-col gap-2">
          <SolveReplay scramble={r.scramble} moves={r.moves} t={t} />
          <div className="flex flex-wrap items-center justify-center gap-2">
            <Button
              onClick={() => {
                if (atEnd) setT(0);
                setPlaying(!running);
              }}
            >
              {running ? "Pause" : "Play"}
            </Button>
            {SPEEDS.map((s) => (
              <Button
                key={s}
                size="sm"
                variant={s === speed ? "default" : "outline"}
                aria-pressed={s === speed}
                onClick={() => setSpeed(s)}
              >
                {`${s}x`}
              </Button>
            ))}
          </div>
        </div>
        <div className="flex min-w-0 flex-col gap-4">
          <TpsChart
            moves={r.moves}
            steps={analysis.steps}
            end={end}
            t={t}
            onSeek={(to) => {
              setPlaying(false);
              setT(to);
            }}
          />
          <p className="flex flex-wrap gap-x-6 gap-y-1 text-sm" data-testid="cases">
            {cases.map(({ set, c, reached }) => (
              <span key={set}>
                {`${set}: `}
                {c ? (
                  <Link className="underline" href={`/algs/${c.id}`}>
                    <CaseName id={c.id} />
                  </Link>
                ) : reached ? (
                  "skipped"
                ) : (
                  "not reached"
                )}
              </span>
            ))}
          </p>
        </div>
      </div>

      <div className="overflow-x-auto">
        <table className="w-full text-sm tabular-nums" aria-label="Steps">
          <thead>
            <tr className="border-b text-left">
              {["Step", "Recognition", "Execution", "Total", "Moves", "TPS"].map((h) => (
                <th key={h} className="px-2 py-2 font-medium">
                  {h}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {analysis.steps.map((s) => (
              <tr key={s.name} className="border-b" data-testid={`step-${s.name}`}>
                <td className="px-2 py-1.5">{s.name}</td>
                {s.to === s.from ? (
                  <td className="px-2 py-1.5 text-muted-foreground" colSpan={5}>
                    Already done
                  </td>
                ) : (
                  [
                    formatResult(s.recognition),
                    formatResult(s.execution),
                    formatResult(s.end - s.start),
                    s.moves,
                    s.tps === null ? "-" : s.tps.toFixed(1),
                  ].map((v, i) => (
                    <td key={i} className="px-2 py-1.5">
                      {v}
                    </td>
                  ))
                )}
              </tr>
            ))}
            <tr className="font-medium" data-testid="step-total">
              <td className="px-2 py-1.5">{analysis.solved ? "Solved" : "Not solved"}</td>
              <td />
              <td />
              <td className="px-2 py-1.5">{formatResult(end)}</td>
              <td className="px-2 py-1.5">{analysis.moves}</td>
              <td className="px-2 py-1.5">
                {end ? ((analysis.moves * 1000) / end).toFixed(1) : "-"}
              </td>
            </tr>
          </tbody>
        </table>
      </div>

      <section className="flex flex-col gap-2" aria-label="Moves">
        <h2 className="font-semibold">Moves</h2>
        {[...analysis.steps.filter((s) => s.to > s.from).map((s) => ({ name: s.name as string, from: s.from, to: s.to })),
          { name: "Rest", from: analysis.steps.at(-1)?.to ?? 0, to: r.moves.length },
        ]
          .filter((g) => g.to > g.from)
          .map((g) => (
            <div key={g.name} className="flex flex-wrap items-center gap-1">
              <span className="w-16 text-sm text-muted-foreground">{g.name}</span>
              {r.moves.slice(g.from, g.to).map((m, k) => {
                const i = g.from + k;
                return (
                  <button
                    key={i}
                    className={`min-h-8 rounded-md px-1.5 font-mono text-sm ${
                      i === current ? "bg-primary text-primary-foreground" : "hover:bg-muted"
                    } ${m.confidence < 0.5 ? "underline decoration-warning decoration-wavy" : ""}`}
                    title={`${(m.tStart / 1000).toFixed(2)} s, confidence ${Math.round(m.confidence * 100)}%`}
                    aria-current={i === current}
                    onClick={() => {
                      setPlaying(false);
                      setT(m.tStart);
                    }}
                  >
                    {m.move}
                  </button>
                );
              })}
            </div>
          ))}
      </section>
    </div>
  );
}

export function CaseName({ id }: { id: string }) {
  const { cases } = useStore();
  const c = cases.find((x) => x.id === id);
  return <>{c ? caseName(c) : id}</>;
}
