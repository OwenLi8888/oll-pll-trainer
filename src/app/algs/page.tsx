"use client";

import { CheckIcon } from "lucide-react";
import Link from "next/link";
import { Suspense, useMemo, useRef, useState } from "react";
import { toast } from "sonner";
import { CubeView } from "@/components/CubeView";
import { GroupMenu } from "@/components/GroupMenu";
import { StatusBar } from "@/components/StatusBar";
import { nextStatus, STATUS_CARD, STATUS_LABEL } from "@/components/StatusChip";
import { StatusDot, StatusToggles } from "@/components/StatusToggles";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { useLibraryFilter } from "@/components/useLibraryFilter";
import { aufOf } from "@/lib/cube";
import { filterSearch, matchesFilter, SET_FILTERS, type SetFilter } from "@/lib/library";
import { activeAlg, caseName, SEED } from "@/lib/state";
import { editCases, useStore } from "@/lib/store";
import { groupKey } from "@/lib/trainer";
import { SETS, STATUSES, type Case, type Status } from "@/lib/types";

const GROUPS = [...new Set(SEED.map(groupKey))];

export default function LibraryPage() {
  return (
    <Suspense>
      <Library />
    </Suspense>
  );
}

function Library() {
  const { cases, canWrite } = useStore();
  const [filter, setFilter] = useLibraryFilter();
  const { set, statuses, groups, query } = filter;
  const search = filterSearch(filter);
  const [selecting, setSelecting] = useState(false);
  const [selected, setSelected] = useState<ReadonlySet<string>>(new Set());
  const lastPick = useRef<string | null>(null); // where a shift-click range starts

  const choices = GROUPS.filter((g) => set === "all" || g.startsWith(set));
  const shown = useMemo(() => cases.filter((c) => matchesFilter(c, filter)), [cases, filter]);
  // Filtering can hide selected cases; they are not changed while out of sight.
  const picked = shown.filter((c) => selected.has(c.id)).map((c) => c.id);

  function stopSelecting() {
    setSelecting(false);
    setSelected(new Set());
    lastPick.current = null;
  }
  function select(id: string, range: boolean) {
    const ids = shown.map((c) => c.id);
    const from = lastPick.current ? ids.indexOf(lastPick.current) : -1;
    const to = ids.indexOf(id);
    const next = new Set(selected);
    if (range && from >= 0)
      for (const x of ids.slice(Math.min(from, to), Math.max(from, to) + 1)) next.add(x);
    else if (next.has(id)) next.delete(id);
    else next.add(id);
    lastPick.current = id;
    setSelected(next);
  }
  function switchStatus(c: Case) {
    const status = nextStatus(c.status);
    editCases([c.id], { status });
    toast(`${caseName(c)} → ${STATUS_LABEL[status]}`, { id: "status", duration: 1500 });
  }
  function setPicked(status: Status) {
    editCases(picked, { status });
    toast(`${picked.length} cases → ${STATUS_LABEL[status]}`, { id: "status", duration: 1500 });
    stopSelecting();
  }

  return (
    <main className="mx-auto max-w-[96rem] px-6 pt-6 pb-24">
      <h1 className="sr-only">Library</h1>
      <div className="mb-4 flex gap-8">
        {SETS.map((s) => (
          <StatusBar key={s} label={s} cases={cases.filter((c) => c.set === s)} />
        ))}
      </div>

      <Tabs value={set} onValueChange={(v) => setFilter({ ...filter, set: v as SetFilter })}>
        <div className="sticky top-0 z-20 -mx-6 flex flex-wrap items-center gap-4 border-b bg-background px-6 py-2">
          <TabsList aria-label="Set">
            {SET_FILTERS.map((s) => (
              <TabsTrigger key={s} value={s} className="px-4">
                {s === "all" ? "All" : s}
              </TabsTrigger>
            ))}
          </TabsList>
          <StatusToggles
            label="Status filter"
            value={statuses}
            onChange={(v) => setFilter({ ...filter, statuses: v })}
          />
          <GroupMenu
            groups={choices}
            value={groups}
            onChange={(v) => setFilter({ ...filter, groups: v })}
          />
          <Input
            aria-label="Search"
            type="search"
            placeholder="Number or name"
            className="w-48"
            value={query}
            onChange={(e) => setFilter({ ...filter, query: e.target.value })}
          />
          <span className="text-sm text-muted-foreground tabular-nums">{shown.length} shown</span>
          {canWrite && (
            <Button
              variant="outline"
              className="ml-auto"
              aria-pressed={selecting}
              onClick={() => (selecting ? stopSelecting() : setSelecting(true))}
            >
              {selecting ? "Stop selecting" : "Select"}
            </Button>
          )}
        </div>

        <TabsContent value={set} className="pt-4">
          <ul className="grid grid-cols-2 gap-4 md:grid-cols-4 xl:grid-cols-5 2xl:grid-cols-6">
            {shown.map((c) => (
              <li key={c.id}>
                <CaseCard
                  c={c}
                  search={search}
                  canWrite={canWrite}
                  selected={selecting ? selected.has(c.id) : null}
                  onSelect={(range) => select(c.id, range)}
                  onSwitch={() => switchStatus(c)}
                />
              </li>
            ))}
          </ul>
          {shown.length === 0 && (
            <p className="text-muted-foreground">No cases match these filters.</p>
          )}
        </TabsContent>
      </Tabs>

      {selecting && (
        <div
          className="fixed bottom-6 left-1/2 z-30 flex -translate-x-1/2 items-center gap-2 rounded-xl border bg-popover p-2 shadow-lg"
          role="group"
          aria-label="Selected cases"
        >
          <span className="px-2 text-sm tabular-nums">{picked.length} selected</span>
          <Button variant="ghost" onClick={() => setSelected(new Set(shown.map((c) => c.id)))}>
            All shown
          </Button>
          {STATUSES.map((s) => (
            <Button
              key={s}
              variant="outline"
              disabled={picked.length === 0}
              onClick={() => setPicked(s)}
            >
              <StatusDot status={s} />
              {STATUS_LABEL[s]}
            </Button>
          ))}
        </div>
      )}
    </main>
  );
}

/**
 * The whole box switches status, or picks the case while selecting. The cube turns and the
 * link opens the case without doing either.
 */
function CaseCard({
  c,
  search,
  canWrite,
  selected,
  onSelect,
  onSwitch,
}: {
  c: Case;
  /** The library's filter, so the case page can step through it and come back to it. */
  search: string;
  canWrite: boolean;
  /** Null when not selecting. */
  selected: boolean | null;
  onSelect: (range: boolean) => void;
  onSwitch: () => void;
}) {
  const selecting = selected !== null;
  return (
    <div
      data-testid={c.id}
      data-status={c.status}
      className={`relative flex h-full flex-col gap-2 rounded-xl border-2 p-4 transition-colors duration-150 ${STATUS_CARD[c.status]} ${
        canWrite ? "cursor-pointer select-none" : ""
      } ${selected ? "ring-3 ring-ring ring-offset-2 ring-offset-background" : ""}`}
      onClick={canWrite ? (e) => (selecting ? onSelect(e.shiftKey) : onSwitch()) : undefined}
    >
      {selecting && (
        <span
          aria-hidden
          className={`absolute top-2 left-2 grid size-5 place-items-center rounded border-2 ${
            selected ? "border-primary bg-primary text-primary-foreground" : "border-status-white-line bg-status-white"
          }`}
        >
          {selected && <CheckIcon className="size-4" />}
        </span>
      )}
      <button
        className="mx-auto w-full max-w-44 disabled:cursor-default"
        disabled={!canWrite || selecting}
        aria-label={`Rotate ${c.displayName} clockwise`}
        data-turns={c.turns}
        onClick={(e) => {
          e.stopPropagation();
          editCases([c.id], { turns: (c.turns + 1) % 4 });
        }}
      >
        <CubeView
          set={c.set}
          alg={activeAlg(c)}
          fallback={c.defaultAlg}
          view="2D"
          auf={aufOf(c.turns)}
          className={`aspect-square w-full ${selecting ? "pointer-events-none" : ""}`}
          label={`${c.displayName} picture`}
        />
      </button>
      {/* Its click reaches the box, so this is what makes the box work from a keyboard. */}
      <button
        className="flex grow flex-col gap-1 text-left disabled:cursor-default"
        disabled={!canWrite}
        aria-pressed={selecting ? selected : undefined}
        aria-label={
          selecting
            ? `Select ${c.displayName}`
            : `${c.displayName}: ${STATUS_LABEL[c.status]}. Change status`
        }
      >
        <span className="flex w-full items-baseline justify-between gap-2">
          <span className="font-semibold">{c.displayName}</span>
          <span className="text-xs">{`${c.set} #${c.number}`}</span>
        </span>
        <span className="alg line-clamp-2" title={activeAlg(c)}>
          {activeAlg(c)}
        </span>
      </button>
      <Link
        href={`/algs/${c.id}${search}`}
        prefetch={false}
        className="self-end text-xs underline underline-offset-4"
        aria-label={`${canWrite ? "Edit" : "Open"} ${c.displayName}`}
        onClick={(e) => e.stopPropagation()}
      >
        {canWrite ? "Edit" : "Open"}
      </Link>
    </div>
  );
}
