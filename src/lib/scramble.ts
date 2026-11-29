import type { KPattern } from "cubing/kpuzzle";
import { AUFS, getKPuzzle, setupMoves, type Auf } from "./cube";

// In the browser these load unbundled; see scripts/vendor-cubing.mjs.
const vendored = (part: string) =>
  import(/* turbopackIgnore: true */ /* @vite-ignore */ `/vendor/cubing/${part}/index.js`);
const loadSearch = (): Promise<typeof import("cubing/search")> =>
  typeof window === "undefined" ? import("cubing/search") : vendored("search");
const loadScramble = (): Promise<typeof import("cubing/scramble")> =>
  typeof window === "undefined" ? import("cubing/scramble") : vendored("scramble");

const randomAuf = () => AUFS[Math.floor(Math.random() * 4)];

/**
 * A solved cube with only the last layer left to do, as if the case came up in a solve.
 * For OLL a PLL is hidden underneath, so the case looks like a real one.
 */
export async function lastLayerPattern(
  alg: string,
  auf: Auf,
  preAuf: Auf,
  hidden?: { alg: string; auf: Auf },
): Promise<KPattern> {
  const moves = [
    preAuf,
    hidden ? await setupMoves(hidden.alg, hidden.auf) : "",
    await setupMoves(alg, auf),
  ];
  return (await getKPuzzle()).defaultPattern().applyAlg(moves.filter(Boolean).join(" "));
}

/** Moves that reach a pattern without giving its alg away: the inverse of a computed solution. */
export async function scrambleFor(pattern: KPattern): Promise<string> {
  const { experimentalSolve3x3x3IgnoringCenters } = await loadSearch();
  const solution = await experimentalSolve3x3x3IgnoringCenters(pattern);
  return solution.invert().toString().replaceAll("2'", "2");
}

export async function caseScramble(
  alg: string,
  auf: Auf,
  preAuf: Auf,
  hiddenAlg?: string,
): Promise<string> {
  const hidden = hiddenAlg ? { alg: hiddenAlg, auf: randomAuf() } : undefined;
  return scrambleFor(await lastLayerPattern(alg, auf, preAuf, hidden));
}

/** A random-state scramble of the whole cube. */
export async function fullScramble(): Promise<string> {
  const { randomScrambleForEvent } = await loadScramble();
  return (await randomScrambleForEvent("333")).toString();
}
