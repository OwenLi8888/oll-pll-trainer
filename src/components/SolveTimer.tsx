"use client";

import { useEffect, useRef, useState } from "react";
import { formatResult, formatSolve, MAX_SOLVE_MS, type Solve } from "@/lib/times";

type Phase = "idle" | "holding" | "ready" | "running" | "stopped";

const HOLD_MS = 300;
// Ignores the rest of the tap or key press that stopped the timer.
const SETTLE_MS = 400;

const HINT: Record<Phase, string> = {
  idle: "Hold space or this box, let go to start",
  holding: "Keep holding",
  ready: "Let go to start",
  running: "Any key or tap stops. Esc is a DNF.",
  stopped: "Saved",
};
const COLOR: Record<Phase, string> = {
  idle: "",
  holding: "text-red-600 dark:text-red-400",
  ready: "text-green-700 dark:text-green-400",
  running: "",
  stopped: "",
};

/** Hold to arm, release to start, press anything to stop. */
export function SolveTimer({
  last,
  showTime,
  enabled,
  onSolve,
}: {
  last: Solve | undefined;
  /** Show the clock while it runs. The result shows either way. */
  showTime: boolean;
  /** Whether a solve may start. */
  enabled: boolean;
  onSolve: (ms: number, dnf: boolean) => void;
}) {
  const [phase, setPhase] = useState<Phase>("idle");
  const [shown, setShown] = useState(0);
  const onSolveRef = useRef(onSolve);
  const enabledRef = useRef(enabled);
  useEffect(() => {
    onSolveRef.current = onSolve;
    enabledRef.current = enabled;
  }, [onSolve, enabled]);
  const machine = useRef<{ press: (dnf?: boolean) => void; release: () => void; abort: () => void } | null>(null);

  useEffect(() => {
    let current: Phase = "idle";
    let startedAt = 0;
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
    const abort = () => {
      clearTimeout(wait);
      cancelAnimationFrame(frame);
      go("idle");
    };
    const press = (dnf = false) => {
      if (current === "idle") {
        if (!enabledRef.current) return;
        go("holding");
        wait = setTimeout(() => go("ready"), HOLD_MS);
      } else if (current === "running") {
        const ms = Math.round(performance.now() - startedAt);
        cancelAnimationFrame(frame);
        setShown(ms);
        go("stopped");
        wait = setTimeout(() => go("idle"), SETTLE_MS);
        if (ms <= MAX_SOLVE_MS) onSolveRef.current(ms, dnf);
      }
    };
    const release = () => {
      if (current === "holding") abort();
      else if (current === "ready") {
        startedAt = performance.now();
        setShown(0);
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
      if (e.key !== " " || e.ctrlKey || e.metaKey || e.altKey || typing(e)) return;
      e.preventDefault();
      e.stopImmediatePropagation();
      if (!e.repeat) press();
    }
    function onKeyUp(e: KeyboardEvent) {
      if (e.key !== " " || typing(e)) return;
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
      cancelAnimationFrame(frame);
      window.removeEventListener("keydown", onKeyDown, true);
      window.removeEventListener("keyup", onKeyUp, true);
      window.removeEventListener("blur", onBlur);
    };
  }, []);

  const busy = phase === "running" || phase === "stopped";
  const armed = phase === "holding" || phase === "ready";
  return (
    <div className="flex flex-col items-center gap-1">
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
        className={`panel flex min-h-24 w-full cursor-pointer touch-none flex-col items-center justify-center select-none ${COLOR[phase]}`}
        onContextMenu={(e) => e.preventDefault()}
        onPointerDown={(e) => {
          if (e.button !== 0) return;
          e.currentTarget.setPointerCapture(e.pointerId);
          machine.current?.press();
        }}
        onPointerUp={() => machine.current?.release()}
        onPointerCancel={() => machine.current?.abort()}
      >
        <span className="font-mono text-5xl font-semibold tabular-nums">
          {phase === "running"
            ? showTime
              ? formatResult(shown)
              : "Solving"
            : armed
              ? "0.00"
              : last
                ? formatSolve(last)
                : "0.00"}
        </span>
        <span className="text-xs text-muted">{HINT[phase]}</span>
      </div>
    </div>
  );
}
