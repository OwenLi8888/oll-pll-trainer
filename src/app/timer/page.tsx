"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { SessionSidebar } from "@/components/SessionSidebar";
import { SolveActions } from "@/components/SolveActions";
import { STATUS_LABEL } from "@/components/StatusChip";
import { TimerBox, useTimerSession } from "@/components/TimerPanel";
import { Button } from "@/components/ui/button";
import { aufOf, readableAlg } from "@/lib/cube";
import { MODES, TIMER_MODES, type TimerMode } from "@/lib/modes";
import { caseScramble, fullScramble } from "@/lib/scramble";
import { activeAlg, SEED } from "@/lib/state";
import { saveTrainer, useStore } from "@/lib/store";
import { groupKey, inScramblePool, type TrainerSettings } from "@/lib/trainer";
import { averageOf, formatResult, formatSolve, resultOf, summarize } from "@/lib/times";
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
    await readableAlg(activeAlg(c), c.defaultAlg),
    aufOf(c.turns + (random ? randomTurn() : 0)),
    random ? aufOf(randomTurn()) : "",
    hidden?.jpermAlg,
  );
  return { text, caseId: c.id };
}

export default function TimerPage() {
  const { cases, trainerSettings: settings, canWrite, sync } = useStore();
  if (sync === "loading") return <main className="p-4 text-muted-foreground">Loading</main>;
  return (
    // On a laptop everything fits the window; only the list of times scrolls.
    <main className="p-3 lg:h-[calc(100dvh-var(--nav-h))] lg:overflow-hidden">
      <h1 className="sr-only">Timer</h1>
      {canWrite ? (
        <Solving cases={cases} settings={settings} />
      ) : (
        <p className="text-muted-foreground">Log in to use the timer.</p>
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

  const [solving, setSolving] = useState(false);
  useEffect(() => {
    document.documentElement.toggleAttribute("data-solving", solving);
    return () => document.documentElement.removeAttribute("data-solving");
  }, [solving]);
  const [choosing, setChoosing] = useState(false);
  const { inSession, last } = useTimerSession({ mode, settings });
  const results = useMemo(() => inSession.map(resultOf), [inSession]);
  const stats = useMemo(() => summarize(results), [results]);
  const currentAo12 = results.length < 12 ? null : averageOf(results.slice(-12));

  const ready = !empty && scramble?.key === key ? scramble : null;
  const set = (patch: Partial<TrainerSettings>) => saveTrainer({ ...settings, ...patch });
  const hide = solving ? "invisible" : "";
  const check = (label: string, checked: boolean, change: () => void) => (
    <label key={label} className="flex min-h-6 items-center gap-2">
      <input type="checkbox" className="size-4 shrink-0" checked={checked} onChange={change} />
      {label}
    </label>
  );
  return (
    <div className="grid gap-3 lg:h-full lg:grid-cols-[17rem_minmax(0,1fr)] lg:grid-rows-[auto_minmax(0,1fr)]">
      <section
        className={`panel flex flex-col items-center gap-2 p-3 lg:col-start-2 ${hide}`}
        data-testid="scramble-bar"
      >
        <div className="flex flex-wrap items-center justify-center gap-2">
          <div className="flex flex-wrap justify-center gap-1" role="group" aria-label="Kind of solve">
            {TIMER_MODES.map((m) => (
              <Button
                key={m}
                variant={m === mode ? "default" : "outline"}
                aria-pressed={m === mode}
                onClick={() => set({ solveMode: m })}
              >
                {MODES[m].name}
              </Button>
            ))}
          </div>
          <Button variant="outline" onClick={() => setCount(count + 1)}>
            New scramble
          </Button>
        </div>
        <p
          className="text-center font-mono text-xl leading-snug font-medium break-words xl:text-3xl"
          data-testid="scramble"
          data-ready={ready !== null}
        >
          {empty
            ? "No cases match these settings."
            : (ready?.text ??
              (failed === key ? "Could not make a scramble. Try again." : "Making a scramble"))}
        </p>
      </section>

      <aside
        className={`order-3 min-h-0 lg:order-none lg:col-start-1 lg:row-span-2 lg:row-start-1 ${hide}`}
        data-testid="left-panel"
      >
        <SessionSidebar key={mode} mode={mode} settings={settings} />
      </aside>

      <section className="flex min-h-0 flex-col items-center gap-1 lg:col-start-2">
        <div className="min-h-0 w-full flex-1">
          <TimerBox
            key={mode}
            large
            mode={mode}
            caseId={ready?.caseId ?? ""}
            scramble={ready?.text}
            enabled={ready !== null}
            settings={settings}
            onActive={setSolving}
            onDone={() => setCount((n) => n + 1)}
          />
        </div>
        <div className={`flex flex-col items-center gap-1 ${hide}`}>
          <p className="text-2xl tabular-nums xl:text-4xl">{`ao5: ${formatResult(stats.currentAo5)}`}</p>
          <p className="text-2xl tabular-nums xl:text-4xl">{`ao12: ${formatResult(currentAo12)}`}</p>
          <div className="min-h-8">
            {last && (
              <span className="flex items-center gap-2 text-sm" data-testid="last-solve">
                {`Last: ${formatSolve(last)}`}
                <SolveActions solve={last} />
              </span>
            )}
          </div>
          <p className="min-h-5 text-sm text-muted-foreground tabular-nums" data-testid="last-splits">
            {last?.splits?.map((t, i) => `${info.stages[i]} ${formatResult(t)}`).join(", ")}
          </p>
        </div>
        <div
          className={`relative flex flex-wrap items-center justify-center gap-x-4 gap-y-1 text-sm ${hide}`}
          role="group"
          aria-label="Timer settings"
        >
          <span className="text-muted-foreground">{info.how}</span>
          {check("Show time while solving", settings.showTime, () =>
            set({ showTime: !settings.showTime }),
          )}
          {!ofCase &&
            check("15 second inspection", settings.inspection, () =>
              set({ inspection: !settings.inspection }),
            )}
          {info.stages.length > 1 &&
            check(`Time each stage: ${info.stages.join(", ")}`, settings.splitStages, () =>
              set({ splitStages: !settings.splitStages }),
            )}
          {ofCase && (
            <Button
              variant="outline"
              aria-expanded={choosing}
              onClick={() => setChoosing(!choosing)}
            >
              Scramble settings
            </Button>
          )}
          {ofCase && choosing && (
            <div
              className="panel z-10 flex flex-col gap-3 p-3 shadow-lg lg:absolute lg:bottom-full lg:mb-2 lg:w-[34rem]"
              role="dialog"
              aria-label="Scramble settings"
            >
              <div className="grid gap-3 sm:grid-cols-2">
                <fieldset>
                  <legend className="font-medium">{`${info.name} cases to scramble`}</legend>
                  {STATUSES.map((s) =>
                    check(STATUS_LABEL[s], settings.scrambleStatuses.includes(s), () =>
                      set({ scrambleStatuses: toggle(settings.scrambleStatuses, s) }),
                    ),
                  )}
                </fieldset>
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
                        name="angle"
                        className="size-4"
                        checked={settings.scrambleAngle === value}
                        onChange={() => set({ scrambleAngle: value })}
                      />
                      {text}
                    </label>
                  ))}
                </fieldset>
                <fieldset className="sm:col-span-2">
                  <legend className="font-medium">Groups (none ticked means all)</legend>
                  <div className="grid grid-cols-1 sm:grid-cols-2">
                    {GROUPS.filter((g) => g.startsWith(info.name)).map((g) =>
                      check(g, settings.scrambleGroups.includes(g), () =>
                        set({ scrambleGroups: toggle(settings.scrambleGroups, g) }),
                      ),
                    )}
                  </div>
                </fieldset>
              </div>
              <Button className="self-start" onClick={() => setChoosing(false)}>
                Done
              </Button>
            </div>
          )}
        </div>
      </section>
    </div>
  );
}
