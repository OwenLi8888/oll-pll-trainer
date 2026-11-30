"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { SolveActions } from "@/components/SolveActions";
import { SyncFlash } from "@/components/SyncFlash";
import { TimerBox } from "@/components/TimerPanel";
import { Button } from "@/components/ui/button";
import { fullScramble } from "@/lib/scramble";
import { addRecording, editRecording, useStore } from "@/lib/store";
import { beep, clockNow, prepareBeep, type SyncKind } from "@/lib/sync";
import { formatSolve, type CameraView } from "@/lib/times";
import type { TrainerSettings } from "@/lib/trainer";

type Stage = "setup" | "flash" | "calibrate" | "solving" | "done";

const VIEWS: [CameraView, string][] = [
  ["UF", "Top and front (phone on your side, above or over your shoulder)"],
  ["UB", "Top and back (phone across from you, facing you)"],
];

export default function RecordPage() {
  const { canWrite, sync, trainerSettings } = useStore();
  if (sync === "loading") return <main className="p-6 text-muted-foreground">Loading</main>;
  return (
    <main className="mx-auto max-w-5xl p-4">
      {canWrite ? (
        <Session settings={trainerSettings} />
      ) : (
        <p className="text-muted-foreground">Log in to record a session.</p>
      )}
    </main>
  );
}

function Session({ settings }: { settings: TrainerSettings }) {
  const { state, solves } = useStore();
  const [stage, setStage] = useState<Stage>("setup");
  const [flash, setFlash] = useState<SyncKind>("start");
  const [id, setId] = useState("");
  const [view, setView] = useState<CameraView>("UF");
  const [beeps, setBeeps] = useState(true);
  const mine = useMemo(() => solves.filter((s) => s.recordingId === id), [solves, id]);
  const recordings = Object.entries(state.recordings)
    .filter(([, r]) => !r.deleted)
    .sort((a, b) => b[1].startedAt - a[1].startedAt);

  const showFlash = (kind: SyncKind) => {
    prepareBeep();
    setFlash(kind);
    setStage("flash");
  };
  const start = () => {
    setId(addRecording({ startedAt: clockNow(), view, beeps }));
    showFlash("start");
  };
  const flashed = useCallback(() => {
    if (flash === "end") editRecording(id, { endedAt: clockNow() });
    setStage(flash === "start" ? "calibrate" : "done");
  }, [flash, id]);

  if (stage === "flash") return <SyncFlash session={id} kind={flash} onDone={flashed} />;

  if (stage === "calibrate")
    return (
      <section className="panel mx-auto flex max-w-2xl flex-col gap-4">
        <h1 className="text-xl font-semibold">Show the solved cube</h1>
        <ol className="list-decimal space-y-1 pl-5">
          <li>If the camera did not see the code clearly, show it again.</li>
          <li>Hold the solved cube still for 2 seconds with white, green and red toward the camera.</li>
          <li>Turn it and hold it still for 2 seconds with yellow, blue and orange toward the camera.</li>
        </ol>
        <div className="flex gap-2">
          <Button
            onClick={() => {
              prepareBeep();
              setStage("solving");
            }}
          >
            Start solving
          </Button>
          <Button variant="outline" onClick={() => showFlash("start")}>
            Show the code again
          </Button>
        </div>
      </section>
    );

  if (stage === "solving")
    return (
      <Solving
        id={id}
        beeps={state.recordings[id]?.beeps ?? false}
        settings={settings}
        count={mine.length}
        last={mine.at(-1)}
        onEnd={(withFlash) => {
          if (withFlash) return showFlash("end");
          editRecording(id, { endedAt: clockNow() });
          setStage("done");
        }}
      />
    );

  return (
    <div className="flex flex-col gap-6">
      {stage === "done" ? (
        <section className="panel flex flex-col gap-3">
          <h1 className="text-xl font-semibold">{`Recorded ${mine.length} ${mine.length === 1 ? "solve" : "solves"}`}</h1>
          <p>Stop the video, copy the original file to this computer, then run this in the project folder:</p>
          <Command id={id} />
          <Button className="self-start" onClick={() => setStage("setup")}>
            Record another session
          </Button>
        </section>
      ) : (
        <section className="panel flex flex-col gap-4">
          <h1 className="text-xl font-semibold">Recorded session</h1>
          <ol className="list-decimal space-y-1 pl-5">
            <li>Film in slow motion at 120 or 240 fps, with the phone on its stand and HDR video off.</li>
            <li>Press and hold on the cube in the camera app until focus and exposure are locked.</li>
            <li>Turn this screen up to full brightness and start the video.</li>
            <li>Press Start, and let the camera see this screen until the codes stop.</li>
          </ol>
          <fieldset className="flex flex-col gap-1">
            <legend className="mb-1 font-medium">Which faces can the camera see?</legend>
            {VIEWS.map(([value, text]) => (
              <label key={value} className="flex min-h-6 items-center gap-2">
                <input
                  type="radio"
                  name="view"
                  className="size-4 shrink-0"
                  checked={view === value}
                  onChange={() => setView(value)}
                />
                {text}
              </label>
            ))}
          </fieldset>
          <label className="flex min-h-6 items-center gap-2">
            <input
              type="checkbox"
              className="size-4 shrink-0"
              checked={beeps}
              onChange={() => setBeeps(!beeps)}
            />
            Beep when the timer starts and stops, to check the sync
          </label>
          <Button className="self-start" onClick={start}>
            Start
          </Button>
        </section>
      )}

      {recordings.length > 0 && (
        <section className="flex flex-col gap-2">
          <h2 className="font-semibold">Sessions</h2>
          <ul className="flex flex-col gap-2">
            {recordings.map(([key, r]) => {
              const n = solves.filter((s) => s.recordingId === key).length;
              return (
                <li key={key} className="panel flex flex-wrap items-center gap-x-4 gap-y-2 p-3 text-sm">
                  <span className="tabular-nums">{new Date(r.startedAt).toLocaleString()}</span>
                  <span className="text-muted-foreground">{`${n} ${n === 1 ? "solve" : "solves"}`}</span>
                  <Link href={`/analysis?session=${key}`} className="underline">
                    Analysis
                  </Link>
                  {!r.endedAt && (
                    <Button
                      variant="outline"
                      onClick={() => {
                        prepareBeep();
                        setId(key);
                        setStage("solving");
                      }}
                    >
                      Continue
                    </Button>
                  )}
                  <div className="w-full">
                    <Command id={key} />
                  </div>
                </li>
              );
            })}
          </ul>
        </section>
      )}
    </div>
  );
}

const Command = ({ id }: { id: string }) => (
  <code className="alg block rounded-lg bg-muted px-3 py-2 select-all" data-testid="command">
    {`python -m processor run --video session.mov --session ${id}`}
  </code>
);

function Solving({
  id,
  beeps,
  settings,
  count,
  last,
  onEnd,
}: {
  id: string;
  beeps: boolean;
  settings: TrainerSettings;
  count: number;
  last: Parameters<typeof SolveActions>[0]["solve"] | undefined;
  onEnd: (withFlash: boolean) => void;
}) {
  // Counts solves started here, so deleting one does not bring the same scramble back.
  const [round, setRound] = useState(0);
  const [scramble, setScramble] = useState<{ round: number; text: string } | null>(null);
  const [failed, setFailed] = useState(false);
  const [active, setActive] = useState(false);
  useEffect(() => {
    let cancelled = false;
    fullScramble().then(
      (text) => {
        if (!cancelled) setScramble({ round, text });
      },
      () => {
        if (!cancelled) setFailed(true);
      },
    );
    return () => {
      cancelled = true;
    };
  }, [round]);
  useEffect(() => {
    document.documentElement.toggleAttribute("data-solving", active);
    return () => document.documentElement.removeAttribute("data-solving");
  }, [active]);
  const wantsBeep = useRef(beeps);
  useEffect(() => {
    wantsBeep.current = beeps;
  }, [beeps]);
  const edge = useCallback((running: boolean) => {
    if (wantsBeep.current) beep(running ? "start" : "stop");
  }, []);

  const ready = scramble?.round === round ? scramble.text : null;
  const hide = active ? "invisible" : "";
  return (
    <div className="flex flex-col gap-4">
      <h1 className={`text-sm text-muted-foreground ${hide}`} data-testid="solve-number">
        {`Solve ${count + 1}`}
      </h1>
      <p
        className={`text-center font-mono text-3xl leading-snug font-medium break-words ${hide}`}
        data-testid="scramble"
        data-ready={ready !== null}
      >
        {ready ?? (failed ? "Could not make a scramble. Reload the page." : "Making a scramble")}
      </p>
      <div className="h-[45dvh]">
        <TimerBox
          large
          mode="333"
          caseId=""
          // One press has to stop the clock, so stages stay off here.
          settings={{ ...settings, splitStages: false }}
          scramble={ready ?? undefined}
          recordingId={id}
          enabled={ready !== null}
          onEdge={edge}
          onActive={setActive}
          onDone={() => setRound((n) => n + 1)}
        />
      </div>
      <div className={`flex flex-wrap items-center justify-center gap-2 ${hide}`}>
        {last && (
          <span className="mr-4 flex items-center gap-2 text-sm" data-testid="last-solve">
            {`Last: ${formatSolve(last)}`}
            <SolveActions solve={last} />
          </span>
        )}
        <Button onClick={() => onEnd(true)}>End session</Button>
        <Button variant="outline" onClick={() => onEnd(false)}>
          End without the code
        </Button>
      </div>
      <p className={`text-center text-sm text-muted-foreground ${hide}`}>
        The code at the end corrects for the clocks drifting apart in long sessions.
      </p>
    </div>
  );
}
