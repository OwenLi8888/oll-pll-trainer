"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { STATUS_LABEL } from "@/components/StatusChip";
import { TimerPanel } from "@/components/TimerPanel";
import { aufOf } from "@/lib/cube";
import { MODES, TIMER_MODES, type TimerMode } from "@/lib/modes";
import { caseScramble, fullScramble } from "@/lib/scramble";
import { activeAlg, SEED } from "@/lib/state";
import { saveTrainer, useStore } from "@/lib/store";
import { groupKey, inScramblePool, type TrainerSettings } from "@/lib/trainer";
import { STATUSES, type Case } from "@/lib/types";

const GROUPS = [...new Set(SEED.map(groupKey))];
const toggle = <T,>(list: T[], item: T) =>
  list.includes(item) ? list.filter((x) => x !== item) : [...list, item];
const randomOf = <T,>(list: T[]) => list[Math.floor(Math.random() * list.length)];
const randomTurn = () => Math.floor(Math.random() * 4);

type Scramble = { key: string; text: string; caseId: string };

async function makeScramble(mode: TimerMode, pool: Case[], cases: Case[], settings: TrainerSettings) {
  if (mode !== "oll" && mode !== "pll") return { text: await fullScramble(), caseId: "" };
  const c = randomOf(pool);
  const random = settings.scrambleAngle === "random";
  const hidden = mode === "oll" ? randomOf(cases.filter((x) => x.set === "PLL")) : undefined;
  const text = await caseScramble(
    activeAlg(c),
    aufOf(c.turns + (random ? randomTurn() : 0)),
    random ? aufOf(randomTurn()) : "",
    hidden?.jpermAlg,
  );
  return { text, caseId: c.id };
}

export default function TimerPage() {
  const { cases, trainerSettings: settings, canWrite, sync } = useStore();
  if (sync === "loading") return <main className="p-4 text-muted">Loading</main>;
  return (
    <main className="mx-auto flex max-w-3xl flex-col gap-4 p-4">
      <h1 className="sr-only">Timer</h1>
      {canWrite ? (
        <Solving cases={cases} settings={settings} />
      ) : (
        <p className="text-muted">Log in to use the timer.</p>
      )}
    </main>
  );
}

function Solving({ cases, settings }: { cases: Case[]; settings: TrainerSettings }) {
  const mode = settings.solveMode;
  const info = MODES[mode];
  const ofCase = mode === "oll" || mode === "pll";
  const pool = useMemo(
    () =>
      mode === "oll" || mode === "pll"
        ? cases.filter((c) => inScramblePool(c, mode, settings))
        : [],
    [cases, mode, settings],
  );
  const [count, setCount] = useState(0);
  const [scramble, setScramble] = useState<Scramble | null>(null);
  const [failed, setFailed] = useState("");

  // Anything that should bring up a new scramble. Editing a status or alg should not.
  const key = JSON.stringify([
    mode,
    count,
    ofCase && [settings.scrambleStatuses, settings.scrambleGroups, settings.scrambleAngle],
  ]);
  const latest = useRef({ pool, cases, settings });
  useEffect(() => {
    latest.current = { pool, cases, settings };
  });
  const empty = ofCase && pool.length === 0;
  useEffect(() => {
    if (empty) return;
    let cancelled = false;
    const { pool, cases, settings } = latest.current;
    makeScramble(mode, pool, cases, settings).then(
      (made) => {
        if (!cancelled) setScramble({ key, ...made });
      },
      () => {
        if (!cancelled) setFailed(key);
      },
    );
    return () => {
      cancelled = true;
    };
  }, [key, mode, empty]);

  const ready = !empty && scramble?.key === key ? scramble : null;
  const set = (patch: Partial<TrainerSettings>) => saveTrainer({ ...settings, ...patch });
  return (
    <>
      <div className="flex flex-wrap justify-center gap-2" role="group" aria-label="Kind of solve">
        {TIMER_MODES.map((m) => (
          <button
            key={m}
            className={`btn ${m === mode ? "btn-primary" : ""}`}
            aria-pressed={m === mode}
            onClick={() => set({ solveMode: m })}
          >
            {MODES[m].name}
          </button>
        ))}
      </div>
      <p className="text-center text-sm text-muted">{info.how}</p>
      <section className="panel flex flex-col items-center gap-3">
        <p
          className="min-h-16 text-center font-mono text-lg break-words"
          data-testid="scramble"
          data-ready={ready !== null}
        >
          {empty
            ? "No cases match these settings."
            : (ready?.text ??
              (failed === key ? "Could not make a scramble. Try again." : "Making a scramble"))}
        </p>
        <button className="btn" onClick={() => setCount(count + 1)}>
          New scramble
        </button>
      </section>
      <TimerPanel
        key={mode}
        mode={mode}
        caseId={ready?.caseId ?? ""}
        scramble={ready?.text}
        enabled={ready !== null}
        settings={settings}
        onDone={() => setCount((n) => n + 1)}
      />
      <section className="panel grid gap-4 text-sm sm:grid-cols-2" aria-label="Timer settings">
        <label className="flex min-h-9 items-center gap-2">
          <input
            type="checkbox"
            className="size-5"
            checked={settings.showTime}
            onChange={() => set({ showTime: !settings.showTime })}
          />
          Show time while solving
        </label>
        {info.stages.length > 1 && (
          <label className="flex min-h-9 items-center gap-2">
            <input
              type="checkbox"
              className="size-5"
              checked={settings.trackStages}
              onChange={() => set({ trackStages: !settings.trackStages })}
            />
            {`Track stages: ${info.stages.join(", ")}`}
          </label>
        )}
        {ofCase && (
          <>
            <fieldset>
              <legend className="font-medium">{`${info.name} cases to scramble`}</legend>
              {STATUSES.map((s) => (
                <label key={s} className="flex min-h-9 items-center gap-2">
                  <input
                    type="checkbox"
                    className="size-5"
                    checked={settings.scrambleStatuses.includes(s)}
                    onChange={() => set({ scrambleStatuses: toggle(settings.scrambleStatuses, s) })}
                  />
                  {STATUS_LABEL[s]}
                </label>
              ))}
            </fieldset>
            <fieldset>
              <legend className="font-medium">Orientation</legend>
              {(
                [
                  ["best", "Best angle (the one you saved)"],
                  ["random", "Random"],
                ] as const
              ).map(([value, text]) => (
                <label key={value} className="flex min-h-9 items-center gap-2">
                  <input
                    type="radio"
                    name="angle"
                    className="size-5"
                    checked={settings.scrambleAngle === value}
                    onChange={() => set({ scrambleAngle: value })}
                  />
                  {text}
                </label>
              ))}
            </fieldset>
            <details className="sm:col-span-2">
              <summary className="cursor-pointer font-medium">Groups</summary>
              <p className="text-muted">None ticked means all.</p>
              <div className="grid grid-cols-1 sm:grid-cols-2">
                {GROUPS.filter((g) => g.startsWith(info.name)).map((g) => (
                  <label key={g} className="flex min-h-9 items-center gap-2">
                    <input
                      type="checkbox"
                      className="size-5"
                      checked={settings.scrambleGroups.includes(g)}
                      onChange={() => set({ scrambleGroups: toggle(settings.scrambleGroups, g) })}
                    />
                    {g}
                  </label>
                ))}
              </div>
            </details>
          </>
        )}
      </section>
    </>
  );
}
