"use client";

import { ArrowLeftIcon, ChevronLeftIcon, ChevronRightIcon, PlayIcon } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";
import type { TwistyPlayer } from "cubing/twisty";
import { CubeView } from "@/components/CubeView";
import { ProgressChart } from "@/components/ProgressChart";
import { SolveActions } from "@/components/SolveActions";
import { STATUS_LABEL, StatusChip } from "@/components/StatusChip";
import { StatusDot } from "@/components/StatusToggles";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";
import { useOpenedFilter } from "@/components/useLibraryFilter";
import { aufOf, checkSameCase, isReadable } from "@/lib/cube";
import { matchesFilter } from "@/lib/library";
import { activeAlg, chooseAlg, MAX_ALGS, removeAlg, saveAlg, SEED } from "@/lib/state";
import { editCases, useStore } from "@/lib/store";
import { formatResult, formatSolve, resultOf, solveMode, summarize } from "@/lib/times";
import { NAME_SOURCE, SOURCE, STATUSES, type Case, type Status } from "@/lib/types";

export function CaseDetail({ id }: { id: string }) {
  const { cases, canWrite, ready, sync } = useStore();
  const router = useRouter();
  const index = SEED.findIndex((s) => s.id === id);
  const c = cases[index];
  // Step through the cases the library showed. This one may no longer match, if its status changed.
  const { filter, search } = useOpenedFilter();
  const prev = cases.slice(0, index).findLast((x) => matchesFilter(x, filter))?.id;
  const next = cases.slice(index + 1).find((x) => matchesFilter(x, filter))?.id;

  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      // Arrows mean something else in fields and groups.
      if ((e.target as HTMLElement).closest("input, textarea, select, [role=radiogroup], [role=img]"))
        return;
      const to = e.key === "ArrowLeft" ? prev : e.key === "ArrowRight" ? next : undefined;
      if (to) router.push(`/algs/${to}${search}`);
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [prev, next, search, router]);

  return (
    <main className="mx-auto max-w-7xl px-6 pt-4 pb-16">
      <div className="mb-4 flex items-center gap-2">
        <Button asChild variant="ghost">
          <Link href={`/algs${search}`}>
            <ArrowLeftIcon />
            Back to library
          </Link>
        </Button>
        <span className="ml-auto" />
        <TooltipProvider>
          <Step
            to={prev && `${prev}${search}`}
            name="Previous"
            keyName="Left arrow"
            icon={<ChevronLeftIcon />}
          />
          <Step
            to={next && `${next}${search}`}
            name="Next"
            keyName="Right arrow"
            icon={<ChevronRightIcon />}
          />
        </TooltipProvider>
      </div>
      <div className="grid items-start gap-8 lg:grid-cols-2">
        <Viewer key={`${id} ${activeAlg(c)}`} c={c} canWrite={canWrite} />
        <div className="flex flex-col gap-6">
          <div>
            <h1 className="text-2xl font-semibold">{c.displayName}</h1>
            <p className="text-sm text-muted-foreground">
              {`${c.set} #${c.number}, ${c.group}, ${NAME_SOURCE[c.set]} name: ${c.jpermName}`}
            </p>
            <p className="text-sm text-muted-foreground" data-testid="seen">
              {c.seen.lastAt
                ? `Seen ${c.seen.count} ${c.seen.count === 1 ? "time" : "times"} in the trainer, last on ${new Date(c.seen.lastAt).toLocaleDateString(undefined, { dateStyle: "medium" })}`
                : "Not seen in the trainer yet"}
            </p>
          </div>
          {canWrite ? (
            // Wait for the first sync so the fields do not start from stale values.
            ready && sync !== "loading" && <Editor key={id} c={c} />
          ) : (
            <section className="flex flex-col items-start gap-2">
              <p className="alg">{activeAlg(c)}</p>
              <StatusChip status={c.status} name={c.displayName} />
              {c.notes && <p className="text-sm whitespace-pre-wrap">{c.notes}</p>}
            </section>
          )}
        </div>
      </div>
      <div className="mt-8 flex flex-col gap-8">
        <Log c={c} canWrite={canWrite} mode="drill" title="Times" />
        <Log c={c} canWrite={canWrite} mode="next" title="Space to next times" hideEmpty />
      </div>
    </main>
  );
}

function Step({
  to,
  name,
  keyName,
  icon,
}: {
  to: string | undefined;
  name: string;
  keyName: string;
  icon: React.ReactNode;
}) {
  if (!to) return null;
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <Button asChild variant="outline">
          <Link href={`/algs/${to}`} prefetch={false}>
            {name === "Previous" && icon}
            {name}
            {name === "Next" && icon}
          </Link>
        </Button>
      </TooltipTrigger>
      <TooltipContent>{keyName}</TooltipContent>
    </Tooltip>
  );
}

function Viewer({ c, canWrite }: { c: Case; canWrite: boolean }) {
  const [tried, setTried] = useState(0); // only used when the angle cannot be saved
  const turns = canWrite ? c.turns : tried;
  const [viewKey, setViewKey] = useState(0);
  const player = useRef<TwistyPlayer | null>(null);
  const alg = activeAlg(c);
  const [readable, setReadable] = useState(true);
  useEffect(() => {
    let current = true;
    void isReadable(alg).then((r) => current && setReadable(r));
    return () => {
      current = false;
    };
  }, [alg]);
  const onPlayer = useCallback((p: TwistyPlayer | null) => {
    player.current = p;
  }, []);
  const auf = aufOf(turns);
  const setTurns = (t: number) => (canWrite ? editCases([c.id], { turns: t }) : setTried(t));
  const turn = (by: number) => setTurns((turns + by) % 4);

  return (
    <section className="flex flex-col items-center gap-4 lg:sticky lg:top-4">
      <CubeView
        key={viewKey}
        set={c.set}
        alg={activeAlg(c)}
        fallback={c.defaultAlg}
        view="3D"
        auf={auf}
        playable
        onPlayer={onPlayer}
        className="aspect-square w-full max-w-[min(36rem,60dvh)]"
        label={`${c.displayName} cube`}
      />
      <p className="alg text-center text-base" data-testid="angle-alg" data-turns={turns}>
        {activeAlg(c)}
      </p>
      <div className="flex flex-wrap justify-center gap-2">
        <Button
          disabled={!readable}
          onClick={() => {
            player.current?.jumpToStart();
            player.current?.play();
          }}
        >
          <PlayIcon data-icon="inline-start" />
          Play
        </Button>
        <Button variant="outline" onClick={() => turn(1)}>
          Clockwise
        </Button>
        <Button variant="outline" onClick={() => turn(3)}>
          Counterclockwise
        </Button>
        <Button variant="outline" onClick={() => turn(2)}>
          Flip
        </Button>
        <Button
          variant="outline"
          onClick={() => {
            if (turns) setTurns(0);
            setViewKey((k) => k + 1);
          }}
        >
          Reset view
        </Button>
      </div>
      {!readable && (
        <p className="text-xs text-muted-foreground">
          This alg is in your own notation, so it cannot be played. The picture shows the case.
        </p>
      )}
      <p className="text-xs text-muted-foreground">
        {`Drag the cube to orbit. The buttons turn it${canWrite ? " and save the angle" : ""}.`}
      </p>
    </section>
  );
}

function Editor({ c }: { c: Case }) {
  const [alg, setAlg] = useState("");
  const [name, setName] = useState(c.displayName);
  const [notes, setNotes] = useState(c.notes);
  const [warning, setWarning] = useState("");
  const [saved, setSaved] = useState("");
  const field = useRef<HTMLTextAreaElement>(null);
  const jperm = [c.jpermAlg, ...c.jpermAltAlgs];

  function write(text: string) {
    setAlg(text.replace(/\s*\n\s*/g, " "));
    setWarning("");
    setSaved("");
  }
  function store(value: string, message: string) {
    editCases([c.id], saveAlg(c, value));
    write("");
    setSaved(message);
  }
  async function checkAndSave() {
    const value = alg.trim();
    setSaved("");
    if (!value) return;
    const check = await checkSameCase(c.set, value, c.jpermAlg);
    if (check.ok) store(value, "Alg saved. It solves this case.");
    else setWarning(check.message);
  }
  function saveName() {
    const value = name.trim() || c.jpermName;
    setName(value);
    if (value !== c.displayName) editCases([c.id], { displayName: value });
  }

  return (
    <>
      <ToggleGroup
        type="single"
        variant="outline"
        spacing={0}
        aria-label="Status"
        value={c.status}
        onValueChange={(v) => {
          if (!v) return; // one is always on
          editCases([c.id], { status: v as Status });
          toast(`${c.displayName} → ${STATUS_LABEL[v as Status]}`, { id: "status", duration: 1500 });
        }}
      >
        {STATUSES.map((s) => (
          <ToggleGroupItem key={s} value={s} className="gap-2 px-3!">
            <StatusDot status={s} />
            {STATUS_LABEL[s]}
          </ToggleGroupItem>
        ))}
      </ToggleGroup>

      <Algs c={c} />

      <section className="flex flex-col gap-2">
        <label className="flex flex-col gap-2 text-sm font-medium">
          Add my alg
          <Textarea
            ref={field}
            className="font-mono"
            rows={2}
            value={alg}
            maxLength={500}
            spellCheck={false}
            autoCapitalize="off"
            autoCorrect="off"
            onChange={(e) => write(e.target.value)}
            onKeyDown={(e) => {
              if (e.key !== "Enter") return;
              e.preventDefault();
              void checkAndSave();
            }}
          />
        </label>
        <div className="flex flex-wrap items-center gap-2 text-sm text-muted-foreground">
          <span>{`${SOURCE[c.set]}:`}</span>
          {jperm.map((a) => (
            <button
              key={a}
              className="alg rounded-md border bg-card px-2 py-1 text-left text-foreground transition-colors duration-150 hover:bg-muted"
              aria-label={`Copy to editor: ${a}`}
              onClick={() => {
                write(a);
                field.current?.focus();
              }}
            >
              {a}
            </button>
          ))}
        </div>
        <div className="flex flex-wrap gap-2">
          <Button disabled={!alg.trim()} onClick={() => void checkAndSave()}>
            Save alg
          </Button>
          <Button
            variant="outline"
            disabled={activeAlg(c) === c.defaultAlg}
            onClick={() => {
              editCases([c.id], chooseAlg(c, c.defaultAlg));
              setSaved("Using the default alg.");
            }}
          >
            Reset to default
          </Button>
        </div>
        {warning && (
          <div
            role="alert"
            className="flex flex-col items-start gap-2 rounded-lg border border-warning p-3 text-sm text-warning"
          >
            <p>{`Warning: ${warning}`}</p>
            <Button variant="outline" onClick={() => store(alg.trim(), "Alg saved anyway.")}>
              Save anyway
            </Button>
          </div>
        )}
        {saved && (
          <p role="status" className="text-sm text-muted-foreground">
            {saved}
          </p>
        )}
      </section>

      <label className="flex flex-col gap-2 text-sm font-medium">
        Display name
        <Input
          value={name}
          maxLength={100}
          onChange={(e) => setName(e.target.value)}
          onBlur={saveName}
          onKeyDown={(e) => e.key === "Enter" && saveName()}
        />
      </label>
      <label className="flex flex-col gap-2 text-sm font-medium">
        Notes
        <Textarea
          rows={3}
          maxLength={5000}
          value={notes}
          onChange={(e) => setNotes(e.target.value)}
          onBlur={() => notes !== c.notes && editCases([c.id], { notes })}
        />
      </label>
    </>
  );
}

/** The algs to choose from. The picked one is used on the cards, here and in the trainer. */
function Algs({ c }: { c: Case }) {
  const rows = [
    { alg: c.defaultAlg, from: "Default" },
    ...(c.jpermAlg === c.defaultAlg ? [] : [{ alg: c.jpermAlg, from: SOURCE[c.set] }]),
    ...c.algs.map((alg) => ({ alg, from: null })),
  ];
  return (
    <section className="flex flex-col gap-1">
      <h2 className="text-sm font-medium">Alg in use</h2>
      <ul data-testid="algs">
        {rows.map(({ alg, from }) => (
          <li key={alg} className="flex items-center gap-2">
            <label className="flex min-h-8 grow items-center gap-2">
              <input
                type="radio"
                name="alg"
                className="size-4 shrink-0 accent-primary"
                checked={alg === activeAlg(c)}
                onChange={() => editCases([c.id], chooseAlg(c, alg))}
              />
              <span className="alg">{alg}</span>
            </label>
            {from === null ? (
              <Button
                variant="ghost"
                size="sm"
                onClick={() => {
                  if (window.confirm(`Remove ${alg}?`)) editCases([c.id], removeAlg(c, alg));
                }}
              >
                Remove
              </Button>
            ) : (
              <span className="px-2.5 text-xs text-muted-foreground">{from}</span>
            )}
          </li>
        ))}
      </ul>
      {c.algs.length >= MAX_ALGS && (
        <p className="text-xs text-muted-foreground">
          The list is full. Saving another drops the oldest.
        </p>
      )}
    </section>
  );
}

const LOG_SIZE = 20;

/** Trainer times of one kind on this case, newest first, across every session. */
function Log({
  c,
  canWrite,
  mode,
  title,
  hideEmpty = false,
}: {
  c: Case;
  canWrite: boolean;
  mode: "drill" | "next";
  title: string;
  hideEmpty?: boolean;
}) {
  const { solves, sessions } = useStore();
  const mine = useMemo(
    () => solves.filter((s) => s.caseId === c.id && solveMode(s) === mode),
    [solves, c.id, mode],
  );
  const stats = useMemo(() => summarize(mine.map(resultOf)), [mine]);
  const name = (id: string) => sessions.find((s) => s.id === id)?.name;
  if (hideEmpty && mine.length === 0) return null;
  return (
    <Card data-testid={mode === "drill" ? "log" : "next-log"}>
      <CardHeader>
        <CardTitle>{title}</CardTitle>
      </CardHeader>
      <CardContent className="flex flex-col gap-4 text-sm">
      {mine.length === 0 ? (
        <p className="text-muted-foreground">No times for this case yet.</p>
      ) : (
        <>
          <p className="tabular-nums">
            {`${stats.count} solves, best ${formatResult(stats.best)}, mean ${formatResult(stats.mean)}, best ao5 ${formatResult(stats.bestAo5)}`}
          </p>
          {mine.length > 1 && <ProgressChart solves={mine} title="Progress" />}
          <ol className="flex flex-col gap-1">
            {mine
              .slice(-LOG_SIZE)
              .reverse()
              .map((s) => (
                <li key={s.id} className="flex flex-wrap items-center gap-x-3 gap-y-1">
                  <strong className="tabular-nums">{formatSolve(s)}</strong>
                  <span className="grow text-xs text-muted-foreground">
                    {`${new Date(s.at).toLocaleString(undefined, { dateStyle: "short", timeStyle: "short" })}, ${name(s.sessionId)}`}
                  </span>
                  {canWrite && <SolveActions solve={s} />}
                </li>
              ))}
          </ol>
          {mine.length > LOG_SIZE && <p className="text-xs text-muted-foreground">{`Latest ${LOG_SIZE} shown.`}</p>}
        </>
      )}
      </CardContent>
    </Card>
  );
}
