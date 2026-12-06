import { Alg } from "cubing/alg";
import type { KPattern, KPuzzle, KTransformation } from "cubing/kpuzzle";
import { cube3x3x3 } from "cubing/puzzles";
import type { CaseSet } from "./types";

/*
 * Piece order in cubing.js: edges UF UR UB UL then the rest, corners
 * UFR UBR UBL UFL then the rest. So indices 0-3 are the last layer when the
 * cube is held in its home orientation. Display code adds z2 so that yellow
 * is on top with green in front; the math here does not need it.
 */
export const AUFS = ["", "U", "U2", "U'"] as const;
export type Auf = (typeof AUFS)[number];

/** The turn made by a number of clockwise quarter turns. */
export const aufOf = (turns: number): Auf => AUFS[((turns % 4) + 4) % 4];

const ROTATIONS = ["", "x", "x2", "x'", "z", "z'"].flatMap((tip) =>
  ["", "y", "y2", "y'"].map((spin) => `${tip} ${spin}`.trim()),
);

let kpuzzlePromise: Promise<KPuzzle> | undefined;
export const getKPuzzle = () => (kpuzzlePromise ??= cube3x3x3.kpuzzle());

/** Tidies typed notation so cubing.js accepts it. */
export function cleanAlg(text: string): string {
  return text
    .replace(/[‘’ʹ′`]/g, "'")
    .replace(/([^\s(])\(/g, "$1 (")
    .replace(/\)(?=[A-Za-z(])/g, ") ")
    .replace(/\s+/g, " ")
    .trim();
}

/** Parses and checks every move is legal on a 3x3. Throws on bad input. */
export async function parseAlg(text: string): Promise<Alg> {
  const cleaned = cleanAlg(text);
  if (!cleaned) throw new Error("Alg is empty");
  const alg = new Alg(cleaned);
  (await getKPuzzle()).algToTransformation(alg);
  return alg;
}

const centers = (p: KPattern) => p.patternData.CENTERS.pieces.join();

/** The whole-cube rotation an alg leaves behind, e.g. "x" for an A perm starting with x. */
export async function netRotation(alg: Alg): Promise<string> {
  const solved = (await getKPuzzle()).defaultPattern();
  const target = centers(solved.applyAlg(alg));
  const found = ROTATIONS.find((r) => centers(solved.applyAlg(r)) === target);
  if (found === undefined) throw new Error("Alg does not return the centers");
  return found;
}

/** Moves that take a solved cube to the case, with the cube held in its starting orientation. */
export async function setupMoves(algText: string, auf: Auf = ""): Promise<string> {
  const alg = await parseAlg(algText);
  return [await netRotation(alg), alg.invert().toString(), auf].filter(Boolean).join(" ");
}

/** False for notation of the user's own, which can be shown but not drawn or played. */
export const isReadable = (algText: string): Promise<boolean> =>
  setupMoves(algText).then(
    () => true,
    () => false,
  );

/** The alg itself, or one for the same case when it cannot be read. */
export const readableAlg = async (algText: string, fallback: string): Promise<string> =>
  (await isReadable(algText)) ? algText : fallback;

async function casePattern(algText: string): Promise<KPattern> {
  return (await getKPuzzle()).defaultPattern().applyAlg(await setupMoves(algText));
}

/** The same cube held in its home orientation. */
export async function withoutRotation(p: KPattern): Promise<KPattern> {
  const solved = (await getKPuzzle()).defaultPattern();
  const held = ROTATIONS.find((r) => centers(solved.applyAlg(r)) === centers(p));
  if (held === undefined) throw new Error("Centers are not in a legal position");
  return held ? p.applyAlg(new Alg(held).invert()) : p;
}

const isIdentity = (pieces: number[], orientation: number[], from: number) =>
  pieces.every((p, i) => i < from || (p === i && orientation[i] === 0));

export function f2lSolved(p: KPattern): boolean {
  const { EDGES, CORNERS } = p.patternData;
  return (
    isIdentity(EDGES.pieces, EDGES.orientation, 4) &&
    isIdentity(CORNERS.pieces, CORNERS.orientation, 4)
  );
}

export function llOriented(p: KPattern): boolean {
  const { EDGES, CORNERS } = p.patternData;
  return [...EDGES.orientation.slice(0, 4), ...CORNERS.orientation.slice(0, 4)].every(
    (o) => o === 0,
  );
}

/** Every piece in place. */
export function llSolved({ patternData: { EDGES, CORNERS } }: KPattern): boolean {
  return (
    isIdentity(EDGES.pieces, EDGES.orientation, 0) &&
    isIdentity(CORNERS.pieces, CORNERS.orientation, 0)
  );
}
export const solvedUpToAuf = (p: KPattern): boolean => AUFS.some((u) => llSolved(p.applyAlg(u)));

/*
 * F2L cases are for the front right slot: edge FR (8) and corner DFR (4).
 * The cross and the other three slots start solved.
 */
const PAIR_EDGE = 8;
const PAIR_CORNER = 4;
const OTHER_EDGES = [4, 5, 6, 7, 9, 10, 11];
const OTHER_CORNERS = [5, 6, 7];

const inPlace = (o: { pieces: number[]; orientation: number[] }, i: number) =>
  o.pieces[i] === i && o.orientation[i] === 0;

/** Where the front right pair is: position and twist of its edge, then of its corner. */
function pairAt({ patternData: { EDGES, CORNERS } }: KPattern): number[] {
  const e = EDGES.pieces.indexOf(PAIR_EDGE);
  const c = CORNERS.pieces.indexOf(PAIR_CORNER);
  return [e, EDGES.orientation[e], c, CORNERS.orientation[c]];
}

/** Where the pair's edge and corner start, in words. Used to group the F2L cases. */
export async function pairPlace(algText: string): Promise<{ edge: "top" | "slot"; corner: "top" | "slot"; whiteUp: boolean }> {
  const [e, , c, twist] = pairAt(await casePattern(algText));
  return { edge: e < 4 ? "top" : "slot", corner: c < 4 ? "top" : "slot", whiteUp: c < 4 && twist === 0 };
}

/**
 * Identifies which case an alg solves, ignoring AUF before and after.
 * OLL compares orientation only; PLL compares the full permutation;
 * F2L compares where the front right pair is.
 */
export async function caseSignature(set: CaseSet, algText: string): Promise<string> {
  return signatureOf(set, (await getKPuzzle()).algToTransformation(await setupMoves(algText)));
}

/** The same, from the change that leads from solved to the case. */
export function signatureOf(set: CaseSet, setup: KTransformation): string {
  const solved = setup.kpuzzle.defaultPattern();
  const keys: string[] = [];
  for (const pre of AUFS)
    for (const post of AUFS) {
      const p = solved.applyAlg(pre).applyTransformation(setup).applyAlg(post);
      if (set === "F2L") {
        keys.push(JSON.stringify(pairAt(p)));
        continue;
      }
      const { EDGES: e, CORNERS: c } = p.patternData;
      const ori = [e.orientation.slice(0, 4), c.orientation.slice(0, 4)];
      keys.push(
        JSON.stringify(set === "OLL" ? ori : [...ori, e.pieces.slice(0, 4), c.pieces.slice(0, 4)]),
      );
    }
  return keys.sort()[0];
}

/** Explains why an alg is not a legitimate alg for its set, or returns null when it is. */
export async function caseProblem(set: CaseSet, algText: string): Promise<string | null> {
  let start: KPattern;
  try {
    start = await casePattern(algText);
  } catch (e) {
    return `does not parse: ${(e as Error).message}`;
  }
  if (set === "F2L") {
    const { EDGES, CORNERS } = start.patternData;
    if (!OTHER_EDGES.every((i) => inPlace(EDGES, i)) || !OTHER_CORNERS.every((i) => inPlace(CORNERS, i)))
      return "breaks the cross or another slot";
    if (inPlace(EDGES, PAIR_EDGE) && inPlace(CORNERS, PAIR_CORNER)) return "does not change the front right slot";
    return null;
  }
  if (!f2lSolved(start)) return "breaks F2L";
  if (set === "OLL" && llOriented(start)) return "does not change last layer orientation";
  if (set === "PLL" && !llOriented(start)) return "changes last layer orientation";
  if (set === "PLL" && solvedUpToAuf(start)) return "does nothing except AUF";
  return null;
}

export type AlgCheck = { ok: true } | { ok: false; message: string };

/** Does `candidate` solve the same case as `reference`, up to AUF? */
export async function checkSameCase(
  set: CaseSet,
  candidate: string,
  reference: string,
): Promise<AlgCheck> {
  const problem = await caseProblem(set, candidate);
  if (problem) return { ok: false, message: `This alg ${problem}.` };
  const [a, b] = await Promise.all([
    caseSignature(set, candidate),
    caseSignature(set, reference),
  ]);
  return a === b ? { ok: true } : { ok: false, message: "This alg solves a different case." };
}

/** Case pattern with the alg applied, rotated back upright. Used by the seed validator. */
export async function afterSolving(algText: string): Promise<KPattern> {
  const alg = await parseAlg(algText);
  const undo = new Alg(await netRotation(alg)).invert();
  return (await casePattern(algText)).applyAlg(alg).applyAlg(undo);
}
