"use client";

import { useEffect, useRef, useState } from "react";
import type { TwistyPlayer } from "cubing/twisty";
import type { TimedMove } from "@/lib/moves";

type Indexer = {
  indexToMoveStartTimestamp(i: number): number;
  moveDuration(i: number): number;
};

/** Where the player's own clock should be at a moment of the solve. */
function playerTime(moves: TimedMove[], indexer: Indexer, t: number): number {
  let at = 0;
  for (const [i, m] of moves.entries()) {
    if (t < m.tStart) break;
    const done = m.tEnd > m.tStart ? Math.min(1, (t - m.tStart) / (m.tEnd - m.tStart)) : 1;
    at = indexer.indexToMoveStartTimestamp(i) + done * indexer.moveDuration(i);
  }
  return at;
}

/** The solve on a 3D cube at moment `t`, with its real timing. */
export function SolveReplay({
  scramble,
  moves,
  t,
}: {
  scramble: string;
  moves: TimedMove[];
  t: number;
}) {
  const host = useRef<HTMLDivElement>(null);
  const [loaded, setLoaded] = useState<{ player: TwistyPlayer; indexer: Indexer } | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let cancelled = false;
    let player: TwistyPlayer | null = null;
    (async () => {
      try {
        const { TwistyPlayer } = await import("cubing/twisty");
        if (cancelled || !host.current) return;
        player = new TwistyPlayer({
          puzzle: "3x3x3",
          visualization: "3D",
          experimentalSetupAlg: scramble,
          alg: moves.map((m) => m.move).join(" "),
          background: "none",
          controlPanel: "none",
          hintFacelets: "none",
          cameraLatitude: 32,
          cameraLongitude: 28,
        });
        player.indexer = "simple"; // one move after another, as in the list
        player.style.width = player.style.height = "100%";
        host.current.append(player);
        const indexer = (await player.experimentalModel.indexer.get()) as Indexer;
        if (!cancelled) setLoaded({ player, indexer });
      } catch {
        if (!cancelled) setFailed(true);
      }
    })();
    return () => {
      cancelled = true;
      player?.remove();
      setLoaded(null);
    };
  }, [scramble, moves]);

  useEffect(() => {
    if (loaded) loaded.player.experimentalModel.timestampRequest.set(playerTime(moves, loaded.indexer, t) as never);
  }, [loaded, moves, t]);

  return (
    <div
      ref={host}
      className="relative aspect-square w-full"
      role="img"
      aria-label="Replay of the solve"
      data-testid="replay"
      data-ready={loaded !== null}
    >
      {failed && <p className="text-sm text-muted-foreground">Cannot draw this solve</p>}
    </div>
  );
}
