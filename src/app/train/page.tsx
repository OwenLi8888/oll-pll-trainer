"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { CubeView } from "@/components/CubeView";
import { STATUS_LABEL, StatusChip, StatusPicker } from "@/components/StatusChip";
import { AUFS, type Auf } from "@/lib/cube";
import { activeAlg, SEED } from "@/lib/state";
import { editCases, saveTrainer, useStore } from "@/lib/store";
import {
  groupKey,
  inPool,
  MAX_SECONDS,
  MIN_SECONDS,
  shuffleBag,
  type TrainerSettings,
} from "@/lib/trainer";
import { STATUSES, type Case, type CaseSet, type Status } from "@/lib/types";

const GROUPS = [...new Set(SEED.map(groupKey))];
const SETS: CaseSet[] = ["OLL", "PLL"];
const toggle = <T,>(list: T[], item: T) =>
  list.includes(item) ? list.filter((x) => x !== item) : [...list, item];
const randomAuf = (): Auf => AUFS[Math.floor(Math.random() * 4)];

export default function TrainPage() {
  const { cases, trainerSettings: settings, canWrite, sync } = useStore();
  if (sync === "loading") return <main className="p-4 text-muted">Loading</main>;
  // Any pool change starts a fresh round; status edits made while training do not.
  const poolKey = JSON.stringify([settings.sets, settings.statuses, settings.groups]);
  return (
    <main className="mx-auto flex max-w-3xl flex-col gap-4 p-4">
      <h1 className="sr-only">Trainer</h1>
      <Session key={poolKey} cases={cases} settings={settings} canWrite={canWrite} />
      <Settings settings={settings} onChange={saveTrainer} />
    </main>
  );
}

type Round = { bag: string[]; index: number; auf: Auf; preAuf: Auf; step: number };
const newRound = (bag: string[], step: number): Round => ({
  bag,
  index: 0,
  auf: randomAuf(),
  preAuf: randomAuf(),
  step,
});

function Session({
  cases,
  settings,
  canWrite,
}: {
  cases: Case[];
  settings: TrainerSettings;
  canWrite: boolean;
}) {
  const poolIds = useMemo(
    () => cases.filter((c) => inPool(c, settings)).map((c) => c.id),
    [cases, settings],
  );
  const [round, setRound] = useState<Round>(() => newRound(shuffleBag(poolIds), 0));
  const [revealedStep, setRevealedStep] = useState(-1);
  const [paused, setPaused] = useState(false);

  const current = cases.find((c) => c.id === round.bag[round.index]);

  const next = useCallback(() => {
    setRound((r) => {
      if (r.index + 1 < r.bag.length)
        return { ...r, index: r.index + 1, auf: randomAuf(), preAuf: randomAuf(), step: r.step + 1 };
      return newRound(shuffleBag(poolIds, r.bag[r.index]), r.step + 1);
    });
  }, [poolIds]);
  const reveal = useCallback(
    () => setRevealedStep((s) => (s === round.step ? -1 : round.step)),
    [round.step],
  );
  const currentId = current?.id;

  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      const el = e.target as HTMLElement;
      if (e.metaKey || e.ctrlKey || e.altKey || e.repeat) return;
      if (el.closest("input:not([type=checkbox]):not([type=radio]):not([type=range]), textarea, select")) return;
      const key = e.key.toLowerCase();
      if (e.key === " ") {
        e.preventDefault(); // also stops a focused button from firing
        next();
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
  }, [next, reveal, canWrite, currentId]);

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
  const auto = settings.mode === "auto";
  return (
    <section className="flex flex-col gap-3">
      <p className="text-center text-sm text-muted" data-testid="progress">
        {`${round.index + 1} / ${round.bag.length} in this round`}
      </p>
      <div className="h-1.5">
        {auto && (
          <Countdown key={round.step} seconds={settings.seconds} paused={paused} onDone={next} />
        )}
      </div>
      <div
        onClick={auto ? undefined : next}
        data-testid="stage"
        data-case={current.id}
        className="relative mx-auto aspect-square w-full max-w-[min(100%,60dvh)]"
      >
        <CubeView
          set={current.set}
          alg={activeAlg(current)}
          view={settings.view}
          auf={settings.randomAuf ? round.auf : ""}
          preAuf={settings.randomAuf ? round.preAuf : ""}
          className="h-full w-full"
          label="Case to solve"
        />
      </div>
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
          Next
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
        Space: next. A: show alg. P: pause. 1, 2, 3: set status.
      </p>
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
    <div className="h-full overflow-hidden rounded-full bg-line" data-testid="countdown">
      <div
        className="h-full bg-accent"
        style={{ width: `${Math.max(0, 100 - elapsed / (seconds * 10))}%` }}
      />
    </div>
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
          <legend className="font-medium">Advance</legend>
          {(["manual", "auto"] as const).map((m) => (
            <label key={m} className="flex min-h-9 items-center gap-2">
              <input
                type="radio"
                name="mode"
                className="size-5"
                checked={settings.mode === m}
                onChange={() => set({ mode: m })}
              />
              {m === "auto" ? "Automatic" : "Manual (space or tap)"}
            </label>
          ))}
          <label className="flex flex-col gap-1">
            {`Speed: ${settings.seconds} s per case`}
            <input
              type="range"
              aria-label="Seconds per case"
              min={MIN_SECONDS}
              max={MAX_SECONDS}
              step={0.5}
              value={settings.seconds}
              disabled={settings.mode !== "auto"}
              onChange={(e) => set({ seconds: Number(e.target.value) })}
            />
          </label>
        </fieldset>
        <fieldset>
          <legend className="font-medium">Display</legend>
          {check("Random AUF", settings.randomAuf, () => set({ randomAuf: !settings.randomAuf }))}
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
