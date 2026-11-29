"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { CubeView } from "@/components/CubeView";
import { SessionPicker } from "@/components/SessionPicker";
import { SolveActions } from "@/components/SolveActions";
import { SolveTimer } from "@/components/SolveTimer";
import { STATUS_LABEL, StatusChip, StatusPicker } from "@/components/StatusChip";
import { aufOf, type Auf } from "@/lib/cube";
import { needs, pickCase } from "@/lib/practice";
import { activeAlg, SEED, type TimedSolve } from "@/lib/state";
import { addSolve, editCases, saveTrainer, useStore } from "@/lib/store";
import { DEFAULT_SESSION, formatResult, formatSolve, resultOf, solveMode, summarize } from "@/lib/times";
import {
  casesPerMinute,
  groupKey,
  inPool,
  MAX_SECONDS,
  MIN_SECONDS,
  secondsFor,
  shuffleBag,
  TURN_NAMES,
  turnFor,
  type TrainerSettings,
} from "@/lib/trainer";
import { STATUSES, type Case, type CaseSet, type Status } from "@/lib/types";

const GROUPS = [...new Set(SEED.map(groupKey))];
const SETS: CaseSet[] = ["OLL", "PLL"];
const toggle = <T,>(list: T[], item: T) =>
  list.includes(item) ? list.filter((x) => x !== item) : [...list, item];
const randomAuf = () => aufOf(Math.floor(Math.random() * 4));

export default function TrainPage() {
  const { cases, solves, trainerSettings: settings, canWrite, sync } = useStore();
  const drills = useMemo(() => solves.filter((s) => solveMode(s) === "drill"), [solves]);
  if (sync === "loading") return <main className="p-4 text-muted">Loading</main>;
  // Any pool change starts a fresh round; status edits made while training do not.
  const poolKey = JSON.stringify([
    settings.sets,
    settings.statuses,
    settings.groups,
    settings.only,
    settings.smart,
  ]);
  return (
    <main className="mx-auto flex max-w-3xl flex-col gap-4 p-4">
      <h1 className="sr-only">Trainer</h1>
      <div className="flex flex-wrap justify-center gap-x-6 text-sm font-medium">
        <label className="flex min-h-9 items-center gap-2">
          <input
            type="checkbox"
            className="size-5"
            checked={settings.smart}
            onChange={() => saveTrainer({ ...settings, smart: !settings.smart })}
          />
          Smart practice
        </label>
        {canWrite && (
          <label className="flex min-h-9 items-center gap-2">
            <input
              type="checkbox"
              className="size-5"
              checked={settings.timer}
              onChange={() => saveTrainer({ ...settings, timer: !settings.timer })}
            />
            Solve timer
          </label>
        )}
        {canWrite && settings.timer && (
          <label className="flex min-h-9 items-center gap-2">
            <input
              type="checkbox"
              className="size-5"
              checked={settings.showTime}
              onChange={() => saveTrainer({ ...settings, showTime: !settings.showTime })}
            />
            Show time while solving
          </label>
        )}
      </div>
      {settings.only.length > 0 && (
        <p className="flex flex-wrap items-center justify-center gap-2 text-sm" data-testid="only">
          {`Practising ${settings.only.length} picked cases. The filters below are off.`}
          <button className="btn" onClick={() => saveTrainer({ ...settings, only: [] })}>
            Use filters again
          </button>
        </p>
      )}
      <Session
        key={poolKey}
        cases={cases}
        solves={drills}
        settings={settings}
        canWrite={canWrite}
      />
      {!(settings.timer && canWrite) && <Pace settings={settings} onChange={saveTrainer} />}
      <Settings settings={settings} onChange={saveTrainer} />
    </main>
  );
}

type Round = {
  bag: string[];
  index: number;
  random: number;
  preAuf: Auf;
  step: number;
  why: string; // smart practice only
};
const newRound = (bag: string[], step: number, why = ""): Round => ({
  bag,
  why,
  index: 0,
  random: Math.random(),
  preAuf: randomAuf(),
  step,
});

function Session({
  cases,
  solves,
  settings,
  canWrite,
}: {
  cases: Case[];
  solves: TimedSolve[];
  settings: TrainerSettings;
  canWrite: boolean;
}) {
  const poolIds = useMemo(
    () => cases.filter((c) => inPool(c, settings)).map((c) => c.id),
    [cases, settings],
  );
  // Null when every case is equal. Recent enough: refreshed whenever a solve or status changes.
  const [openedAt] = useState(() => Date.now());
  const weights = useMemo(
    () => (settings.smart ? needs(cases, solves, openedAt) : null),
    [settings.smart, cases, solves, openedAt],
  );
  // Smart practice draws one case at a time, so each solve can change what comes next.
  const makeRound = useCallback(
    (step: number, avoid?: string) => {
      if (!weights) return newRound(shuffleBag(poolIds, avoid), step);
      const id = pickCase(poolIds, weights, avoid);
      return newRound(id ? [id] : [], step, id && weights.get(id)?.reason);
    },
    [poolIds, weights],
  );
  const [round, setRound] = useState<Round>(() => makeRound(0));
  const [revealedStep, setRevealedStep] = useState(-1);
  const [paused, setPaused] = useState(false);

  const current = cases.find((c) => c.id === round.bag[round.index]);

  const next = useCallback(() => {
    setRound((r) => {
      if (r.index + 1 < r.bag.length)
        return { ...r, index: r.index + 1, random: Math.random(), preAuf: randomAuf(), step: r.step + 1 };
      return makeRound(r.step + 1, r.bag[r.index]);
    });
  }, [makeRound]);
  const reveal = useCallback(
    () => setRevealedStep((s) => (s === round.step ? -1 : round.step)),
    [round.step],
  );
  const currentId = current?.id;
  const timing = settings.timer && canWrite;

  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      const el = e.target as HTMLElement;
      if (e.metaKey || e.ctrlKey || e.altKey || e.repeat) return;
      if (el.closest("input:not([type=checkbox]):not([type=radio]):not([type=range]), textarea, select")) return;
      const key = e.key.toLowerCase();
      if (e.key === " ") {
        e.preventDefault(); // also stops a focused button from firing
        if (!timing) next();
      } else if (key === "a") reveal();
      else if (key === "p") setPaused((p) => !p);
      else if (canWrite && currentId && ["1", "2", "3"].includes(key))
        editCases([currentId], { status: STATUSES[Number(key) - 1] });
    }
    // A focused button fires its click on space keyup.
    const onKeyUp = (e: KeyboardEvent) => {
      if (e.key === " " && (e.target as HTMLElement).closest("button, summary")) e.preventDefault();
    };
    window.addEventListener("keydown", onKey);
    window.addEventListener("keyup", onKeyUp);
    return () => {
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("keyup", onKeyUp);
    };
  }, [next, reveal, canWrite, currentId, timing]);

  if (!current)
    return (
      <section className="panel">
        {poolIds.length ? (
          <button className="btn" onClick={next}>
            Start
          </button>
        ) : (
          <p>No cases match these settings. Pick more sets, statuses or groups below.</p>
        )}
      </section>
    );

  const showAlg = settings.showAlg || revealedStep === round.step;
  const auf = aufOf(current.turns + turnFor(settings, round.random));
  const auto = settings.mode === "auto" && !timing;
  return (
    <section className="flex flex-col gap-3">
      <p className="text-center text-sm text-muted" data-testid="progress">
        {weights
          ? `Case ${round.step + 1}, picked because: ${round.why}`
          : `${round.index + 1} / ${round.bag.length} in this round`}
      </p>
      <div className="h-1.5">
        {auto && (
          <Countdown key={round.step} seconds={settings.seconds} paused={paused} onDone={next} />
        )}
      </div>
      <div
        onClick={auto || timing ? undefined : next}
        data-testid="stage"
        data-case={current.id}
        data-auf={auf}
        className="relative mx-auto aspect-square w-full max-w-[min(100%,60dvh)]"
      >
        <CubeView
          set={current.set}
          alg={activeAlg(current)}
          view={settings.view}
          auf={auf}
          preAuf={settings.orientation === "random" ? round.preAuf : ""}
          className="h-full w-full"
          label="Case to solve"
        />
      </div>
      {timing && <TimerPanel caseId={current.id} settings={settings} onDone={next} />}
      <div className="min-h-14 text-center" aria-live="polite">
        {showAlg && (
          <>
            <p className="font-semibold">{current.displayName}</p>
            <p className="alg text-base" data-testid="alg">
              {activeAlg(current)}
            </p>
          </>
        )}
      </div>
      <div className="flex flex-wrap justify-center gap-2">
        <button className="btn btn-primary min-w-24" onClick={next}>
          {timing ? "Skip" : "Next"}
        </button>
        <button className="btn" onClick={reveal} disabled={settings.showAlg}>
          {showAlg ? "Hide alg" : "Show alg"}
        </button>
        {auto && (
          <button className="btn" onClick={() => setPaused(!paused)}>
            {paused ? "Resume" : "Pause"}
          </button>
        )}
      </div>
      <div className="flex justify-center">
        {canWrite ? (
          <StatusPicker
            status={current.status}
            onChange={(status) => editCases([current.id], { status })}
          />
        ) : (
          <StatusChip status={current.status} name={current.displayName} />
        )}
      </div>
      <p className="hidden text-center text-xs text-muted md:block">
        {timing
          ? "Hold space, then let go: start. Any key: stop. Esc: DNF. A: show alg. 1, 2, 3: set status."
          : "Space: next. A: show alg. P: pause. 1, 2, 3: set status."}
      </p>
    </section>
  );
}

function TimerPanel({
  caseId,
  settings,
  onDone,
}: {
  caseId: string;
  settings: TrainerSettings;
  onDone: () => void;
}) {
  const { sessions, solves, cases } = useStore();
  const sessionId = sessions.some((s) => s.id === settings.sessionId)
    ? settings.sessionId
    : DEFAULT_SESSION;
  const inSession = useMemo(
    () => solves.filter((s) => s.sessionId === sessionId && solveMode(s) === "drill"),
    [solves, sessionId],
  );
  const stats = useMemo(() => summarize(inSession.map(resultOf)), [inSession]);
  const last = inSession.at(-1);
  const lastCase = last && cases.find((c) => c.id === last.caseId);
  const figures: [string, string][] = [
    ["Solves", String(stats.count)],
    ["Best", formatResult(stats.best)],
    ["Current ao5", formatResult(stats.currentAo5)],
    ["Best ao5", formatResult(stats.bestAo5)],
    ["Mean", formatResult(stats.mean)],
    ["Best mean", formatResult(stats.bestMo3)],
  ];
  return (
    <div className="flex flex-col gap-2">
      <SolveTimer
        last={last}
        showTime={settings.showTime}
        onSolve={(ms, dnf) => {
          addSolve({ caseId, sessionId, ms, ...(dnf ? { penalty: "DNF" } : {}) });
          onDone();
        }}
      />
      {last && (
        <p className="flex flex-wrap items-center justify-center gap-2 text-sm" data-testid="last-solve">
          <span>{`Last: ${formatSolve(last)}, ${lastCase?.displayName ?? last.caseId}`}</span>
          <SolveActions solve={last} />
        </p>
      )}
      <dl className="flex flex-wrap justify-center gap-x-4 gap-y-1 text-sm tabular-nums">
        {figures.map(([name, value]) => (
          <div key={name} className="flex gap-1">
            <dt className="text-muted">{name}</dt>
            <dd className="font-medium">{value}</dd>
          </div>
        ))}
      </dl>
      <div className="flex flex-wrap items-center justify-center gap-2">
        <SessionPicker
          value={sessionId}
          onChange={(id) => saveTrainer({ ...settings, sessionId: id })}
        />
        <Link href="/times" className="text-sm underline">
          All times
        </Link>
      </div>
    </div>
  );
}

function Countdown({
  seconds,
  paused,
  onDone,
}: {
  seconds: number;
  paused: boolean;
  onDone: () => void;
}) {
  const [elapsed, setElapsed] = useState(0);
  useEffect(() => {
    if (paused) return;
    let last = performance.now();
    const timer = setInterval(() => {
      const t = performance.now();
      const delta = t - last;
      last = t;
      setElapsed((e) => e + delta);
    }, 50);
    return () => clearInterval(timer);
  }, [paused]);
  const done = elapsed >= seconds * 1000;
  useEffect(() => {
    if (done) onDone();
  }, [done, onDone]);
  return (
    <div className="h-full overflow-hidden rounded-full bg-line" data-testid="countdown">
      <div
        className="h-full bg-accent"
        style={{ width: `${Math.max(0, 100 - elapsed / (seconds * 10))}%` }}
      />
    </div>
  );
}

/** How fast new cases come up. Moving a slider switches automatic mode on. */
function Pace({
  settings,
  onChange,
}: {
  settings: TrainerSettings;
  onChange: (s: TrainerSettings) => void;
}) {
  const setSeconds = (seconds: number) => onChange({ ...settings, seconds, mode: "auto" });
  const perMinute = casesPerMinute(settings.seconds);
  return (
    <section className="panel flex flex-col gap-3 text-sm" aria-label="Pace">
      <label className="flex min-h-9 items-center gap-2 font-medium">
        <input
          type="checkbox"
          className="size-5"
          checked={settings.mode === "auto"}
          onChange={() =>
            onChange({ ...settings, mode: settings.mode === "auto" ? "manual" : "auto" })
          }
        />
        Show a new case automatically
      </label>
      <label className="flex flex-col gap-1">
        {`Speed: ${settings.seconds} s per case`}
        <input
          type="range"
          aria-label="Seconds per case"
          min={MIN_SECONDS}
          max={MAX_SECONDS}
          step={0.5}
          value={settings.seconds}
          onChange={(e) => setSeconds(Number(e.target.value))}
        />
      </label>
      <label className="flex flex-col gap-1">
        {`${perMinute} cases per 60 seconds`}
        <input
          type="range"
          aria-label="Cases per 60 seconds"
          min={60 / MAX_SECONDS}
          max={60 / MIN_SECONDS}
          step={1}
          value={perMinute}
          onChange={(e) => setSeconds(secondsFor(Number(e.target.value)))}
        />
      </label>
      {settings.mode !== "auto" && (
        <p className="text-muted">Off: press space or tap the cube for the next case.</p>
      )}
    </section>
  );
}

function Settings({
  settings,
  onChange,
}: {
  settings: TrainerSettings;
  onChange: (s: TrainerSettings) => void;
}) {
  const set = (patch: Partial<TrainerSettings>) => onChange({ ...settings, ...patch });
  const check = (label: string, checked: boolean, change: () => void) => (
    <label key={label} className="flex min-h-9 items-center gap-2">
      <input type="checkbox" className="size-5" checked={checked} onChange={change} />
      {label}
    </label>
  );
  const groups = GROUPS.filter((g) => settings.sets.some((s) => g.startsWith(s)));
  return (
    <details className="panel" open>
      <summary className="cursor-pointer font-semibold">Settings</summary>
      <div className="mt-3 grid gap-4 text-sm sm:grid-cols-2">
        <fieldset>
          <legend className="font-medium">Sets</legend>
          {SETS.map((s) =>
            check(s, settings.sets.includes(s), () => {
              const sets = toggle(settings.sets, s);
              // Drop group picks from a set that is now off, or the pool would be empty.
              set({ sets, groups: settings.groups.filter((g) => sets.some((x) => g.startsWith(x))) });
            }),
          )}
        </fieldset>
        <fieldset>
          <legend className="font-medium">Statuses</legend>
          {STATUSES.map((s: Status) =>
            check(STATUS_LABEL[s], settings.statuses.includes(s), () =>
              set({ statuses: toggle(settings.statuses, s) }),
            ),
          )}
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
                name="orientation"
                className="size-5"
                checked={settings.orientation === value}
                onChange={() => set({ orientation: value })}
              />
              {text}
            </label>
          ))}
          {settings.orientation === "random" && (
            <div className="pl-7">
              {TURN_NAMES.map((name, turn) =>
                check(name, settings.turns.includes(turn), () => {
                  const turns = toggle(settings.turns, turn).sort();
                  if (turns.length) set({ turns }); // at least one has to stay
                }),
              )}
            </div>
          )}
        </fieldset>
        <fieldset>
          <legend className="font-medium">Display</legend>
          {check("Always show alg", settings.showAlg, () => set({ showAlg: !settings.showAlg }))}
          {check("3D view", settings.view === "3D", () =>
            set({ view: settings.view === "3D" ? "2D" : "3D" }),
          )}
        </fieldset>
        <details className="sm:col-span-2">
          <summary className="cursor-pointer font-medium">
            {settings.groups.length ? `Groups: ${settings.groups.length} picked` : "Groups: all"}
          </summary>
          <button className="btn my-2" onClick={() => set({ groups: [] })}>
            Use all groups
          </button>
          <div className="grid grid-cols-1 sm:grid-cols-2">
            {groups.map((g) =>
              check(g, settings.groups.includes(g), () => set({ groups: toggle(settings.groups, g) })),
            )}
          </div>
        </details>
      </div>
    </details>
  );
}
