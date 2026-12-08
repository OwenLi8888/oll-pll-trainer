import { groupKey } from "./trainer";
import { isSet, SETS, STATUSES, type Case, type CaseSet, type Status } from "./types";

export type SetFilter = CaseSet | "all";

/** What the library shows. It lives in the address, so leaving the page and coming back keeps it. */
export type LibraryFilter = {
  set: SetFilter;
  statuses: Status[];
  groups: string[];
  query: string;
};

export const NO_FILTER: LibraryFilter = { set: "all", statuses: [], groups: [], query: "" };

type Params = { get(name: string): string | null; getAll(name: string): string[] };

export function parseFilter(params: Params): LibraryFilter {
  const set = params.get("set") ?? "";
  const statuses = params.getAll("status");
  return {
    set: isSet(set) ? set : "all",
    statuses: STATUSES.filter((s) => statuses.includes(s)),
    groups: [...new Set(params.getAll("group"))],
    query: params.get("q") ?? "",
  };
}

/** The search part of the address, with "?" when it has anything. */
export function filterSearch(f: LibraryFilter): string {
  const p = new URLSearchParams();
  if (f.set !== "all") p.set("set", f.set);
  for (const s of f.statuses) p.append("status", s);
  for (const g of f.groups) p.append("group", g);
  if (f.query) p.set("q", f.query);
  const s = p.toString();
  return s ? `?${s}` : "";
}

export function matchesFilter(c: Case, f: LibraryFilter): boolean {
  const q = f.query.trim().toLowerCase();
  const groups = f.groups.filter((g) => f.set === "all" || g.startsWith(f.set));
  return (
    (f.set === "all" || c.set === f.set) &&
    (f.statuses.length === 0 || f.statuses.includes(c.status)) &&
    (groups.length === 0 || groups.includes(groupKey(c))) &&
    (!q ||
      String(c.number) === q ||
      [c.displayName, c.jpermName, c.id].some((t) => t.toLowerCase().includes(q)))
  );
}

export const SET_FILTERS: readonly SetFilter[] = [...SETS, "all"];
