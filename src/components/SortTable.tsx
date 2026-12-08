"use client";

import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { Button } from "@/components/ui/button";
import { compareValues, type SortValue } from "@/lib/times";

export type Column<T> = {
  name: string;
  /** What to sort by. Leave out for columns that cannot be sorted. */
  value?: (row: T) => SortValue;
  cell: (row: T) => ReactNode;
};

const PAGE = 100;

/** Checkboxes on each row. Shift-click picks every row between it and the last one clicked. */
export type Selection<T> = {
  selected: ReadonlySet<string>;
  onChange: (next: Set<string>) => void;
  /** What a row's checkbox is called for screen readers. */
  name: (row: T) => string;
};

/** A table that sorts by any column, from its header or the "Sort by" menu. */
export function SortTable<T>({
  label,
  rows,
  columns,
  rowKey,
  initial,
  initialDescending = false,
  selection,
}: {
  label: string;
  rows: T[];
  columns: Column<T>[];
  rowKey: (row: T) => string;
  initial: string;
  initialDescending?: boolean;
  selection?: Selection<T>;
}) {
  const [by, setBy] = useState(initial);
  const [descending, setDescending] = useState(initialDescending);
  const [limit, setLimit] = useState(PAGE);
  const lastPick = useRef<string | null>(null);

  const sorted = useMemo(() => {
    const value = columns.find((c) => c.name === by)?.value;
    if (!value) return rows;
    return rows
      .map((row) => ({ row, v: value(row) }))
      .sort((a, b) => compareValues(a.v, b.v, descending))
      .map((x) => x.row);
  }, [rows, columns, by, descending]);

  const keys = sorted.map(rowKey);
  const picked = selection ? keys.filter((k) => selection.selected.has(k)).length : 0;
  const all = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (all.current) all.current.indeterminate = picked > 0 && picked < keys.length;
  }, [picked, keys.length]);

  function pick(key: string, range: boolean) {
    if (!selection) return;
    const next = new Set(selection.selected);
    const from = lastPick.current ? keys.indexOf(lastPick.current) : -1;
    const to = keys.indexOf(key);
    // A range takes the state of the row clicked, so it can clear as well as pick.
    const on = !next.has(key);
    const span = range && from >= 0 ? keys.slice(Math.min(from, to), Math.max(from, to) + 1) : [key];
    for (const k of span) if (on) next.add(k); else next.delete(k);
    lastPick.current = key;
    selection.onChange(next);
  }

  function sortBy(name: string) {
    if (name === by) setDescending(!descending);
    else {
      setBy(name);
      setDescending(false);
    }
  }

  return (
    <div className="flex flex-col gap-2">
      <div className="flex flex-wrap items-center gap-2 text-sm">
        <label className="flex items-center gap-2">
          Sort by
          <select
            className="field w-auto"
            value={by}
            onChange={(e) => {
              setBy(e.target.value);
              setDescending(false);
            }}
          >
            {columns
              .filter((c) => c.value)
              .map((c) => (
                <option key={c.name}>{c.name}</option>
              ))}
          </select>
        </label>
        <Button variant="outline" onClick={() => setDescending(!descending)}>
          {descending ? "Highest first" : "Lowest first"}
        </Button>
      </div>
      <div className="overflow-x-auto">
        <table className="w-full text-sm tabular-nums" aria-label={label}>
          <thead>
            <tr className="border-b border-border text-left">
              {selection && (
                <th className="w-8 px-2 py-2">
                  <input
                    ref={all}
                    type="checkbox"
                    className="size-4 cursor-pointer accent-primary"
                    aria-label={`Select all ${keys.length}`}
                    checked={keys.length > 0 && picked === keys.length}
                    onChange={() => {
                      lastPick.current = null;
                      selection.onChange(picked === keys.length ? new Set() : new Set(keys));
                    }}
                  />
                </th>
              )}
              {columns.map((c) => (
                <th
                  key={c.name}
                  className="px-2 py-2 font-medium whitespace-nowrap"
                  aria-sort={c.name !== by ? undefined : descending ? "descending" : "ascending"}
                >
                  {c.value ? (
                    <button className="cursor-pointer" onClick={() => sortBy(c.name)}>
                      {c.name}
                      {c.name === by && <span aria-hidden>{descending ? " ▼" : " ▲"}</span>}
                    </button>
                  ) : (
                    c.name
                  )}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {sorted.slice(0, limit).map((row) => (
              <tr
                key={rowKey(row)}
                className="border-b border-border data-selected:bg-muted"
                data-selected={selection?.selected.has(rowKey(row)) || undefined}
              >
                {selection && (
                  <td className="px-2 py-1.5">
                    <input
                      type="checkbox"
                      className="size-4 cursor-pointer accent-primary"
                      aria-label={`Select ${selection.name(row)}`}
                      checked={selection.selected.has(rowKey(row))}
                      onChange={() => {}}
                      onClick={(e) => pick(rowKey(row), e.shiftKey)}
                    />
                  </td>
                )}
                {columns.map((c) => (
                  <td key={c.name} className="px-2 py-1.5 whitespace-nowrap">
                    {c.cell(row)}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {sorted.length > limit && (
        <Button variant="outline" className="self-center" onClick={() => setLimit(limit + PAGE)}>
          {`Show more (${sorted.length - limit} left)`}
        </Button>
      )}
    </div>
  );
}
