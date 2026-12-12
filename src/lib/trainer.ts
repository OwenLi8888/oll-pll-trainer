import { isTimerMode, type TimerMode } from "./modes";
import { DEFAULT_SESSION, validId } from "./times";
import { SEED_SIZE, SETS, STATUSES, type Case, type CaseSet, type Status } from "./types";

export type TrainerSettings = {
  sets: CaseSet[];
  statuses: Status[];
  groups: string[]; // "OLL: Dot"; empty means every group
  /** Case ids to drill instead of using the filters above. Empty means use the filters. */
  only: string[];
  mode: "auto" | "manual";
  seconds: number;
  /** best: the saved angle with no extra U moves. random: turned from there. */
  orientation: "best" | "random";
  /** Quarter turns clockwise that random may pick. Empty means all. */
  turns: number[];
  blocked: boolean; // one group at a time instead of mixed
  smart: boolean; // show cases that need practice more often
  showAlg: boolean;
  view: "3D" | "2D";
  timer: boolean; // time each solve instead of only flashing cases
  /** Without the timer and not automatic: save how long each case was up before moving on. */
  timeNext: boolean;
  splitRecognition: boolean; // hide the case until the start, then time spotting it and doing it
  showTime: boolean; // while solving; the result always shows
  sessionId: string; // where new times are recorded
  solveMode: TimerMode; // what the Timer page is timing
  inspection: boolean; // 15 seconds before full solves, crosses and first pairs
  splitStages: boolean; // each press ends a stage instead of the whole solve
  /** Which cases its OLL and PLL scrambles give, and from which angle. No groups means all. */
  scrambleStatuses: Status[];
  scrambleGroups: string[];
  scrambleAngle: "best" | "random";
};

export const DEFAULT_SETTINGS: TrainerSettings = {
  sets: ["OLL", "PLL"],
  statuses: ["white", "yellow", "green"],
  groups: [],
  only: [],
  mode: "manual",
  seconds: 8,
  orientation: "random",
  turns: [0, 1, 2, 3],
  blocked: false,
  smart: false,
  showAlg: false,
  view: "3D",
  timer: false,
  timeNext: true,
  splitRecognition: false,
  showTime: true,
  sessionId: DEFAULT_SESSION,
  solveMode: "333",
  inspection: false,
  splitStages: false,
  scrambleStatuses: ["white", "yellow", "green"],
  scrambleGroups: [],
  scrambleAngle: "random",
};

export const MIN_SECONDS = 1;
export const MAX_SECONDS = 30;

/** Cases per 60 seconds at a pace, and the pace for that many cases. */
export const casesPerMinute = (seconds: number) => Math.round(60 / seconds);
export const secondsFor = (perMinute: number) => Math.round(6000 / perMinute) / 100;

export const TURN_NAMES = ["Not turned", "Clockwise", "Flipped (180)", "Counterclockwise"];

/** The turn to add for a case, from a random number in [0, 1). */
export function turnFor(s: TrainerSettings, random: number): number {
  if (s.orientation === "best") return 0;
  const allowed = s.turns.length ? s.turns : [0, 1, 2, 3];
  return allowed[Math.floor(random * allowed.length)];
}

export const groupKey = (c: { set: CaseSet; group: string }) => `${c.set}: ${c.group}`;

export function cleanTrainerSettings(input: unknown): TrainerSettings {
  const raw = (typeof input === "object" && input !== null ? input : {}) as Record<string, unknown>;
  const d = DEFAULT_SETTINGS;
  const pick = <T,>(v: unknown, allowed: readonly T[], fallback: T[]) =>
    Array.isArray(v) ? allowed.filter((a) => v.includes(a)) : fallback;
  const bool = (v: unknown, fallback: boolean) => (typeof v === "boolean" ? v : fallback);
  const groups = (v: unknown, fallback: string[]) =>
    Array.isArray(v)
      ? v.filter((g): g is string => typeof g === "string").slice(0, 50).map((g) => g.slice(0, 60))
      : fallback;
  const seconds = typeof raw.seconds === "number" && Number.isFinite(raw.seconds) ? raw.seconds : d.seconds;
  return {
    sets: pick(raw.sets, SETS, d.sets),
    statuses: pick(raw.statuses, STATUSES, d.statuses),
    groups: groups(raw.groups, d.groups),
    only: Array.isArray(raw.only)
      ? raw.only
          .filter((id): id is string => typeof id === "string" && /^(F2L|OLL|PLL)-\w{1,3}$/.test(id))
          .slice(0, SEED_SIZE)
      : d.only,
    mode: raw.mode === "auto" || raw.mode === "manual" ? raw.mode : d.mode,
    seconds: Math.min(MAX_SECONDS, Math.max(MIN_SECONDS, Math.round(seconds * 100) / 100)),
    orientation:
      raw.orientation === "best" || raw.orientation === "random"
        ? raw.orientation
        : raw.randomAuf === false // the older on/off setting
          ? "best"
          : d.orientation,
    turns: pick(raw.turns, [0, 1, 2, 3], d.turns),
    blocked: bool(raw.blocked, d.blocked),
    smart: bool(raw.smart, d.smart),
    showAlg: bool(raw.showAlg, d.showAlg),
    view: raw.view === "2D" || raw.view === "3D" ? raw.view : d.view,
    timer: bool(raw.timer, d.timer),
    timeNext: bool(raw.timeNext, d.timeNext),
    splitRecognition: bool(raw.splitRecognition, d.splitRecognition),
    showTime: bool(raw.showTime, d.showTime),
    sessionId:
      typeof raw.sessionId === "string" && validId(raw.sessionId) ? raw.sessionId : d.sessionId,
    solveMode: isTimerMode(raw.solveMode) ? raw.solveMode : d.solveMode,
    inspection: bool(raw.inspection, d.inspection),
    splitStages: bool(raw.splitStages, d.splitStages),
    scrambleStatuses: pick(raw.scrambleStatuses, STATUSES, d.scrambleStatuses),
    scrambleGroups: groups(raw.scrambleGroups, d.scrambleGroups),
    scrambleAngle: raw.scrambleAngle === "best" ? "best" : "random",
  };
}

export const inPool = (c: Case, s: TrainerSettings) =>
  s.only.length
    ? s.only.includes(c.id)
    : s.sets.includes(c.set) &&
      s.statuses.includes(c.status) &&
      (s.groups.length === 0 || s.groups.includes(groupKey(c)));

const REVIEW_DAYS = 7;

/** Cases worth reviewing: the ones being learned, and learned ones not seen for a week. */
export const reviewIds = (cases: Case[], now: number): string[] =>
  cases
    .filter(
      (c) =>
        c.status === "yellow" ||
        (c.status === "green" &&
          (!c.seen.lastAt || now - Date.parse(c.seen.lastAt) >= REVIEW_DAYS * 24 * 60 * 60 * 1000)),
    )
    .map((c) => c.id);

const HONEST_SHOWINGS = 3;

/** Whether a case has come up enough, with no step back in between, to be called learned. */
export const earnedGreen = (c: Case): boolean =>
  c.status === "green" || c.seen.since + 1 >= HONEST_SHOWINGS; // plus the showing on screen

/** A round that finishes one group before the next. Groups and the cases in them are shuffled. */
export function blockedBag(cases: Case[], avoidFirst?: string, random = Math.random): string[] {
  const groups = new Map<string, string[]>();
  for (const c of cases) groups.set(groupKey(c), [...(groups.get(groupKey(c)) ?? []), c.id]);
  const order = shuffleBag([...groups.keys()], undefined, random);
  return order.flatMap((g, i) => shuffleBag(groups.get(g)!, i === 0 ? avoidFirst : undefined, random));
}

/** Cases that OLL or PLL scrambles may give. Groups of the other set do not count. */
export function inScramblePool(c: Case, mode: "oll" | "pll", s: TrainerSettings): boolean {
  const set = mode === "oll" ? "OLL" : "PLL";
  const groups = s.scrambleGroups.filter((g) => g.startsWith(set));
  return (
    c.set === set &&
    s.scrambleStatuses.includes(c.status) &&
    (groups.length === 0 || groups.includes(groupKey(c)))
  );
}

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
