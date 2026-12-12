export type CaseSet = "F2L" | "OLL" | "PLL";
export const SETS: CaseSet[] = ["F2L", "OLL", "PLL"];
export const isSet = (v: string): v is CaseSet => (SETS as string[]).includes(v);
/** How many cases each set has. */
export const SET_SIZE: Record<CaseSet, number> = { F2L: 41, OLL: 57, PLL: 21 };
export const SEED_SIZE = SETS.reduce((n, s) => n + SET_SIZE[s], 0);
/** Where each set's own algs come from. */
export const SOURCE: Record<CaseSet, string> = { F2L: "SpeedCube", OLL: "JPerm", PLL: "JPerm" };
/** Where each set's numbers, names and groups come from. */
export const NAME_SOURCE: Record<CaseSet, string> = { F2L: "SpeedCubeDB", OLL: "JPerm", PLL: "JPerm" };
/** white = don't know, yellow = learning, green = learned */
export type Status = "white" | "yellow" | "green";
export const STATUSES: Status[] = ["white", "yellow", "green"];

/**
 * Static data from JPerm (OLL, PLL), and SpeedCube algs under SpeedCubeDB names (F2L). Never edited
 * by the app. The jperm fields hold either source. F2L ids keep SpeedCube's numbers, which can
 * differ from the number shown.
 */
export type SeedCase = {
  id: string; // "OLL-21", "PLL-T", "F2L-5"
  set: CaseSet;
  number: number;
  jpermName: string;
  group: string;
  jpermAlg: string;
  jpermAltAlgs: string[];
};

/** The algs and statuses cases start with, by case id. Built from the CSV files. */
export type Defaults = Record<string, { alg: string; status: Status }>;

/** The user's edits to one case, keyed by case id in the overlay. */
export type CaseEdit = {
  displayName?: string;
  /** The alg in use. null or missing means the default. */
  myAlg?: string | null;
  /** Every alg the user has saved for this case. */
  algs?: string[];
  status?: Status;
  notes?: string;
  /** Quarter turns clockwise from the angle the active alg starts at. */
  turns?: number;
  updatedAt: string;
};

/** How often the trainer has shown a case. Kept apart from edits so it can never overwrite one. */
export type Seen = {
  count: number;
  /** Times seen since it was last marked yellow or white. */
  since: number;
  lastAt: string | null;
  updatedAt: string;
};

/** Seed plus edits, as the UI sees it. */
export type Case = SeedCase & {
  displayName: string;
  /** Used until another is picked. */
  defaultAlg: string;
  myAlg: string | null;
  algs: string[];
  status: Status;
  notes: string;
  turns: number;
  seen: Seen;
  updatedAt: string;
};
