"use client";

import { SettingsIcon } from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { toast } from "sonner";
import { CubeView } from "@/components/CubeView";
import { STATUS_LABEL } from "@/components/StatusChip";
import { StatusDot } from "@/components/StatusToggles";
import { TimerBox, useTimerSession } from "@/components/TimerPanel";
import { TrainerSheet } from "@/components/TrainerSheet";
import { Button } from "@/components/ui/button";
import { aufOf, type Auf } from "@/lib/cube";
import { needs, pickCase } from "@/lib/practice";
import { activeAlg, caseName, type TimedSolve } from "@/lib/state";
import { addSolve, editCases, markSeen, saveTrainer, useStore } from "@/lib/store";
import { formatResult, MAX_SOLVE_MS, resultOf, solveMode } from "@/lib/times";
import {
  blockedBag,
  earnedGreen,
  inPool,
  reviewIds,
  shuffleBag,
  turnFor,
  type TrainerSettings,
} from "@/lib/trainer";
import { STATUSES, type Case, type Status } from "@/lib/types";

const SUMMARY_MIN = 3; // a shorter round has nothing to sum up
const MAX_NEXT_MS = 60_000; // a case up longer than this was left, not thought about
const randomAuf = () => aufOf(Math.floor(Math.random() * 4));

export default function TrainPage() {
  const { cases, solves, trainerSettings: settings, canWrite, sync } = useStore();
  const drills = useMemo(() => solves.filter((s) => solveMode(s) === "drill"), [solves]);
  const [open, setOpen] = useState(false); // the settings sheet
  const [sprint, setSprint] = useState(false);
  const [solving, setSolving] = useState(false);
  const [openedAt] = useState(() => Date.now());
  const review = useMemo(() => reviewIds(cases, openedAt), [cases, openedAt]);
  const pool = useMemo(() => cases.filter((c) => inPool(c, settings)), [cases, settings]);

  // The navigation bar lives outside this page.
  useEffect(() => {
    document.documentElement.toggleAttribute("data-sprint", sprint);
    return () => document.documentElement.removeAttribute("data-sprint");
  }, [sprint]);
  useEffect(() => {
    document.documentElement.toggleAttribute("data-solving", solving);
    return () => document.documentElement.removeAttribute("data-solving");
  }, [solving]);

  if (sync === "loading") return <main className="p-6 text-muted-foreground">Loading</main>;
  // Any pool change starts a fresh round; status edits made while training do not.
  const poolKey = JSON.stringify([
    settings.sets,
    settings.statuses,
    settings.groups,
    settings.only,
    settings.smart,
    settings.blocked,
  ]);
  return (
    <main className="relative h-[calc(100dvh-var(--nav-h))] overflow-hidden">
      <h1 className="sr-only">Trainer</h1>
      <Session
        key={poolKey}
        cases={cases}
        pool={pool}
        solves={drills}
        settings={settings}
        canWrite={canWrite}
        sprint={sprint}
        solving={solving}
        idle={open}
        onSprint={setSprint}
        onSolving={setSolving}
        onSettings={() => setOpen(true)}
      />
      <TrainerSheet
        open={open}
        onOpenChange={setOpen}
        settings={settings}
        onChange={saveTrainer}
        canWrite={canWrite}
        matching={pool.length}
        review={review}
        onStart={() => {
          setOpen(false);
          setSprint(true);
        }}
      />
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
  pool,
  solves,
  settings,
  canWrite,
  sprint,
  solving,
  idle,
  onSprint,
  onSolving,
  onSettings,
}: {
  cases: Case[];
  pool: Case[];
  solves: TimedSolve[];
  settings: TrainerSettings;
  canWrite: boolean;
  /** Started: the navigation bar is hidden and automatic cases run. */
  sprint: boolean;
  solving: boolean;
  /** The settings are open, so nothing here reacts to keys or runs. */
  idle: boolean;
  onSprint: (on: boolean) => void;
  onSolving: (on: boolean) => void;
  onSettings: () => void;
}) {
  const poolIds = useMemo(() => pool.map((c) => c.id), [pool]);
  // Null when every case is equal. Recent enough: refreshed whenever a solve or status changes.
  const [openedAt] = useState(() => Date.now());
  const weights = useMemo(
    () => (settings.smart ? needs(cases, solves, openedAt) : null),
    [settings.smart, cases, solves, openedAt],
  );
  // Smart practice draws one case at a time, so each solve can change what comes next.
  const makeRound = useCallback(
    (step: number, avoid?: string) => {
      if (!weights)
        return newRound(
          settings.blocked ? blockedBag(pool, avoid) : shuffleBag(poolIds, avoid),
          step,
        );
      const id = pickCase(poolIds, weights, avoid);
      return newRound(id ? [id] : [], step, id && weights.get(id)?.reason);
    },
    [pool, poolIds, weights, settings.blocked],
  );
  const [round, setRound] = useState<Round>(() => makeRound(0));
  const [revealedStep, setRevealedStep] = useState(-1);
  const [paused, setPaused] = useState(false);
  const [running, setRunning] = useState(false);
  const [marks, setMarks] = useState<Record<string, Status>>({}); // this round, last one per case
  const [summary, setSummary] = useState(false);
  const [askGreen, setAskGreen] = useState(-1); // the step where green needs a second look

  const current = cases.find((c) => c.id === round.bag[round.index]);
  const currentId = current?.id;
  const timing = settings.timer && canWrite;
  const auto = settings.mode === "auto" && !timing && sprint && !summary;

  // Without the timer, how long each case is up before space moves on is saved as its time.
  const timeNext = canWrite && settings.timeNext && settings.mode === "manual" && !timing;
  const { sessionId, inSession: rounds } = useTimerSession({ mode: "round", settings });
  const shownAt = useRef<number | null>(null);
  const [lastNext, setLastNext] = useState<number | null>(null);
  useEffect(() => {
    shownAt.current = summary ? null : performance.now();
  }, [round.step, summary]);
  // Time spent in the settings or away from the page is not time on the case, so it is not saved.
  useEffect(() => {
    if (idle) shownAt.current = null;
  }, [idle]);
  useEffect(() => {
    const away = () => {
      if (document.hidden) shownAt.current = null;
    };
    document.addEventListener("visibilitychange", away);
    return () => document.removeEventListener("visibilitychange", away);
  }, []);

  // The whole round is timed too, while the case clock or the solve timer is on, so rounds of
  // the same cases can be compared. Like the case clock, it stops while the settings are open
  // or the page is hidden. Automatic pace sets the time itself, so a round that used it is not saved.
  const timeRound = canWrite && (timeNext || timing);
  const roundClock = useRef({ total: 0, since: null as number | null, auto: false });
  const [roundTime, setRoundTime] = useState<{ id: string; ms: number } | null>(null);
  useEffect(() => {
    roundClock.current = {
      total: 0,
      since: idle || document.hidden ? null : performance.now(),
      auto: false,
    };
  }, [round.bag]); // eslint-disable-line react-hooks/exhaustive-deps -- only a new round restarts it
  useEffect(() => {
    const clock = roundClock.current;
    const run = !idle && !summary && !document.hidden;
    if (!run && clock.since !== null) {
      clock.total += performance.now() - clock.since;
      clock.since = null;
    } else if (run && clock.since === null) clock.since = performance.now();
  }, [idle, summary]);
  useEffect(() => {
    const onVisibility = () => {
      const clock = roundClock.current;
      if (document.hidden && clock.since !== null) {
        clock.total += performance.now() - clock.since;
        clock.since = null;
      } else if (!document.hidden && clock.since === null && !idle && !summary)
        clock.since = performance.now();
    };
    document.addEventListener("visibilitychange", onVisibility);
    return () => document.removeEventListener("visibilitychange", onVisibility);
  }, [idle, summary]);
  useEffect(() => {
    if (auto) roundClock.current.auto = true;
  }, [auto, round.bag]);

  const next = useCallback(() => {
    if (summary) {
      setSummary(false);
      setMarks({});
      setRound(makeRound(round.step + 1, round.bag[round.index]));
      return;
    }
    if (timeNext && currentId && shownAt.current !== null) {
      const ms = Math.round(performance.now() - shownAt.current);
      if (ms <= MAX_NEXT_MS) {
        addSolve({ caseId: currentId, sessionId, ms, mode: "next" });
        setLastNext(ms);
      }
    }
    shownAt.current = null; // once per case, however fast the presses come
    if (currentId && canWrite) markSeen(currentId);
    if (round.index + 1 < round.bag.length)
      setRound({
        ...round,
        index: round.index + 1,
        random: Math.random(),
        preAuf: randomAuf(),
        step: round.step + 1,
      });
    else if (!weights && round.bag.length >= SUMMARY_MIN) {
      const clock = roundClock.current;
      const ms = Math.round(clock.total + (clock.since === null ? 0 : performance.now() - clock.since));
      clock.since = null;
      clock.total = ms;
      const saved = timeRound && !clock.auto && ms > 0 && ms <= MAX_SOLVE_MS;
      setRoundTime(
        saved
          ? { id: addSolve({ caseId: "", sessionId, ms, mode: "round", count: round.bag.length }), ms }
          : null,
      );
      setSummary(true);
    } else setRound(makeRound(round.step + 1, round.bag[round.index]));
  }, [makeRound, round, summary, weights, currentId, canWrite, timeNext, timeRound, sessionId]);
  const reveal = useCallback(
    () => setRevealedStep((s) => (s === round.step ? -1 : round.step)),
    [round.step],
  );
  const setStatus = useCallback(
    (status: Status) => {
      if (!current || !canWrite || summary) return;
      // A second press on the same case means it.
      if (status === "green" && !earnedGreen(current) && askGreen !== round.step) {
        setAskGreen(round.step);
        return;
      }
      setAskGreen(-1);
      setMarks((m) => ({ ...m, [current.id]: status }));
      editCases([current.id], { status });
      toast(`${caseName(current)} → ${STATUS_LABEL[status]}`, { id: "status", duration: 1500 });
    },
    [current, canWrite, summary, askGreen, round.step],
  );

  useEffect(() => {
    if (idle) return;
    function onKey(e: KeyboardEvent) {
      if (e.metaKey || e.ctrlKey || e.altKey || e.repeat) return;
      if ((e.target as HTMLElement).closest("input, textarea, select, [role=dialog]")) return;
      const key = e.key.toLowerCase();
      if (e.key === " ") {
        e.preventDefault(); // also stops a focused button from firing
        if (!timing || summary) next();
      } else if (key === "a" && !summary) reveal();
      else if (key === "p") setPaused((p) => !p);
      else if (key === "s") onSprint(!sprint);
      else if (key === "g") onSettings();
      else if (e.key === "Escape" && sprint) onSprint(false);
      else if (["1", "2", "3"].includes(key)) setStatus(STATUSES[Number(key) - 1]);
    }
    // A focused button fires its click on space keyup.
    const onKeyUp = (e: KeyboardEvent) => {
      if (e.key === " " && (e.target as HTMLElement).closest("button")) e.preventDefault();
    };
    window.addEventListener("keydown", onKey);
    window.addEventListener("keyup", onKeyUp);
    return () => {
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("keyup", onKeyUp);
    };
  }, [idle, next, reveal, setStatus, timing, summary, sprint, onSprint, onSettings]);

  const gear = (
    <Button
      variant="ghost"
      size="icon-lg"
      className={`absolute top-3 right-4 z-10 text-muted-foreground ${solving ? "invisible" : ""}`}
      aria-label="Settings"
      onClick={onSettings}
    >
      <SettingsIcon />
    </Button>
  );

  if (!current)
    return (
      <section className="flex h-full flex-col items-center justify-center gap-4">
        {gear}
        <p>No cases match these settings.</p>
        <Button onClick={onSettings}>Open settings</Button>
      </section>
    );

  if (summary)
    return (
      <section
        className="flex h-full flex-col items-center justify-center gap-6"
        data-testid="summary"
        data-sprint={sprint}
      >
        {gear}
        <h2 className="text-2xl font-semibold">Round done</h2>
        <p className="text-muted-foreground tabular-nums">{`${round.bag.length} cases seen`}</p>
        {roundTime !== null && (
          <RoundTime {...roundTime} count={round.bag.length} rounds={rounds} />
        )}
        <ul className="flex gap-8">
          {[...STATUSES].reverse().map((s) => (
            <li key={s} className="flex items-center gap-2 text-sm tabular-nums">
              <StatusDot status={s} />
              {`${Object.values(marks).filter((m) => m === s).length} marked ${STATUS_LABEL[s]}`}
            </li>
          ))}
        </ul>
        <Button onClick={next}>Next round</Button>
      </section>
    );

  // Seeing the case early would make its recognition time meaningless.
  const covered = timing && settings.splitRecognition && !running;
  const showAlg = !covered && (settings.showAlg || revealedStep === round.step);
  const auf = aufOf(current.turns + turnFor(settings, round.random));
  return (
    <section className="flex h-full flex-col" data-testid="trainer" data-sprint={sprint}>
      {auto && (
        <Countdown
          key={round.step}
          seconds={settings.seconds}
          paused={paused || idle}
          onDone={next}
        />
      )}
      <p
        className={`absolute top-4 left-6 z-10 text-sm text-muted-foreground tabular-nums ${solving ? "invisible" : ""}`}
        data-testid="progress"
      >
        {weights ? `Case ${round.step + 1}` : `${round.index + 1} / ${round.bag.length}`}
      </p>
      {gear}
      <div className="relative min-h-0 flex-1">
        <div
          onClick={auto || timing ? undefined : next}
          data-testid="stage"
          data-case={current.id}
          data-auf={auf}
          data-covered={covered}
          className="absolute inset-0 m-auto aspect-square h-full max-w-full"
        >
          <CubeView
            set={current.set}
            alg={activeAlg(current)}
            fallback={current.defaultAlg}
            view={settings.view}
            auf={auf}
            preAuf={settings.orientation === "random" ? round.preAuf : ""}
            className={`h-full w-full ${covered ? "invisible" : ""}`}
            label="Case to solve"
          />
          {covered && (
            <div
              aria-hidden
              className="absolute inset-[14%] rounded-lg bg-muted-foreground/15"
            />
          )}
        </div>
        <div
          className="pointer-events-none absolute inset-x-0 bottom-0 z-10 flex flex-col items-center gap-2 p-4"
          aria-live="polite"
        >
          {showAlg && (
            <div
              className={`pointer-events-auto flex max-w-full flex-col items-center gap-2 rounded-xl border bg-background px-6 py-3 ${solving ? "invisible" : ""}`}
              data-testid="reveal"
            >
              <p className="text-sm text-muted-foreground">
                {caseName(current)}
                {round.why && `, picked because: ${round.why}`}
              </p>
              <p className="alg text-center text-2xl" data-testid="alg">
                {activeAlg(current)}
              </p>
              {canWrite && (
                <div className="flex gap-1" role="group" aria-label="Status">
                  {STATUSES.map((s) => (
                    <button
                      key={s}
                      className={`grid size-8 place-items-center rounded-full ${
                        s === current.status ? "ring-2 ring-ring" : ""
                      }`}
                      aria-pressed={s === current.status}
                      aria-label={STATUS_LABEL[s]}
                      onClick={() => setStatus(s)}
                    >
                      <StatusDot status={s} />
                    </button>
                  ))}
                </div>
              )}
            </div>
          )}
          {askGreen === round.step && (
            <button
              className={`pointer-events-auto rounded-md bg-background px-2 py-1 text-xs text-muted-foreground underline underline-offset-4 ${solving ? "invisible" : ""}`}
              onClick={() => setStatus("green")}
            >
              Mark green anyway?
            </button>
          )}
        </div>
      </div>
      {timing && (
        <div className="mx-auto w-full max-w-xl px-6 pb-4">
          <TimerBox
            mode="drill"
            caseId={current.id}
            settings={settings}
            enabled={!idle}
            onDone={next}
            onActive={onSolving}
            onRunning={setRunning}
          />
        </div>
      )}
      {timeNext && !summary && (
        <NextClock key={round.step} startedAt={() => shownAt.current} last={lastNext} />
      )}
      {!showAlg && !sprint && !solving && askGreen !== round.step && <Hint timing={timing} />}
    </section>
  );
}

const HINT_KEY = "ollpll.hintSeen";
const hintListeners = new Set<() => void>();
const subscribeHint = (f: () => void) => {
  hintListeners.add(f);
  return () => {
    hintListeners.delete(f);
  };
};
function hintSeen(): boolean {
  try {
    return localStorage.getItem(HINT_KEY) === "1";
  } catch {
    return true; // cannot be remembered, so do not nag
  }
}

/** The keyboard shortcuts, until they are dismissed once. */
function Hint({ timing }: { timing: boolean }) {
  const seen = useSyncExternalStore(subscribeHint, hintSeen, () => true);
  if (seen) return null;
  return (
    <div
      className="absolute bottom-4 left-1/2 z-10 flex -translate-x-1/2 items-center gap-4 rounded-xl border bg-background px-4 py-2 text-sm whitespace-nowrap text-muted-foreground"
      data-testid="hint"
    >
      {timing
        ? "Hold space and let go: start. Any key: stop. Esc: DNF. A: alg. G: settings."
        : "Space: next. A: alg. 1 2 3: status. S: start. P: pause. G: settings."}
      <Button
        variant="ghost"
        size="sm"
        onClick={() => {
          localStorage.setItem(HINT_KEY, "1");
          hintListeners.forEach((f) => f());
        }}
      >
        Got it
      </Button>
    </div>
  );
}

/** How long the round took, against the earlier rounds of its size in the session. */
function RoundTime({
  id,
  ms,
  count,
  rounds,
}: {
  id: string;
  ms: number;
  count: number;
  rounds: TimedSolve[];
}) {
  const earlier = rounds.filter((r) => r.count === count && r.id !== id);
  const best = earlier.reduce<number | null>((b, r) => Math.min(b ?? Infinity, resultOf(r)), null);
  const last = earlier.at(-1);
  const previous = last ? resultOf(last) : null;
  return (
    <div className="flex flex-col items-center gap-1 tabular-nums" data-testid="round-time">
      <p className="text-3xl font-semibold">{formatResult(ms)}</p>
      <p className="text-sm text-muted-foreground">
        {best === null
          ? `First round of ${count} in this session`
          : [
              ms < best ? "New best" : `Best ${formatResult(best)}`,
              `last ${formatResult(previous)}`,
              `${earlier.length + 1} rounds of ${count} in this session`,
            ].join(", ")}
      </p>
    </div>
  );
}

/** The time on the case so far. It runs by itself: space stops it and moves on. */
function NextClock({ startedAt, last }: { startedAt: () => number | null; last: number | null }) {
  const [elapsed, setElapsed] = useState<number | null>(0);
  useEffect(() => {
    const timer = setInterval(() => {
      const from = startedAt();
      const ms = from === null ? null : performance.now() - from;
      setElapsed(ms === null || ms > MAX_NEXT_MS ? null : ms);
    }, 50);
    return () => clearInterval(timer);
  }, [startedAt]);
  return (
    <div className="flex items-baseline justify-center gap-4 pb-2 tabular-nums" data-testid="next-clock">
      <p className="w-28 text-right text-3xl font-semibold" aria-hidden>
        {elapsed === null ? "-" : formatResult(elapsed)}
      </p>
      <p className="w-72 text-sm text-muted-foreground">
        {elapsed === null ? (
          "Not timed: the settings were open or you were away"
        ) : last === null ? (
          "Space or click: stop and next case"
        ) : (
          <span data-testid="last-next">{`Last ${formatResult(last)}`}</span>
        )}
      </p>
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
    <div className="absolute inset-x-0 top-0 z-10 h-1 bg-muted" data-testid="countdown">
      <div
        className="h-full bg-primary"
        style={{ width: `${Math.max(0, 100 - elapsed / (seconds * 10))}%` }}
      />
    </div>
  );
}
