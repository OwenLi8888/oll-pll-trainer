import { DEFAULT_SESSION, validId } from "./times";
import { STATUSES, type Case, type CaseSet, type Status } from "./types";

export type TrainerSettings = {
  sets: CaseSet[];
  statuses: Status[];
  groups: string[]; // "OLL: Dot"; empty means every group
  mode: "auto" | "manual";
  seconds: number;
  randomAuf: boolean;
  showAlg: boolean;
  view: "3D" | "2D";
  timer: boolean; // time each solve instead of only flashing cases
  showTime: boolean; // while solving; the result always shows
  sessionId: string; // where new times are recorded
};

export const DEFAULT_SETTINGS: TrainerSettings = {
  sets: ["OLL", "PLL"],
  statuses: ["white", "yellow", "green"],
  groups: [],
  mode: "manual",
  seconds: 8,
  randomAuf: true,
  showAlg: false,
  view: "3D",
  timer: false,
  showTime: true,
  sessionId: DEFAULT_SESSION,
};

export const MIN_SECONDS = 1;
export const MAX_SECONDS = 30;

/** Cases per 60 seconds at a pace, and the pace for that many cases. */
export const casesPerMinute = (seconds: number) => Math.round(60 / seconds);
export const secondsFor = (perMinute: number) => Math.round(6000 / perMinute) / 100;

export const groupKey = (c: { set: CaseSet; group: string }) => `${c.set}: ${c.group}`;

export function cleanTrainerSettings(input: unknown): TrainerSettings {
  const raw = (typeof input === "object" && input !== null ? input : {}) as Record<string, unknown>;
  const d = DEFAULT_SETTINGS;
  const pick = <T,>(v: unknown, allowed: readonly T[], fallback: T[]) =>
    Array.isArray(v) ? allowed.filter((a) => v.includes(a)) : fallback;
  const bool = (v: unknown, fallback: boolean) => (typeof v === "boolean" ? v : fallback);
  const seconds = typeof raw.seconds === "number" && Number.isFinite(raw.seconds) ? raw.seconds : d.seconds;
  return {
    sets: pick(raw.sets, ["OLL", "PLL"] as const, d.sets),
    statuses: pick(raw.statuses, STATUSES, d.statuses),
    groups: Array.isArray(raw.groups)
      ? raw.groups.filter((g): g is string => typeof g === "string").slice(0, 50).map((g) => g.slice(0, 60))
      : d.groups,
    mode: raw.mode === "auto" || raw.mode === "manual" ? raw.mode : d.mode,
    seconds: Math.min(MAX_SECONDS, Math.max(MIN_SECONDS, Math.round(seconds * 100) / 100)),
    randomAuf: bool(raw.randomAuf, d.randomAuf),
    showAlg: bool(raw.showAlg, d.showAlg),
    view: raw.view === "2D" || raw.view === "3D" ? raw.view : d.view,
    timer: bool(raw.timer, d.timer),
    showTime: bool(raw.showTime, d.showTime),
    sessionId:
      typeof raw.sessionId === "string" && validId(raw.sessionId) ? raw.sessionId : d.sessionId,
  };
}

export const inPool = (c: Case, s: TrainerSettings) =>
  s.sets.includes(c.set) &&
  s.statuses.includes(c.status) &&
  (s.groups.length === 0 || s.groups.includes(groupKey(c)));

/** A shuffled round of ids. Never starts with `avoidFirst`, so rounds do not repeat back to back. */
export function shuffleBag(ids: string[], avoidFirst?: string, random = Math.random): string[] {
  const bag = [...ids];
  for (let i = bag.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [bag[i], bag[j]] = [bag[j], bag[i]];
  }
  if (bag.length > 1 && bag[0] === avoidFirst) [bag[0], bag[bag.length - 1]] = [bag[bag.length - 1], bag[0]];
  return bag;
}
