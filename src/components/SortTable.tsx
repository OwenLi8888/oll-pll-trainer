"use client";

import { useMemo, useState, type ReactNode } from "react";
import { Button } from "@/components/ui/button";
import { compareValues, type SortValue } from "@/lib/times";

export type Column<T> = {
  name: string;
  /** What to sort by. Leave out for columns that cannot be sorted. */
  value?: (row: T) => SortValue;
  cell: (row: T) => ReactNode;
};

const PAGE = 100;

/** A table that sorts by any column, from its header or the "Sort by" menu. */
export function SortTable<T>({
  label,
  rows,
  columns,
  rowKey,
  initial,
  initialDescending = false,
}: {
  label: string;
  rows: T[];
  columns: Column<T>[];
  rowKey: (row: T) => string;
  initial: string;
  initialDescending?: boolean;
}) {
  const [by, setBy] = useState(initial);
  const [descending, setDescending] = useState(initialDescending);
  const [limit, setLimit] = useState(PAGE);

  const sorted = useMemo(() => {
    const value = columns.find((c) => c.name === by)?.value;
    if (!value) return rows;
    return rows
      .map((row) => ({ row, v: value(row) }))
      .sort((a, b) => compareValues(a.v, b.v, descending))
      .map((x) => x.row);
  }, [rows, columns, by, descending]);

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
              <tr key={rowKey(row)} className="border-b border-border">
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
