"use client";

import { useEffect, useRef, useState } from "react";
import {
  formatResult,
  formatSolve,
  inspectionPenalty,
  inspectionText,
  MAX_SOLVE_MS,
  type Penalty,
  type Solve,
} from "@/lib/times";
import { toClock } from "@/lib/sync";

type Phase = "idle" | "inspecting" | "holding" | "ready" | "running" | "stopped";

const HOLD_MS = 300;
// Ignores the rest of the tap or key press that stopped the timer.
const SETTLE_MS = 400;
// Two presses closer than this are one press that bounced.
const BOUNCE_MS = 60;
const NO_STAGES: string[] = [];

const HINT: Record<Phase, string> = {
  idle: "Hold space or this box, let go to start",
  inspecting: "Hold when you are ready. Esc cancels.",
  holding: "Keep holding",
  ready: "Let go to start",
  running: "", // nothing under the clock during a solve
  stopped: "Saved",
};
const COLOR: Record<Phase, string> = {
  idle: "",
  inspecting: "",
  holding: "text-muted-foreground",
  ready: "text-primary",
  running: "",
  stopped: "",
};

/** Hold to arm, release to start, press anything to stop. */
export function SolveTimer({
  last,
  showTime,
  enabled,
  stages = NO_STAGES,
  inspection = false,
  onSolve,
  onEdge,
  onActive,
  onRunning,
  large = false,
  change = null,
}: {
  last: Solve | undefined;
  /** Show the clock while it runs. The result shows either way. */
  showTime: boolean;
  /** Whether a solve may start. */
  enabled: boolean;
  /** With two or more, each press ends one and the last ends the solve. */
  stages?: string[];
  /** The first press starts 15 seconds of inspection. */
  inspection?: boolean;
  /** `splits` are the ms spent on each finished stage. `startedAt` is on the app's clock. */
  onSolve: (ms: number, penalty: Penalty | undefined, splits: number[], startedAt: number) => void;
  /** Told at the very moment the clock starts and stops. */
  onEdge?: (running: boolean) => void;
  /** Told when a solve is about to start or running, and when it is over. */
  onActive?: (active: boolean) => void;
  /** Told when the clock itself starts and stops. */
  onRunning?: (running: boolean) => void;
  /** Fills its space with big numbers. */
  large?: boolean;
  /** Difference from the solve before, in ms. Only shown when large. */
  change?: number | null;
}) {
  const [phase, setPhase] = useState<Phase>("idle");
  const [shown, setShown] = useState(0);
  const [marks, setMarks] = useState<number[]>([]); // when each finished stage ended
  const onSolveRef = useRef(onSolve);
  const onEdgeRef = useRef(onEdge);
  const enabledRef = useRef(enabled);
  const stagesRef = useRef(stages);
  const inspectionRef = useRef(inspection);
  const [inspected, setInspected] = useState<number | null>(null); // ms so far
  useEffect(() => {
    onSolveRef.current = onSolve;
    onEdgeRef.current = onEdge;
    enabledRef.current = enabled;
    stagesRef.current = stages;
    inspectionRef.current = inspection;
  }, [onSolve, onEdge, enabled, stages, inspection]);
  const active = phase === "ready" || phase === "running" || inspected !== null;
  useEffect(() => {
    onActive?.(active);
    return () => onActive?.(false);
  }, [active, onActive]);
  const running = phase === "running";
  useEffect(() => {
    onRunning?.(running);
    return () => onRunning?.(false);
  }, [running, onRunning]);
  const machine = useRef<{ press: (dnf?: boolean) => void; release: () => void; abort: () => void } | null>(null);

  useEffect(() => {
    let current: Phase = "idle";
    let startedAt = 0;
    let ends: number[] = [];
    let inspectStart: number | null = null;
    let opening = false; // the press that began the inspection is still down
    let late: Penalty | undefined;
    let ticker: ReturnType<typeof setInterval> | undefined;
    const endInspection = () => {
      clearInterval(ticker);
      inspectStart = null;
      setInspected(null);
    };
    const inspect = () => {
      const from = performance.now();
      inspectStart = from;
      opening = true;
      setInspected(0);
      ticker = setInterval(() => setInspected(performance.now() - from), 100);
      go("inspecting");
    };
    let wait: ReturnType<typeof setTimeout> | undefined;
    let frame = 0;
    const go = (p: Phase) => {
      current = p;
      setPhase(p);
    };
    const tick = () => {
      setShown(performance.now() - startedAt);
      frame = requestAnimationFrame(tick);
    };
    /** Letting go early goes back to inspecting, if that is where it came from. */
    const abort = () => {
      clearTimeout(wait);
      cancelAnimationFrame(frame);
      go(inspectStart === null ? "idle" : "inspecting");
    };
    const press = (dnf = false) => {
      if (current === "idle") {
        if (!enabledRef.current) return;
        if (inspectionRef.current) return inspect();
        late = undefined;
        go("holding");
        wait = setTimeout(() => go("ready"), HOLD_MS);
      } else if (current === "inspecting") {
        go("holding");
        wait = setTimeout(() => go("ready"), HOLD_MS);
      } else if (current === "running") {
        const ms = Math.round(performance.now() - startedAt);
        const stages = stagesRef.current;
        if (!dnf && stages.length > 1) {
          if (ends.length && ms - ends[ends.length - 1] < BOUNCE_MS) return;
          ends = [...ends, ms];
          setMarks(ends);
          if (ends.length < stages.length) return;
        }
        onEdgeRef.current?.(false);
        cancelAnimationFrame(frame);
        setShown(ms);
        go("stopped");
        wait = setTimeout(() => go("idle"), SETTLE_MS);
        if (ms <= MAX_SOLVE_MS) {
          const splits = ends.map((end, i) => end - (ends[i - 1] ?? 0));
          onSolveRef.current(ms, dnf ? "DNF" : late, splits, toClock(startedAt));
        }
      }
    };
    const release = () => {
      if (opening) opening = false;
      else if (current === "holding") abort();
      else if (current === "ready") {
        startedAt = performance.now();
        onEdgeRef.current?.(true);
        if (inspectStart !== null) {
          late = inspectionPenalty(startedAt - inspectStart);
          endInspection();
        }
        setShown(0);
        ends = [];
        setMarks(ends);
        go("running");
        frame = requestAnimationFrame(tick);
      }
    };
    machine.current = { press, release, abort };

    const typing = (e: KeyboardEvent) =>
      (e.target as HTMLElement).closest(
        "input:not([type=checkbox]):not([type=radio]):not([type=range]), textarea, select",
      );
    function onKeyDown(e: KeyboardEvent) {
      if (current === "running" || current === "stopped") {
        // Nothing else on the page should react to the key that stops the timer.
        e.preventDefault();
        e.stopImmediatePropagation();
        if (e.repeat || current === "stopped") return;
        press(e.key === "Escape");
        return;
      }
      if (!enabledRef.current && current === "idle") return; // keys belong to something else
      if (e.key === "Escape" && inspectStart !== null) {
        e.preventDefault();
        endInspection();
        opening = false;
        abort();
        return;
      }
      if (e.key !== " " || e.ctrlKey || e.metaKey || e.altKey || typing(e)) return;
      e.preventDefault();
      e.stopImmediatePropagation();
      if (!e.repeat) press();
    }
    function onKeyUp(e: KeyboardEvent) {
      if (e.key !== " " || typing(e)) return;
      if (!enabledRef.current && current === "idle") return;
      e.preventDefault(); // a focused button would fire its click here
      release();
    }
    const onBlur = () => {
      if (current === "holding" || current === "ready") abort();
    };
    window.addEventListener("keydown", onKeyDown, true);
    window.addEventListener("keyup", onKeyUp, true);
    window.addEventListener("blur", onBlur);
    return () => {
      clearTimeout(wait);
      clearInterval(ticker);
      cancelAnimationFrame(frame);
      window.removeEventListener("keydown", onKeyDown, true);
      window.removeEventListener("keyup", onKeyUp, true);
      window.removeEventListener("blur", onBlur);
    };
  }, []);

  const busy = phase === "running" || phase === "stopped";
  const staged = stages.length > 1;
  const armed = phase === "holding" || phase === "ready";
  const text =
    phase === "running"
      ? showTime
        ? formatResult(shown)
        : staged
          ? stages[Math.min(marks.length, stages.length - 1)]
          : "Solving"
      : inspected !== null
        ? inspectionText(inspected)
        : armed || !last
          ? "0.00"
          : formatSolve(last);
  return (
    <div className={`flex flex-col items-center gap-1 ${large ? "h-full" : ""}`}>
      {/* While timing, the whole screen is the stop button. */}
      {busy && (
        <div
          className="fixed inset-0 z-20 touch-none select-none"
          data-testid="timer-stop"
          onPointerDown={() => machine.current?.press()}
        />
      )}
      <div
        data-testid="timer"
        data-phase={phase}
        className={`flex w-full cursor-pointer touch-none flex-col items-center justify-center select-none ${
          !large
            ? "panel min-h-24"
            : active
              ? "@container fixed inset-0 z-10 bg-background" // alone, in the middle of the screen
              : "@container min-h-32 grow"
        } ${COLOR[phase]}`}
        onContextMenu={(e) => e.preventDefault()}
        onPointerDown={(e) => {
          if (e.button !== 0) return;
          e.currentTarget.setPointerCapture(e.pointerId);
          machine.current?.press();
        }}
        onPointerUp={() => machine.current?.release()}
        onPointerCancel={() => machine.current?.abort()}
      >
        <span
          className={`font-mono font-semibold tabular-nums ${large ? "leading-none whitespace-nowrap" : "text-5xl"}`}
          // Sized so any result fits the width, and the height of a short window.
          style={
            large
              ? { fontSize: `min(15rem, 22dvh, ${Math.round(135 / Math.max(text.length, 5))}cqw)` }
              : undefined
          }
          data-testid="timer-text"
        >
          {text}
        </span>
        {large && change !== null && (phase === "idle" || phase === "stopped") && (
          <span
            className="text-2xl text-muted-foreground tabular-nums"
            data-testid="change"
          >
            {`(${change > 0 ? "+" : "-"}${formatResult(Math.abs(change))})`}
          </span>
        )}
        {/* Out of the flow while alone on screen, so the digits stay put when it goes. */}
        <span
          className={`min-h-4 text-muted-foreground ${
            !large ? "text-xs" : active ? "absolute inset-x-0 bottom-[22%] text-center text-sm" : "mt-2 text-sm"
          }`}
        >
          {HINT[phase]}
        </span>
        {staged && phase === "running" && (
          <ol className={`flex flex-wrap justify-center gap-x-4 ${
              large ? "absolute inset-x-0 bottom-[22%] text-xl" : "mt-1 text-sm"
            }`}
            data-testid="stages"
          >
            {stages.map((name, i) => (
              <li
                key={name}
                aria-current={i === marks.length ? "step" : undefined}
                className={i === marks.length ? "font-semibold text-foreground" : "text-muted-foreground"}
              >
                {name}
                {i < marks.length &&
                  (showTime ? ` ${formatResult(marks[i] - (marks[i - 1] ?? 0))}` : " done")}
              </li>
            ))}
          </ol>
        )}
      </div>
    </div>
  );
}
