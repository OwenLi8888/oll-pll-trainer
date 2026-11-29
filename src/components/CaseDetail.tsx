"use client";

import Link from "next/link";
import { useCallback, useRef, useState } from "react";
import type { TwistyPlayer } from "cubing/twisty";
import { CubeView } from "@/components/CubeView";
import { StatusChip, StatusPicker } from "@/components/StatusChip";
import { algFrom, aufOf, checkSameCase } from "@/lib/cube";
import { activeAlg, SEED } from "@/lib/state";
import { editCases, useStore } from "@/lib/store";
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
      <p className="mb-4 text-sm text-muted">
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
              <p className="alg">{algFrom(activeAlg(c), aufOf(c.turns))}</p>
              <span>
                <StatusChip status={c.status} name={c.displayName} />
              </span>
              {c.notes && <p className="text-sm whitespace-pre-wrap">{c.notes}</p>}
            </section>
          )}
          <section className="panel flex flex-col gap-2">
            <h2 className="font-semibold">JPerm reference</h2>
            <p className="alg">{c.jpermAlg}</p>
            {c.jpermAltAlgs.map((a) => (
              <p key={a} className="alg text-muted">
                {a}
              </p>
            ))}
          </section>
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
          U
        </button>
        <button className="btn" onClick={() => turn(3)}>
          U&apos;
        </button>
        <button className="btn" onClick={() => turn(2)}>
          U2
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
      <p className="alg" data-testid="angle-alg">
        {algFrom(activeAlg(c), auf)}
      </p>
      <p className="text-xs text-muted">
        {`Drag the cube to orbit. U, U' and U2 turn the case${canWrite ? " and save the angle" : ""}.`}
      </p>
    </section>
  );
}

function Editor({ c }: { c: Case }) {
  const [alg, setAlg] = useState(c.myAlg ?? "");
  const [name, setName] = useState(c.displayName);
  const [notes, setNotes] = useState(c.notes);
  const [warning, setWarning] = useState("");
  const [saved, setSaved] = useState("");

  function store(value: string | null, message: string) {
    editCases([c.id], { myAlg: value });
    setWarning("");
    setSaved(message);
  }
  async function saveAlg() {
    const value = alg.trim();
    setSaved("");
    if (!value) return store(null, "Using the JPerm alg.");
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
          My alg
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
            onKeyDown={(e) => e.key === "Enter" && void saveAlg()}
          />
        </label>
        <div className="flex flex-wrap gap-2">
          <button className="btn btn-primary" onClick={() => void saveAlg()}>
            Save alg
          </button>
          <button
            className="btn"
            disabled={c.myAlg === null && !alg}
            onClick={() => {
              setAlg("");
              store(null, "Using the JPerm alg.");
            }}
          >
            Reset to JPerm alg
          </button>
        </div>
        {warning && (
          <div
            role="alert"
            className="flex flex-col items-start gap-2 rounded-lg border border-amber-500 bg-amber-100 p-3 text-sm text-amber-950"
          >
            <p>{`Warning: ${warning}`}</p>
            <button
              className="btn border-amber-700 bg-white text-amber-950"
              onClick={() => store(alg.trim(), "Alg saved anyway.")}
            >
              Save anyway
            </button>
          </div>
        )}
        {saved && (
          <p role="status" className="text-sm text-muted">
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
