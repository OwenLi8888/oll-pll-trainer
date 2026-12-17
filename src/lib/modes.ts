/* What a recorded time is a time of. Different modes are never averaged together. */

import type { CaseSet } from "./types";

export type Mode = "drill" | "next" | "round" | "333" | "cross" | "pair" | "oll" | "pll";

type ModeInfo = {
  name: string;
  /** Parts of the solve that can be timed one by one, in order. */
  stages: string[];
  /** The set its cases come from, when every solve is of one case. */
  set?: CaseSet | "any";
  how: string;
};

export const MODES: Record<Mode, ModeInfo> = {
  drill: { name: "Trainer cases", stages: ["Recognition", "Execution"], set: "any", how: "" },
  // How long each case was up in the trainer, without its timer, before space moved on.
  next: { name: "Space to next", stages: [], set: "any", how: "" },
  // How long a whole trainer round took, from its first case showing to moving past its last.
  round: { name: "Trainer rounds", stages: [], how: "" },
  "333": {
    name: "Full solve",
    stages: ["Cross", "F2L", "OLL", "PLL"],
    how: "Solve the whole cube.",
  },
  cross: { name: "Cross", stages: [], how: "Stop when the cross is done." },
  pair: {
    name: "Cross + first pair",
    stages: ["Cross", "First pair"],
    how: "Stop when the cross and one F2L pair are done.",
  },
  oll: {
    name: "OLL",
    stages: [],
    set: "OLL",
    how: "Scramble a solved cube with yellow on top and green in front. Stop when the top is yellow.",
  },
  pll: {
    name: "PLL",
    stages: [],
    set: "PLL",
    how: "Scramble a solved cube with yellow on top and green in front. Stop when it is solved.",
  },
};

export const ALL_MODES = Object.keys(MODES) as Mode[];
/** Everything the Timer page offers. The trainer records drills, space to next and rounds. */
export const TIMER_MODES = (["333", "cross", "pair", "oll", "pll"] as const) satisfies readonly Mode[];
export type TimerMode = (typeof TIMER_MODES)[number];

export const isMode = (v: unknown): v is Mode => typeof v === "string" && Object.hasOwn(MODES, v);
export const isTimerMode = (v: unknown): v is TimerMode => TIMER_MODES.some((m) => m === v);
