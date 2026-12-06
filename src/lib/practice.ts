/* Works out which cases need practice, from their status and recorded times. */

import type { TimedSolve } from "./state";
import { resultOf } from "./times";
import type { Case, CaseSet } from "./types";

const RECENT = 12; // solves that count as current form
const DAY = 24 * 60 * 60 * 1000;

export type Form = {
  count: number; // every solve
  mean: number | null; // recent, without DNFs
  dnfs: number; // recent
  recent: number;
  spread: number; // recent deviation divided by mean
  lastAt: number | null;
};
const EMPTY: Form = { count: 0, mean: null, dnfs: 0, recent: 0, spread: 0, lastAt: null };

/** Current form per case id. `solves` is oldest first. */
export function formByCase(solves: TimedSolve[]): Map<string, Form> {
  const groups = new Map<string, TimedSolve[]>();
  for (const s of solves) {
    const list = groups.get(s.caseId);
    if (list) list.push(s);
    else groups.set(s.caseId, [s]);
  }
  return new Map(
    [...groups].map(([id, all]) => {
      const recent = all.slice(-RECENT);
      const done = recent.map(resultOf).filter(Number.isFinite);
      const mean = done.length ? done.reduce((a, b) => a + b, 0) / done.length : null;
      const deviation =
        mean !== null && done.length > 1
          ? Math.sqrt(done.reduce((a, x) => a + (x - mean) ** 2, 0) / (done.length - 1))
          : 0;
      return [
        id,
        {
          count: all.length,
          mean,
          dnfs: recent.length - done.length,
          recent: recent.length,
          spread: mean ? deviation / mean : 0,
          lastAt: Date.parse(all[all.length - 1].at),
        },
      ];
    }),
  );
}

/** Your average per set: the mean of each timed case's own mean, so no case counts twice. */
export function setAverages(cases: Case[], forms: Map<string, Form>): Record<CaseSet, number | null> {
  const average = (set: CaseSet) => {
    const means = cases
      .filter((c) => c.set === set)
      .map((c) => forms.get(c.id)?.mean ?? null)
      .filter((m): m is number => m !== null);
    return means.length ? means.reduce((a, b) => a + b, 0) / means.length : null;
  };
  return { F2L: average("F2L"), OLL: average("OLL"), PLL: average("PLL") };
}

export type Need = { id: string; weight: number; reason: string };

const secs = (ms: number) => `${(ms / 1000).toFixed(1)} s`;
const STATUS_WEIGHT = { yellow: 3, green: 1, white: 0.5 };

/** How much one case should come up, and the main reason why. */
export function needFor(c: Case, form: Form = EMPTY, average: number | null, now: number): Need {
  const factors: [number, string][] = [];
  const ratio = form.mean !== null && average ? form.mean / average : null;

  if (ratio !== null && form.count >= 2 && ratio > 1.1)
    factors.push([
      Math.min(3, ratio ** 2),
      `slow: ${secs(form.mean!)}, your ${c.set} average is ${secs(average!)}`,
    ]);
  if (form.dnfs > 0)
    factors.push([
      1 + Math.min(1, (2 * form.dnfs) / form.recent),
      `${form.dnfs} DNF in the last ${form.recent}`,
    ]);
  if (form.recent >= 4 && form.spread > 0.35) factors.push([1.5, "uneven times"]);
  if (form.lastAt !== null) {
    const days = Math.floor((now - form.lastAt) / DAY);
    if (days >= 2) factors.push([1 + Math.min(1, days / 14), `not timed for ${days} days`]);
  } else if (c.status !== "white") factors.push([1.5, "not timed yet"]);

  const steady =
    c.status === "green" && form.count >= 5 && form.dnfs === 0 && ratio !== null && ratio <= 1;
  const top = factors.sort((a, b) => b[0] - a[0])[0];
  const fallback = { yellow: "you are learning it", green: "keeping it fresh", white: "new case" };
  return {
    id: c.id,
    weight: factors.reduce((w, [f]) => w * f, STATUS_WEIGHT[c.status]) * (steady ? 0.4 : 1),
    reason: top?.[1] ?? fallback[c.status],
  };
}

export function needs(cases: Case[], solves: TimedSolve[], now: number): Map<string, Need> {
  const forms = formByCase(solves);
  const averages = setAverages(cases, forms);
  return new Map(cases.map((c) => [c.id, needFor(c, forms.get(c.id), averages[c.set], now)]));
}

/**
 * The cases your times say are weakest, worst first. Status does not count here, and a case
 * needs at least two solves and a real problem to be listed.
 */
export function weakest(cases: Case[], solves: TimedSolve[], now: number, limit = 10): Need[] {
  const forms = formByCase(solves);
  const averages = setAverages(cases, forms);
  return cases
    .filter((c) => (forms.get(c.id)?.count ?? 0) >= 2)
    .map((c) => needFor({ ...c, status: "green" }, forms.get(c.id), averages[c.set], now))
    .filter((n) => n.weight > 1)
    .sort((a, b) => b.weight - a.weight)
    .slice(0, limit);
}

/** Weighted pick. Never `avoid`, unless it is the only choice. */
export function pickCase(
  pool: string[],
  weights: Map<string, Need>,
  avoid?: string,
  random = Math.random,
): string | undefined {
  const choices = pool.length > 1 ? pool.filter((id) => id !== avoid) : pool;
  const weight = (id: string) => weights.get(id)?.weight ?? 1;
  let left = random() * choices.reduce((sum, id) => sum + weight(id), 0);
  for (const id of choices) {
    left -= weight(id);
    if (left < 0) return id;
  }
  return choices.at(-1);
}
