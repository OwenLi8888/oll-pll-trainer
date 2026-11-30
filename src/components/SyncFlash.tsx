"use client";

import { useEffect, useRef } from "react";
import { encode } from "uqr";
import { beep, SLOT_MS, SLOTS, syncText, toClock, type SyncKind } from "@/lib/sync";

const QUIET = 4; // modules of white around the code

function draw(canvas: HTMLCanvasElement, text: string) {
  const { data, size } = encode(text, { ecc: "M", border: 0 });
  const total = size + QUIET * 2;
  const unit = Math.max(1, Math.floor(canvas.width / total));
  const left = Math.floor((canvas.width - unit * size) / 2);
  const g = canvas.getContext("2d")!;
  g.fillStyle = "#fff";
  g.fillRect(0, 0, canvas.width, canvas.height);
  g.fillStyle = "#000";
  data.forEach((row, y) =>
    row.forEach((dark, x) => {
      if (dark) g.fillRect(left + x * unit, left + y * unit, unit, unit);
    }),
  );
}

/** Fills the screen with codes that carry the time, for the camera to read. */
export function SyncFlash({
  session,
  kind,
  onDone,
}: {
  session: string;
  kind: SyncKind;
  onDone: () => void;
}) {
  const frame = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const done = useRef(onDone);
  useEffect(() => {
    done.current = onDone;
  }, [onDone]);

  useEffect(() => {
    let request = 0;
    let first: number | null = null;
    let shown = -1;
    const c = canvas.current!;
    const side = Math.min(c.clientWidth, c.clientHeight) * devicePixelRatio;
    c.width = c.height = Math.round(side);
    const step = (now: number) => {
      first ??= now;
      const slot = Math.floor((now - first) / SLOT_MS);
      if (slot >= SLOTS) return done.current();
      if (slot !== shown) {
        shown = slot;
        draw(c, syncText(session, kind, slot, toClock(now)));
        // The edge of the screen changes with the code, so the flash shows even out of focus.
        frame.current!.style.background = slot % 2 ? "#000" : "#fff";
        if (slot === 0) beep("sync");
      }
      request = requestAnimationFrame(step);
    };
    request = requestAnimationFrame(step);
    return () => cancelAnimationFrame(request);
  }, [session, kind]);

  return (
    <div
      ref={frame}
      className="fixed inset-0 z-50 grid place-items-center bg-white"
      role="img"
      aria-label="Sync code for the camera"
      data-testid="sync-flash"
    >
      <canvas ref={canvas} className="size-[88vmin]" />
    </div>
  );
}
