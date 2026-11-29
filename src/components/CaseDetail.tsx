"use client";

import Link from "next/link";
import { useCallback, useMemo, useRef, useState } from "react";
import type { TwistyPlayer } from "cubing/twisty";
import { CubeView } from "@/components/CubeView";
import { StatusChip, StatusPicker } from "@/components/StatusChip";
import { aufOf, checkSameCase } from "@/lib/cube";
import { ProgressChart } from "@/components/ProgressChart";
import { SolveActions } from "@/components/SolveActions";
import { activeAlg, chooseAlg, MAX_ALGS, removeAlg, saveAlg, SEED } from "@/lib/state";
import { editCases, useStore } from "@/lib/store";
import { formatResult, formatSolve, resultOf, solveMode, summarize } from "@/lib/times";
import type { Case } from "@/lib/types";

export function CaseDetail({ id }: { id: string }) {
  const { cases, canWrite, ready, sync } = useStore();
  const index = SEED.findIndex((s) => s.id === id);
  const c = cases[index];
  const prev = SEED[index - 1];
  const next = SEED[index + 1];

  return (
    <main className="mx-auto max-w-5xl p-4">
      <div className="mb-3 flex items-center gap-3 text-sm">
        <Link href="/algs" className="underline">
          Library
        </Link>
        <span className="ml-auto flex gap-3">
          {prev && (
            <Link href={`/algs/${prev.id}`} prefetch={false} className="underline">
              Previous
            </Link>
          )}
          {next && (
            <Link href={`/algs/${next.id}`} prefetch={false} className="underline">
              Next
            </Link>
          )}
        </span>
      </div>
      <h1 className="text-2xl font-semibold">{c.displayName}</h1>
      <p className="mb-4 text-sm text-muted-foreground">
        {`${c.set} #${c.number}, ${c.group}, JPerm name: ${c.jpermName}`}
      </p>
      <div className="grid gap-4 md:grid-cols-2">
        <Viewer key={activeAlg(c)} c={c} canWrite={canWrite} />
        <div className="flex flex-col gap-4">
          {canWrite ? (
            // Wait for the first sync so the fields do not start from stale values.
            ready && sync !== "loading" && <Editor c={c} />
          ) : (
            <section className="panel flex flex-col gap-2">
              <p className="alg">{activeAlg(c)}</p>
              <span>
                <StatusChip status={c.status} name={c.displayName} />
              </span>
              {c.notes && <p className="text-sm whitespace-pre-wrap">{c.notes}</p>}
            </section>
          )}
          <Algs c={c} canWrite={canWrite} />
          <Log c={c} canWrite={canWrite} />
        </div>
      </div>
    </main>
  );
}

function Viewer({ c, canWrite }: { c: Case; canWrite: boolean }) {
  const [tried, setTried] = useState(0); // only used when the angle cannot be saved
  const turns = canWrite ? c.turns : tried;
  const [viewKey, setViewKey] = useState(0);
  const player = useRef<TwistyPlayer | null>(null);
  const onPlayer = useCallback((p: TwistyPlayer | null) => {
    player.current = p;
  }, []);
  const auf = aufOf(turns);
  const setTurns = (t: number) => (canWrite ? editCases([c.id], { turns: t }) : setTried(t));
  const turn = (by: number) => setTurns((turns + by) % 4);

  return (
    <section className="panel flex flex-col gap-3">
      <CubeView
        key={viewKey}
        set={c.set}
        alg={activeAlg(c)}
        view="3D"
        auf={auf}
        playable
        onPlayer={onPlayer}
        className="aspect-square w-full"
        label={`${c.displayName} cube`}
      />
      <div className="flex flex-wrap gap-2">
        <button
          className="btn btn-primary"
          onClick={() => {
            player.current?.jumpToStart();
            player.current?.play();
          }}
        >
          Play
        </button>
        <button className="btn" onClick={() => turn(1)}>
          Clockwise
        </button>
        <button className="btn" onClick={() => turn(3)}>
          Counterclockwise
        </button>
        <button className="btn" onClick={() => turn(2)}>
          Flip
        </button>
        <button
          className="btn"
          onClick={() => {
            if (turns) setTurns(0);
            setViewKey((k) => k + 1);
          }}
        >
          Reset view
        </button>
      </div>
      <p className="alg" data-testid="angle-alg" data-turns={turns}>
        {activeAlg(c)}
      </p>
      <p className="text-xs text-muted-foreground">
        {`Drag the cube to orbit. The buttons turn it${canWrite ? " and save the angle" : ""}.`}
      </p>
    </section>
  );
}

/** Every alg for the case. The picked one is used on the cards, here and in the trainer. */
function Algs({ c, canWrite }: { c: Case; canWrite: boolean }) {
  const rows = [
    ...[c.jpermAlg, ...c.jpermAltAlgs].map((alg) => ({ alg, mine: false })),
    ...c.algs.map((alg) => ({ alg, mine: true })),
  ];
  return (
    <section className="panel flex flex-col gap-2">
      <h2 className="font-semibold">Algs</h2>
      <ul className="flex flex-col gap-1" data-testid="algs">
        {rows.map(({ alg, mine }) => (
          <li key={alg} className="flex items-center gap-2">
            <label className="flex min-h-9 grow items-center gap-2">
              <input
                type="radio"
                name="alg"
                className="size-5 shrink-0"
                disabled={!canWrite}
                checked={alg === activeAlg(c)}
                onChange={() => editCases([c.id], chooseAlg(c, alg))}
              />
              <span className="alg">{alg}</span>
            </label>
            <span className="text-xs text-muted-foreground">{mine ? "Mine" : "JPerm"}</span>
            {mine && canWrite && (
              <button
                className="btn min-h-8 px-2 text-xs"
                onClick={() => {
                  if (window.confirm(`Remove ${alg}?`)) editCases([c.id], removeAlg(c, alg));
                }}
              >
                Remove
              </button>
            )}
          </li>
        ))}
      </ul>
      {canWrite && c.algs.length >= MAX_ALGS && (
        <p className="text-xs text-muted-foreground">The list is full. Saving another drops the oldest.</p>
      )}
    </section>
  );
}

const LOG_SIZE = 20;

/** Trainer times on this case, newest first, across every session. */
function Log({ c, canWrite }: { c: Case; canWrite: boolean }) {
  const { solves, sessions } = useStore();
  const mine = useMemo(() => solves.filter((s) => s.caseId === c.id && solveMode(s) === "drill"), [solves, c.id]);
  const stats = useMemo(() => summarize(mine.map(resultOf)), [mine]);
  const name = (id: string) => sessions.find((s) => s.id === id)?.name;
  return (
    <section className="panel flex flex-col gap-2 text-sm" data-testid="log">
      <h2 className="text-base font-semibold">Times</h2>
      {mine.length === 0 ? (
        <p className="text-muted-foreground">No times for this case yet.</p>
      ) : (
        <>
          <p className="tabular-nums">
            {`${stats.count} solves, best ${formatResult(stats.best)}, mean ${formatResult(stats.mean)}, best ao5 ${formatResult(stats.bestAo5)}`}
          </p>
          {mine.length > 1 && <ProgressChart solves={mine} title="Progress" />}
          <ol className="flex flex-col gap-1">
            {mine
              .slice(-LOG_SIZE)
              .reverse()
              .map((s) => (
                <li key={s.id} className="flex flex-wrap items-center gap-x-3 gap-y-1">
                  <strong className="tabular-nums">{formatSolve(s)}</strong>
                  <span className="grow text-xs text-muted-foreground">
                    {`${new Date(s.at).toLocaleString(undefined, { dateStyle: "short", timeStyle: "short" })}, ${name(s.sessionId)}`}
                  </span>
                  {canWrite && <SolveActions solve={s} />}
                </li>
              ))}
          </ol>
          {mine.length > LOG_SIZE && <p className="text-xs text-muted-foreground">{`Latest ${LOG_SIZE} shown.`}</p>}
        </>
      )}
    </section>
  );
}

function Editor({ c }: { c: Case }) {
  const [alg, setAlg] = useState("");
  const [name, setName] = useState(c.displayName);
  const [notes, setNotes] = useState(c.notes);
  const [warning, setWarning] = useState("");
  const [saved, setSaved] = useState("");

  function store(value: string, message: string) {
    editCases([c.id], saveAlg(c, value));
    setAlg("");
    setWarning("");
    setSaved(message);
  }
  async function checkAndSave() {
    const value = alg.trim();
    setSaved("");
    if (!value) return;
    const check = await checkSameCase(c.set, value, c.jpermAlg);
    if (check.ok) store(value, "Alg saved. It solves this case.");
    else setWarning(check.message);
  }
  function saveName() {
    const value = name.trim() || c.jpermName;
    setName(value);
    if (value !== c.displayName) editCases([c.id], { displayName: value });
  }

  return (
    <section className="panel flex flex-col gap-4">
      <StatusPicker status={c.status} onChange={(status) => editCases([c.id], { status })} />
      <div className="flex flex-col gap-2">
        <label className="flex flex-col gap-1 text-sm">
          Add my alg
          <input
            className="field font-mono"
            value={alg}
            placeholder={c.jpermAlg}
            maxLength={500}
            spellCheck={false}
            autoCapitalize="off"
            autoCorrect="off"
            onChange={(e) => {
              setAlg(e.target.value);
              setWarning("");
              setSaved("");
            }}
            onKeyDown={(e) => e.key === "Enter" && void checkAndSave()}
          />
        </label>
        <div className="flex flex-wrap gap-2">
          <button className="btn btn-primary" disabled={!alg.trim()} onClick={() => void checkAndSave()}>
            Save alg
          </button>
        </div>
        {warning && (
          <div
            role="alert"
            className="flex flex-col items-start gap-2 rounded-lg border border-warning p-3 text-sm text-warning"
          >
            <p>{`Warning: ${warning}`}</p>
            <button
              className="btn"
              onClick={() => store(alg.trim(), "Alg saved anyway.")}
            >
              Save anyway
            </button>
          </div>
        )}
        {saved && (
          <p role="status" className="text-sm text-muted-foreground">
            {saved}
          </p>
        )}
      </div>
      <label className="flex flex-col gap-1 text-sm">
        Display name
        <input
          className="field"
          value={name}
          maxLength={100}
          onChange={(e) => setName(e.target.value)}
          onBlur={saveName}
          onKeyDown={(e) => e.key === "Enter" && saveName()}
        />
      </label>
      <label className="flex flex-col gap-1 text-sm">
        Notes
        <textarea
          className="field"
          rows={4}
          maxLength={5000}
          value={notes}
          onChange={(e) => setNotes(e.target.value)}
          onBlur={() => notes !== c.notes && editCases([c.id], { notes })}
        />
      </label>
    </section>
  );
}
