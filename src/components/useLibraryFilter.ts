"use client";

import { useSearchParams } from "next/navigation";
import { useEffect, useState } from "react";
import { filterSearch, NO_FILTER, parseFilter, type LibraryFilter } from "@/lib/library";

const KEY = "library-filter";

/** The search the library last had in this tab, so the nav link and back buttons return to it. */
function remembered(): string {
  try {
    return sessionStorage.getItem(KEY) ?? "";
  } catch {
    return "";
  }
}

/**
 * The library's filter. The address holds it; a bare /algs takes the one last used in this tab.
 * Needs a Suspense boundary, as it reads the address.
 */
export function useLibraryFilter(): [LibraryFilter, (f: LibraryFilter) => void] {
  const params = useSearchParams();
  const [filter, setFilter] = useState<LibraryFilter>(() => {
    if (params.size > 0) return parseFilter(params);
    if (typeof window === "undefined") return NO_FILTER;
    return parseFilter(new URLSearchParams(remembered()));
  });

  useEffect(() => {
    const search = filterSearch(filter);
    try {
      sessionStorage.setItem(KEY, search);
    } catch {
      // Private windows may refuse; the address still holds it.
    }
    // Replace, not push: changing a filter should not take a back press to undo.
    if (window.location.search !== search)
      window.history.replaceState(window.history.state, "", window.location.pathname + search);
  }, [filter]);

  return [filter, setFilter];
}

/** The filter a case page was opened with, to step through those cases and to go back to. */
export function useOpenedFilter(): { filter: LibraryFilter; search: string } {
  const filter = parseFilter(useSearchParams());
  return { filter, search: filterSearch(filter) };
}
