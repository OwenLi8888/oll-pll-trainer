"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { CubeView } from "@/components/CubeView";
import { STATUS_LABEL, StatusChip, StatusPicker } from "@/components/StatusChip";
import { SessionFigures, TimerBox } from "@/components/TimerPanel";
import { aufOf, type Auf } from "@/lib/cube";
import { needs, pickCase } from "@/lib/practice";
import { activeAlg, SEED, type TimedSolve } from "@/lib/state";
import { editCases, saveTrainer, useStore } from "@/lib/store";
import { solveMode } from "@/lib/times";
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
  const [sprint, setSprint] = useState(false);
  const [solving, setSolving] = useState(false);

  // The navigation bar lives outside this page.
  useEffect(() => {
    document.documentElement.toggleAttribute("data-sprint", sprint);
    return () => document.documentElement.removeAttribute("data-sprint");
  }, [sprint]);
  useEffect(() => {
    document.documentElement.toggleAttribute("data-solving", solving);
    return () => document.documentElement.removeAttribute("data-solving");
  }, [solving]);

  if (sync === "loading") return <main className="p-4 text-muted-foreground">Loading</main>;
  // Any pool change starts a fresh round; status edits made while training do not.
  const poolKey = JSON.stringify([
    settings.sets,
    settings.statuses,
    settings.groups,
    settings.only,
    settings.smart,
  ]);
  const timing = settings.timer && canWrite;
  const side = `${sprint ? "hidden" : "flex"} ${solving ? "invisible" : ""} min-h-0 flex-col`;
  return (
    // On a laptop everything fits the window; smaller screens stack and scroll.
    <main
      className={`grid gap-3 p-3 lg:h-[calc(100dvh-var(--nav-h))] lg:grid-rows-[minmax(0,1fr)] lg:overflow-hidden ${
        sprint ? "" : "lg:grid-cols-[12rem_minmax(0,1fr)_16rem]"
      }`}
    >
      <h1 className="sr-only">Trainer</h1>
      <aside className={`${side} order-2 lg:order-none`} data-testid="left-panel">
        {timing ? (
          <section className="panel p-3">
            <SessionFigures mode="drill" settings={settings} />
          </section>
        ) : (
          <Pace settings={settings} onChange={saveTrainer} />
        )}
      </aside>
      <Session
        key={poolKey}
        cases={cases}
        solves={drills}
        settings={settings}
        canWrite={canWrite}
        sprint={sprint}
        solving={solving}
        onSprint={setSprint}
        onSolving={setSolving}
      />
      <aside className={`${side} order-3 lg:order-none`} data-testid="right-panel">
        <Settings settings={settings} canWrite={canWrite} onChange={saveTrainer} />
      </aside>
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
  sprint,
  solving,
  onSprint,
  onSolving,
}: {
  cases: Case[];
  solves: TimedSolve[];
  settings: TrainerSettings;
  canWrite: boolean;
  /** Only the cube and what you need to solve are on screen. */
  sprint: boolean;
  solving: boolean;
  onSprint: (on: boolean) => void;
  onSolving: (on: boolean) => void;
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
      else if (key === "s") onSprint(!sprint);
      else if (e.key === "Escape" && sprint) onSprint(false);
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
  }, [next, reveal, canWrite, currentId, timing, sprint, onSprint]);

  if (!current)
    return (
      <section className="panel order-1 flex flex-col items-center justify-center gap-3 lg:order-none">
        {poolIds.length ? (
          <button className="btn" onClick={next}>
            Start
          </button>
        ) : (
          <p>No cases match these settings. Pick more sets, statuses or groups.</p>
        )}
        {sprint && (
          <button className="btn" onClick={() => onSprint(false)}>
            Stop sprint
          </button>
        )}
      </section>
    );

  const showAlg = settings.showAlg || revealedStep === round.step;
  const auf = aufOf(current.turns + turnFor(settings, round.random));
  const auto = settings.mode === "auto" && !timing;
  const hide = solving ? "invisible" : "";
  return (
    <section
      className="order-1 flex min-h-0 flex-col gap-2 lg:order-none lg:h-full"
      data-testid="trainer"
      data-sprint={sprint}
    >
      <p className={`text-center text-sm text-muted-foreground ${hide}`} data-testid="progress">
        {weights
          ? `Case ${round.step + 1}, picked because: ${round.why}`
          : `${round.index + 1} / ${round.bag.length} in this round`}
      </p>
      <div className="h-1.5 shrink-0">
        {auto && sprint && (
          <Countdown key={round.step} seconds={settings.seconds} paused={paused} onDone={next} />
        )}
      </div>
      <div className="relative min-h-0 lg:flex-1">
        <div
          onClick={(auto && sprint) || timing ? undefined : next}
          data-testid="stage"
          data-case={current.id}
          data-auf={auf}
          className="relative mx-auto aspect-square w-full max-w-[min(100%,60dvh)] lg:absolute lg:inset-0 lg:m-auto lg:h-full lg:w-auto lg:max-w-full"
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
      </div>
      {timing && (
        <TimerBox
          mode="drill"
          caseId={current.id}
          settings={settings}
          onDone={next}
          onActive={onSolving}
        />
      )}
      <div className="min-h-12 shrink-0 text-center" aria-live="polite">
        {showAlg && (
          <>
            <p className="text-sm font-semibold">{current.displayName}</p>
            <p className="alg" data-testid="alg">
              {activeAlg(current)}
            </p>
          </>
        )}
      </div>
      <div className={`flex shrink-0 flex-wrap items-center justify-center gap-2 ${hide}`}>
        <button
          className={`btn ${sprint ? "" : "btn-primary"}`}
          onClick={() => {
            setPaused(false);
            onSprint(!sprint);
          }}
        >
          {sprint ? "Stop sprint" : "Start sprint"}
        </button>
        <button className="btn" onClick={next}>
          {timing ? "Skip" : "Next"}
        </button>
        <button className="btn" onClick={reveal} disabled={settings.showAlg}>
          {showAlg ? "Hide alg" : "Show alg"}
        </button>
        {auto && sprint && (
          <button className="btn" onClick={() => setPaused(!paused)}>
            {paused ? "Resume" : "Pause"}
          </button>
        )}
        {!sprint &&
          (canWrite ? (
            <StatusPicker
              status={current.status}
              onChange={(status) => editCases([current.id], { status })}
            />
          ) : (
            <StatusChip status={current.status} name={current.displayName} />
          ))}
      </div>
      {!sprint && (
        <p className={`hidden shrink-0 text-center text-xs text-muted-foreground lg:block ${hide}`}>
          {timing
            ? "Hold space, let go: start. Any key: stop. Esc: DNF. A: alg. S: sprint. 1, 2, 3: status."
            : "Space: next. A: alg. S: sprint. P: pause. 1, 2, 3: status."}
        </p>
      )}
    </section>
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
    <div className="h-full overflow-hidden rounded-full bg-border" data-testid="countdown">
      <div
        className="h-full bg-primary"
        style={{ width: `${Math.max(0, 100 - elapsed / (seconds * 10))}%` }}
      />
    </div>
  );
}

/** How fast new cases come up in a sprint. Moving a slider switches automatic mode on. */
function Pace({
  settings,
  onChange,
}: {
  settings: TrainerSettings;
  onChange: (s: TrainerSettings) => void;
}) {
  const setSeconds = (seconds: number) => onChange({ ...settings, seconds, mode: "auto" });
  const perMinute = casesPerMinute(settings.seconds);
  const sliders = [
    {
      label: "Seconds per case",
      text: `Speed: ${settings.seconds} s per case`,
      range: { min: MIN_SECONDS, max: MAX_SECONDS, step: 0.5, value: settings.seconds },
      change: setSeconds,
    },
    {
      label: "Cases per 60 seconds",
      text: `${perMinute} cases per 60 seconds`,
      range: { min: 60 / MAX_SECONDS, max: 60 / MIN_SECONDS, step: 1, value: perMinute },
      change: (n: number) => setSeconds(secondsFor(n)),
    },
  ];
  return (
    <section
      className="panel flex min-h-0 flex-col gap-2 p-3 text-sm lg:max-h-[30rem] lg:flex-1"
      aria-label="Pace"
    >
      <label className="flex items-center gap-2 font-medium">
        <input
          type="checkbox"
          className="size-4 shrink-0"
          checked={settings.mode === "auto"}
          onChange={() =>
            onChange({ ...settings, mode: settings.mode === "auto" ? "manual" : "auto" })
          }
        />
        Show a new case automatically
      </label>
      <div className="flex min-h-48 flex-1 justify-around lg:min-h-0">
        {sliders.map((s) => (
          <label key={s.label} className="flex min-h-0 w-20 flex-col items-center gap-2">
            <input
              type="range"
              aria-label={s.label}
              className="range-vertical min-h-0 flex-1"
              {...s.range}
              onChange={(e) => s.change(Number(e.target.value))}
            />
            <span className="min-h-10 text-center text-xs">{s.text}</span>
          </label>
        ))}
      </div>
      <p className="text-xs text-muted-foreground">
        {settings.mode === "auto"
          ? "Starts when you start a sprint."
          : "Off: press space or tap the cube for the next case."}
      </p>
    </section>
  );
}

function Settings({
  settings,
  canWrite,
  onChange,
}: {
  settings: TrainerSettings;
  canWrite: boolean;
  onChange: (s: TrainerSettings) => void;
}) {
  const [picking, setPicking] = useState(false);
  const set = (patch: Partial<TrainerSettings>) => onChange({ ...settings, ...patch });
  const check = (label: string, checked: boolean, change: () => void) => (
    <label key={label} className="flex min-h-6 items-center gap-2">
      <input type="checkbox" className="size-4 shrink-0" checked={checked} onChange={change} />
      {label}
    </label>
  );
  const groups = GROUPS.filter((g) => settings.sets.some((s) => g.startsWith(s)));
  return (
    <section className="panel relative flex flex-col gap-2 p-3 text-sm" aria-label="Settings">
      <div>
        {check("Smart practice", settings.smart, () => set({ smart: !settings.smart }))}
        {canWrite &&
          check("Solve timer", settings.timer, () => set({ timer: !settings.timer }))}
        {canWrite &&
          settings.timer &&
          check("Show time while solving", settings.showTime, () =>
            set({ showTime: !settings.showTime }),
          )}
      </div>
      {settings.only.length > 0 && (
        <div className="flex flex-col items-start gap-1" data-testid="only">
          <p>{`Practising ${settings.only.length} picked cases. The filters are off.`}</p>
          <button className="btn min-h-8" onClick={() => set({ only: [] })}>
            Use filters again
          </button>
        </div>
      )}
      <fieldset>
        <legend className="font-medium">Cases</legend>
        <div className="flex gap-4">
          {SETS.map((s) =>
            check(s, settings.sets.includes(s), () => {
              const sets = toggle(settings.sets, s);
              // Drop group picks from a set that is now off, or the pool would be empty.
              set({ sets, groups: settings.groups.filter((g) => sets.some((x) => g.startsWith(x))) });
            }),
          )}
        </div>
        <div className="flex flex-wrap gap-x-4">
          {STATUSES.map((s: Status) =>
            check(STATUS_LABEL[s], settings.statuses.includes(s), () =>
              set({ statuses: toggle(settings.statuses, s) }),
            ),
          )}
        </div>
        <button
          className="btn mt-1 min-h-8"
          aria-expanded={picking}
          onClick={() => setPicking(!picking)}
        >
          {settings.groups.length ? `Groups: ${settings.groups.length} picked` : "Groups: all"}
        </button>
      </fieldset>
      {picking && (
        <div
          className="panel z-10 flex flex-col gap-2 p-3 shadow-lg lg:absolute lg:top-0 lg:right-0 lg:w-[30rem]"
          role="dialog"
          aria-label="Groups"
        >
          <div className="grid grid-cols-1 gap-x-3 sm:grid-cols-2">
            {groups.map((g) =>
              check(g, settings.groups.includes(g), () => set({ groups: toggle(settings.groups, g) })),
            )}
          </div>
          <div className="flex gap-2">
            <button className="btn min-h-8" onClick={() => set({ groups: [] })}>
              Use all groups
            </button>
            <button className="btn btn-primary min-h-8" onClick={() => setPicking(false)}>
              Done
            </button>
          </div>
        </div>
      )}
      <fieldset>
        <legend className="font-medium">Orientation</legend>
        {(
          [
            ["best", "Best angle (your saved one)"],
            ["random", "Random"],
          ] as const
        ).map(([value, text]) => (
          <label key={value} className="flex min-h-6 items-center gap-2">
            <input
              type="radio"
              name="orientation"
              className="size-4 shrink-0"
              checked={settings.orientation === value}
              onChange={() => set({ orientation: value })}
            />
            {text}
          </label>
        ))}
        {settings.orientation === "random" && (
          <div className="pl-6">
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
    </section>
  );
}
