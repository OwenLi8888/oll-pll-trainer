"use client";

import { useEffect, useRef, useState } from "react";
import type { TwistyPlayer } from "cubing/twisty";
import { AUFS, cleanAlg, readableAlg, setupMoves, type Auf } from "@/lib/cube";
import type { CaseSet } from "@/lib/types";

/*
 * cubing.js masks stickers by home piece. We show the cube after z2, so the
 * yellow last layer is made of the D pieces (indices 4-7). For OLL only the
 * yellow facelet of those pieces keeps its color. For F2L the whole last
 * layer is grey, so the pair is all that stands out up there.
 */
const facelets = (n: number, first: string, rest: string) =>
  Array.from({ length: n }, (_, i) => (i === 0 ? first : rest));
function lastLayerMask(yellow: string) {
  const orbit = (count: number, n: number) => ({
    pieces: Array.from({ length: count }, (_, i) => ({
      facelets: i >= 4 && i < 8 ? facelets(n, yellow, "ignored") : facelets(n, "regular", "regular"),
    })),
  });
  return {
    orbits: {
      EDGES: orbit(12, 2),
      CORNERS: orbit(8, 3),
      CENTERS: { pieces: Array.from({ length: 6 }, () => ({ facelets: facelets(4, "regular", "regular") })) },
    },
  };
}
const MASKS: Partial<Record<CaseSet, object>> = {
  OLL: lastLayerMask("regular"),
  F2L: lastLayerMask("ignored"),
};

const FADE_MS = 120;

type Props = {
  set: CaseSet;
  alg: string;
  /** Draws the case when the alg cannot be read. It is never played. */
  fallback: string;
  view: "2D" | "3D";
  /** Turn of the last layer after the case is set up. */
  auf?: Auf;
  /** Turn before the case is set up; changes which colors land where. */
  preAuf?: Auf;
  /** Load the alg so it can be played. Turns the camera, not the case, so the alg plays as written. */
  playable?: boolean;
  onPlayer?: (player: TwistyPlayer | null) => void;
  className?: string;
  label: string;
};

/** Draws a case from its alg with cubing.js: yellow on top, green in front. */
export function CubeView({
  set,
  alg,
  fallback,
  view,
  auf = "",
  preAuf = "",
  playable = false,
  onPlayer,
  className = "",
  label,
}: Props) {
  const host = useRef<HTMLDivElement>(null);
  const [visible, setVisible] = useState(false);
  const [failed, setFailed] = useState(false);
  const [drawn, setDrawn] = useState(false);
  const shown = useRef<TwistyPlayer | null>(null);

  // Thumbnails wait until they are near the viewport, so a 119 card grid stays fast.
  useEffect(() => {
    if (visible || !host.current) return;
    const seen = new IntersectionObserver(
      (entries) => entries.some((e) => e.isIntersecting) && setVisible(true),
      { rootMargin: "300px" },
    );
    seen.observe(host.current);
    return () => seen.disconnect();
  }, [visible]);

  useEffect(() => {
    if (!visible) return;
    let cancelled = false;
    let player: TwistyPlayer | null = null;
    (async () => {
      try {
        const [{ TwistyPlayer }, drawnAlg] = await Promise.all([
          import("cubing/twisty"),
          readableAlg(alg, fallback),
        ]);
        const setup = await setupMoves(drawnAlg, playable ? "" : auf);
        if (cancelled || !host.current) return;
        player = new TwistyPlayer({
          puzzle: "3x3x3",
          // A last layer view says nothing about F2L.
          visualization: view === "3D" || set === "F2L" ? "3D" : "experimental-2D-LL",
          experimentalSetupAlg: ["z2", preAuf, setup].filter(Boolean).join(" "),
          alg: playable && drawnAlg === alg ? cleanAlg(alg) : "",
          background: "none",
          controlPanel: "none",
          hintFacelets: "none",
          cameraLatitude: 32,
          // Seen from the right, the case looks turned clockwise.
          cameraLongitude: playable ? ((28 + 90 * AUFS.indexOf(auf) + 180) % 360) - 180 : 28,
          ...(MASKS[set] ? { experimentalStickeringMaskOrbits: MASKS[set] as never } : {}),
        });
        player.style.width = "100%";
        player.style.height = "100%";
        // The old case stays until the new one fades in over it.
        const old = shown.current;
        shown.current = player;
        host.current.append(player);
        player.style.position = "absolute";
        player.style.inset = "0";
        if (old) {
          const calm = matchMedia("(prefers-reduced-motion: reduce)").matches;
          if (!calm) player.animate([{ opacity: 0 }, { opacity: 1 }], FADE_MS);
          setTimeout(() => old.remove(), calm ? 0 : FADE_MS);
        }
        setFailed(false);
        setDrawn(true);
        onPlayer?.(player);
      } catch {
        if (!cancelled) setFailed(true);
      }
    })();
    return () => {
      cancelled = true;
      onPlayer?.(null);
    };
  }, [visible, set, alg, fallback, view, auf, preAuf, playable, onPlayer]);

  useEffect(
    () => () => {
      shown.current?.remove();
      shown.current = null;
    },
    [],
  );

  return (
    <div className={`relative ${className}`} role="img" aria-label={label}>
      {!drawn && !failed && (
        <div aria-hidden className="absolute inset-[14%] rounded-lg bg-muted-foreground/15" />
      )}
      <div ref={host} className="absolute inset-0" />
      {failed && (
        <p className="absolute inset-0 grid place-items-center text-center text-xs text-muted-foreground">
          Cannot draw this alg
        </p>
      )}
    </div>
  );
}
