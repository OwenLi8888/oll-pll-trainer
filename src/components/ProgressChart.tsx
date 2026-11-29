"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { chartTicks, formatResult, formatSolve, progress, resultOf } from "@/lib/times";
import type { TimedSolve } from "@/lib/state";

const HEIGHT = 260;
const PAD = { top: 12, right: 16, bottom: 28, left: 56 };
const MAX_POINTS = 500;

/** Every time as a dot, the ao5 as a line, and personal best singles marked. Oldest on the left. */
export function ProgressChart({ solves, title }: { solves: TimedSolve[]; title: string }) {
  const host = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(0);
  const [hover, setHover] = useState<number | null>(null);

  const empty = !solves.some((s) => Number.isFinite(resultOf(s)));
  useEffect(() => {
    if (!host.current) return;
    const watch = new ResizeObserver(([e]) => setWidth(e.contentRect.width));
    watch.observe(host.current);
    return () => watch.disconnect();
  }, [empty]); // the box only exists once there is something to draw

  // Averages and bests look at everything; only the newest points are drawn.
  const all = useMemo(() => progress(solves), [solves]);
  const points = useMemo(() => all.slice(-MAX_POINTS), [all]);
  const offset = all.length - points.length;

  const values = points
    .flatMap((p) => [p.result, p.ao5])
    .filter((v): v is number => v !== null && Number.isFinite(v));
  const ticks = chartTicks(values);
  const low = ticks[0] ?? 0;
  const high = ticks.at(-1) ?? 1;
  const inner = Math.max(0, width - PAD.left - PAD.right);
  const x = (i: number) =>
    PAD.left + (points.length > 1 ? (i / (points.length - 1)) * inner : inner / 2);
  const y = (v: number) =>
    HEIGHT - PAD.bottom - ((v - low) / (high - low || 1)) * (HEIGHT - PAD.top - PAD.bottom);

  // A DNF average leaves a gap in the line.
  const drawable = (v: number | null | undefined) => v != null && Number.isFinite(v);
  const line = points
    .map((p, i) =>
      drawable(p.ao5)
        ? `${drawable(points[i - 1]?.ao5) ? "L" : "M"}${x(i).toFixed(1)} ${y(p.ao5!).toFixed(1)}`
        : "",
    )
    .join("");

  const shown = hover !== null && hover < points.length ? hover : null;
  const point = shown === null ? null : points[shown];
  const pick = (clientX: number, box: DOMRect) => {
    const t = inner ? (clientX - box.left - PAD.left) / inner : 0;
    setHover(Math.max(0, Math.min(points.length - 1, Math.round(t * (points.length - 1)))));
  };

  if (empty) return <p className="text-sm text-muted-foreground">No finished times to draw yet.</p>;
  return (
    <figure className="chart flex flex-col gap-2" data-testid="chart">
      <figcaption className="flex flex-wrap items-center gap-x-4 gap-y-1 text-sm">
        <span className="font-semibold">{title}</span>
        <span className="flex items-center gap-1 text-muted-foreground">
          <svg width="10" height="10" aria-hidden>
            <circle cx="5" cy="5" r="3" className="fill-muted-foreground" opacity="0.55" />
          </svg>
          Time
        </span>
        <span className="flex items-center gap-1 text-muted-foreground">
          <svg width="18" height="10" aria-hidden>
            <path d="M1 5H17" stroke="var(--primary)" strokeWidth="2" strokeLinecap="round" />
          </svg>
          ao5
        </span>
        <span className="flex items-center gap-1 text-muted-foreground">
          <svg width="12" height="12" aria-hidden>
            <path d="M6 1L11 6L6 11L1 6Z" fill="var(--foreground)" />
          </svg>
          Personal best
        </span>
      </figcaption>
      <div ref={host} className="relative">
        <svg
          width={width}
          height={HEIGHT}
          role="img"
          tabIndex={0}
          aria-label={`${title}. ${points.length} solves. Arrow keys move between them. The Solves table has the same numbers.`}
          onPointerMove={(e) => pick(e.clientX, e.currentTarget.getBoundingClientRect())}
          onPointerDown={(e) => pick(e.clientX, e.currentTarget.getBoundingClientRect())}
          onPointerLeave={() => setHover(null)}
          onBlur={() => setHover(null)}
          onKeyDown={(e) => {
            const by = e.key === "ArrowRight" ? 1 : e.key === "ArrowLeft" ? -1 : 0;
            if (!by) return;
            e.preventDefault();
            const from = shown ?? (by > 0 ? -1 : points.length);
            setHover(Math.max(0, Math.min(points.length - 1, from + by)));
          }}
        >
          {ticks.map((t) => (
            <g key={t}>
              <line x1={PAD.left} x2={width - PAD.right} y1={y(t)} y2={y(t)} className="stroke-border" />
              <text
                x={PAD.left - 8}
                y={y(t)}
                textAnchor="end"
                dominantBaseline="middle"
                className="fill-muted-foreground text-xs tabular-nums"
              >
                {formatResult(t)}
              </text>
            </g>
          ))}
          <text x={PAD.left} y={HEIGHT - 8} className="fill-muted-foreground text-xs">
            {`Solve ${offset + 1}`}
          </text>
          {points.length > 1 && (
            <text x={width - PAD.right} y={HEIGHT - 8} textAnchor="end" className="fill-muted-foreground text-xs">
              {`Solve ${all.length}`}
            </text>
          )}
          {shown !== null && (
            <line
              x1={x(shown)}
              x2={x(shown)}
              y1={PAD.top}
              y2={HEIGHT - PAD.bottom}
              className="stroke-muted-foreground"
            />
          )}
          {points.map(
            (p, i) =>
              Number.isFinite(p.result) &&
              !p.best && (
                <circle key={p.solve.id} cx={x(i)} cy={y(p.result)} r={3} className="fill-muted-foreground" opacity={0.55} />
              ),
          )}
          <path
            d={line}
            fill="none"
            stroke="var(--primary)"
            strokeWidth={2}
            strokeLinejoin="round"
            strokeLinecap="round"
          />
          {points.map(
            (p, i) =>
              p.best && (
                <path
                  key={p.solve.id}
                  data-best
                  d="M0 -6L6 0L0 6L-6 0Z"
                  transform={`translate(${x(i)} ${y(p.result)})`}
                  fill="var(--foreground)"
                  stroke="var(--card)"
                  strokeWidth={2}
                  paintOrder="stroke"
                />
              ),
          )}
          {point && point.ao5 !== null && Number.isFinite(point.ao5) && (
            <circle
              cx={x(shown!)}
              cy={y(point.ao5)}
              r={5}
              fill="var(--primary)"
              stroke="var(--card)"
              strokeWidth={2}
            />
          )}
        </svg>
        {point && (
          <div
            className="pointer-events-none absolute top-0 z-10 rounded-lg border border-border bg-card px-3 py-2 text-xs whitespace-nowrap shadow"
            style={
              x(shown!) > width / 2
                ? { right: width - x(shown!) + 10 }
                : { left: x(shown!) + 10 }
            }
            data-testid="chart-tip"
          >
            <p className="text-sm font-semibold tabular-nums">{formatSolve(point.solve)}</p>
            <p className="text-muted-foreground tabular-nums">{`ao5 ${formatResult(point.ao5)}`}</p>
            <p className="text-muted-foreground">
              {`Solve ${offset + shown! + 1}, ${new Date(point.solve.at).toLocaleDateString(undefined, { dateStyle: "medium" })}`}
            </p>
            {point.best && <p>Personal best</p>}
          </div>
        )}
      </div>
      {offset > 0 && <p className="text-xs text-muted-foreground">{`Latest ${MAX_POINTS} of ${all.length} solves.`}</p>}
    </figure>
  );
}
