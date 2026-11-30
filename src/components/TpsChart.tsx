"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { rollingTps, tpsBins, type Step } from "@/lib/analysis";
import type { TimedMove } from "@/lib/moves";

const HEIGHT = 240;
const PAD = { top: 26, right: 12, bottom: 28, left: 40 };
const MODES = [
  { key: "500", name: "0.5 s bins" },
  { key: "rolling", name: "1 s rolling average" },
  { key: "100", name: "0.1 s bins (noisy)" },
] as const;
type Mode = (typeof MODES)[number]["key"];
/** Pauses shorter than this are only the gap between two moves. */
const PAUSE_MS = 200;
const MIN_LABEL = 34; // px a step needs to be named

const seconds = (ms: number) => (ms / 1000).toFixed(2);

/** Turns per second over the solve, with the steps behind it and the pauses before them marked. */
export function TpsChart({
  moves,
  steps,
  end,
  t,
  onSeek,
}: {
  moves: TimedMove[];
  steps: Step[];
  end: number;
  t: number;
  onSeek: (t: number) => void;
}) {
  const host = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(0);
  const [mode, setMode] = useState<Mode>("500");
  useEffect(() => {
    const watch = new ResizeObserver(([e]) => setWidth(e.contentRect.width));
    if (host.current) watch.observe(host.current);
    return () => watch.disconnect();
  }, []);

  const bins = useMemo(
    () => (mode === "rolling" ? [] : tpsBins(moves, end, Number(mode))),
    [moves, end, mode],
  );
  const line = useMemo(() => (mode === "rolling" ? rollingTps(moves, end) : []), [moves, end, mode]);
  const highest = Math.max(1, ...bins.map((b) => b.tps), ...line.map((p) => p.tps));
  const step = [1, 2, 5, 10, 20].find((s) => highest / s <= 5) ?? 50;
  const top = Math.ceil(highest / step) * step;
  const inner = Math.max(0, width - PAD.left - PAD.right);
  const floor = HEIGHT - PAD.bottom;
  const x = (ms: number) => PAD.left + (end ? ms / end : 0) * inner;
  const y = (tps: number) => floor - (tps / top) * (floor - PAD.top);
  const every = [1, 2, 5, 10, 30, 60].find((s) => (end / 1000 / s) * 44 <= inner) ?? 120;
  const at = Math.min(Math.max(t, 0), end);
  const now =
    mode === "rolling"
      ? line[Math.min(line.length - 1, Math.round(at / 50))]?.tps
      : bins.find((b) => at < b.end || b === bins.at(-1))?.tps;
  const inStep = steps.find((s) => s.to > s.from && at < s.end);

  const seek = (clientX: number, box: DOMRect) => {
    if (inner) onSeek(Math.min(end, Math.max(0, ((clientX - box.left - PAD.left) / inner) * end)));
  };
  return (
    <figure className="flex flex-col gap-2" data-testid="tps">
      <figcaption className="flex flex-wrap items-center gap-2 text-sm">
        <span className="mr-2 font-semibold">Turns per second</span>
        {MODES.map((m) => (
          <Button
            key={m.key}
            size="sm"
            variant={m.key === mode ? "default" : "outline"}
            aria-pressed={m.key === mode}
            onClick={() => setMode(m.key)}
          >
            {m.name}
          </Button>
        ))}
        <span className="ml-auto text-muted-foreground tabular-nums" data-testid="tps-now">
          {`${seconds(at)} s, ${(now ?? 0).toFixed(1)} TPS${inStep ? `, ${inStep.name}` : ""}`}
        </span>
      </figcaption>
      <div ref={host}>
        <svg
          width={width}
          height={HEIGHT}
          className="touch-none select-none"
          role="slider"
          tabIndex={0}
          aria-label="Moment of the solve"
          aria-valuemin={0}
          aria-valuemax={Math.round(end)}
          aria-valuenow={Math.round(at)}
          aria-valuetext={`${seconds(at)} seconds`}
          onPointerDown={(e) => {
            e.currentTarget.setPointerCapture(e.pointerId);
            seek(e.clientX, e.currentTarget.getBoundingClientRect());
          }}
          onPointerMove={(e) => {
            if (e.buttons) seek(e.clientX, e.currentTarget.getBoundingClientRect());
          }}
          onKeyDown={(e) => {
            const by = e.key === "ArrowRight" ? 100 : e.key === "ArrowLeft" ? -100 : 0;
            if (!by) return;
            e.preventDefault();
            onSeek(Math.min(end, Math.max(0, at + by)));
          }}
        >
          {steps.map((s, i) => {
            const w = x(s.end) - x(s.start);
            return (
              s.to > s.from && (
                <g key={s.name} data-step={s.name}>
                  <rect
                    x={x(s.start)}
                    y={2}
                    width={Math.max(0, w)}
                    height={floor - 2} // up past the names, so tall bars never hide where a step ends
                    className={i % 2 ? "fill-muted" : "fill-transparent"}
                  />
                  {w >= MIN_LABEL && (
                    <text x={x(s.start) + 3} y={PAD.top - 8} className="fill-muted-foreground text-[11px]">
                      {s.name.replace("Pair ", "F2L ")}
                    </text>
                  )}
                </g>
              )
            );
          })}
          {Array.from({ length: top / step + 1 }, (_, i) => i * step).map((v) => (
            <g key={v}>
              <line x1={PAD.left} x2={width - PAD.right} y1={y(v)} y2={y(v)} className="stroke-border" />
              <text
                x={PAD.left - 8}
                y={y(v)}
                textAnchor="end"
                dominantBaseline="middle"
                className="fill-muted-foreground text-xs tabular-nums"
              >
                {v}
              </text>
            </g>
          ))}
          {Array.from({ length: Math.floor(end / 1000 / every) + 1 }, (_, i) => i * every).map((v) => (
            <text
              key={v}
              x={x(v * 1000)}
              y={HEIGHT - 8}
              textAnchor="middle"
              className="fill-muted-foreground text-xs tabular-nums"
            >
              {`${v} s`}
            </text>
          ))}
          {bins.map((b) => {
            const gap = x(b.end) - x(b.start) > 6 ? 2 : 0.5;
            const w = Math.max(1, x(b.end) - x(b.start) - gap);
            const h = floor - y(b.tps);
            const r = Math.min(4, w / 2, h);
            return (
              b.count > 0 && (
                <path
                  key={b.start}
                  data-bin
                  d={`M${x(b.start) + gap / 2} ${floor}v${r - h}q0 ${-r} ${r} ${-r}h${w - 2 * r}q${r} 0 ${r} ${r}v${h - r}Z`}
                  fill="var(--primary)"
                />
              )
            );
          })}
          {line.length > 0 && (
            <path
              data-line
              d={line.map((p, i) => `${i ? "L" : "M"}${x(p.t).toFixed(1)} ${y(p.tps).toFixed(1)}`).join("")}
              fill="none"
              stroke="var(--primary)"
              strokeWidth={2}
              strokeLinejoin="round"
            />
          )}
          {steps.map(
            (s) =>
              s.recognition >= PAUSE_MS && (
                <rect
                  key={s.name}
                  data-pause={s.name}
                  x={x(s.start)}
                  y={floor + 3}
                  width={Math.max(2, x(s.start + s.recognition) - x(s.start))}
                  height={4}
                  className="fill-muted-foreground"
                >
                  <title>{`${s.name}: ${seconds(s.recognition)} s before the first move`}</title>
                </rect>
              ),
          )}
          {/* The light edge keeps the cursor visible over the bars. */}
          <line x1={x(at)} x2={x(at)} y1={PAD.top} y2={floor} className="stroke-background" strokeWidth={5} />
          <line x1={x(at)} x2={x(at)} y1={PAD.top} y2={floor} className="stroke-foreground" strokeWidth={2} />
        </svg>
      </div>
      <p className="text-xs text-muted-foreground">
        Grey marks under the graph are the pauses before a step. Drag to move through the solve.
      </p>
    </figure>
  );
}
