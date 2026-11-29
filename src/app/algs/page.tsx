"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import { CubeView } from "@/components/CubeView";
import { STATUS_LABEL, StatusChip } from "@/components/StatusChip";
import { algFrom, aufOf } from "@/lib/cube";
import { activeAlg, SEED } from "@/lib/state";
import { editCases, useStore } from "@/lib/store";
import { groupKey } from "@/lib/trainer";
import { STATUSES, type CaseSet, type Status } from "@/lib/types";

const SETS: CaseSet[] = ["OLL", "PLL"];
const GROUPS = [...new Set(SEED.map(groupKey))];

export default function LibraryPage() {
  const { cases, canWrite } = useStore();
  const [set, setSet] = useState<CaseSet | "all">("all");
  const [status, setStatus] = useState<Status | "all">("all");
  const [group, setGroup] = useState("all");
  const [query, setQuery] = useState("");

  const shown = useMemo(() => {
    const q = query.trim().toLowerCase();
    return cases.filter(
      (c) =>
        (set === "all" || c.set === set) &&
        (status === "all" || c.status === status) &&
        (group === "all" || groupKey(c) === group) &&
        (!q ||
          String(c.number) === q ||
          [c.displayName, c.jpermName, c.id].some((t) => t.toLowerCase().includes(q))),
    );
  }, [cases, set, status, group, query]);

  function setBulk(next: Status) {
    if (window.confirm(`Mark ${shown.length} shown cases as "${STATUS_LABEL[next]}"?`))
      editCases(shown.map((c) => c.id), { status: next });
  }

  return (
    <main className="mx-auto max-w-6xl p-4">
      <h1 className="sr-only">Library</h1>
      <div className="mb-3 flex flex-wrap gap-x-6 gap-y-1 text-sm">
        {SETS.map((s) => {
          const n = (st: Status) => cases.filter((c) => c.set === s && c.status === st).length;
          return (
            <p key={s} data-testid={`count-${s}`}>
              {`${s}: ${n("green")} green, ${n("yellow")} yellow, ${n("white")} white`}
            </p>
          );
        })}
      </div>

      <div className="mb-4 grid grid-cols-2 gap-2 md:grid-cols-4">
        <select
          aria-label="Set"
          className="field"
          value={set}
          onChange={(e) => {
            setSet(e.target.value as CaseSet | "all");
            setGroup("all");
          }}
        >
          <option value="all">OLL and PLL</option>
          {SETS.map((s) => (
            <option key={s}>{s}</option>
          ))}
        </select>
        <select
          aria-label="Status"
          className="field"
          value={status}
          onChange={(e) => setStatus(e.target.value as Status | "all")}
        >
          <option value="all">Any status</option>
          {STATUSES.map((s) => (
            <option key={s} value={s}>
              {STATUS_LABEL[s]}
            </option>
          ))}
        </select>
        <select
          aria-label="Group"
          className="field"
          value={group}
          onChange={(e) => setGroup(e.target.value)}
        >
          <option value="all">Any group</option>
          {GROUPS.filter((g) => set === "all" || g.startsWith(set)).map((g) => (
            <option key={g}>{g}</option>
          ))}
        </select>
        <input
          aria-label="Search"
          className="field"
          type="search"
          placeholder="Number or name"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
        />
      </div>

      <div className="mb-4 flex flex-wrap items-center gap-2 text-sm">
        <span className="text-muted">{shown.length} shown</span>
        {canWrite && group !== "all" && shown.length > 0 && (
          <>
            <span className="ml-2">Mark all shown:</span>
            {STATUSES.map((s) => (
              <button key={s} className="btn" onClick={() => setBulk(s)}>
                {STATUS_LABEL[s]}
              </button>
            ))}
          </>
        )}
      </div>

      <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
        {shown.map((c) => (
          <li key={c.id} data-testid={c.id} className="panel flex flex-col gap-2 p-3">
            <button
              className="mx-auto w-full max-w-40 cursor-pointer disabled:cursor-default"
              disabled={!canWrite}
              aria-label={`Rotate ${c.displayName} clockwise`}
              data-turns={c.turns}
              onClick={() => editCases([c.id], { turns: (c.turns + 1) % 4 })}
            >
              <CubeView
                set={c.set}
                alg={activeAlg(c)}
                view="2D"
                auf={aufOf(c.turns)}
                className="aspect-square w-full"
                label={`${c.displayName} picture`}
              />
            </button>
            <Link href={`/algs/${c.id}`} prefetch={false} className="flex flex-col gap-2">
              <span className="flex items-baseline justify-between gap-2">
                <span className="font-semibold">{c.displayName}</span>
                <span className="text-xs text-muted">{`${c.set} #${c.number}`}</span>
              </span>
              <span className="alg">{algFrom(activeAlg(c), aufOf(c.turns))}</span>
            </Link>
            <span className="mt-auto pt-1">
              <StatusChip
                status={c.status}
                name={c.displayName}
                onChange={canWrite ? (s) => editCases([c.id], { status: s }) : undefined}
              />
            </span>
          </li>
        ))}
      </ul>
      {shown.length === 0 && <p className="text-muted">No cases match these filters.</p>}
    </main>
  );
}
