/** Checks data/seed.json is complete and every alg does what it claims. */
import { readFileSync } from "node:fs";
import {
  afterSolving,
  caseSignature,
  checkSameCase,
  f2lSolved,
  caseProblem,
  llOriented,
  solvedUpToAuf,
} from "../src/lib/cube";
import { SET_SIZE, SETS, type SeedCase } from "../src/lib/types";

// Anything beyond these keys could be personal data that does not belong here.
const KEYS = "group,id,jpermAlg,jpermAltAlgs,jpermName,number,set";

async function main() {
  const seed = JSON.parse(readFileSync("data/seed.json", "utf8")) as SeedCase[];
  const failures: string[] = [];
  let algs = 0;

  for (const set of SETS) {
    const expected = SET_SIZE[set];
    const numbers = seed
      .filter((c) => c.set === set)
      .map((c) => c.number)
      .sort((a, b) => a - b);
    const want = Array.from({ length: expected }, (_, i) => i + 1);
    if (numbers.join() !== want.join())
      failures.push(`${set}: numbers are not exactly 1 to ${expected}`);
  }

  const seen = new Map<string, string>();
  for (const c of seed) {
    if (Object.keys(c).sort().join() !== KEYS) failures.push(`${c.id}: unexpected fields`);
    algs++;
    const problem = await caseProblem(c.set, c.jpermAlg);
    if (problem) {
      failures.push(`${c.id}: ${c.jpermAlg}  (${problem})`);
      continue;
    }
    const end = await afterSolving(c.jpermAlg);
    const solved =
      c.set === "F2L" ? f2lSolved(end) : c.set === "OLL" ? f2lSolved(end) && llOriented(end) : solvedUpToAuf(end);
    if (!solved) failures.push(`${c.id}: ${c.jpermAlg}  (does not solve its own case)`);

    // Undo-then-redo always solves, so also require that no two cases match.
    const key = `${c.set} ${await caseSignature(c.set, c.jpermAlg)}`;
    if (seen.has(key)) failures.push(`${c.id}: same case as ${seen.get(key)}  ${c.jpermAlg}`);
    seen.set(key, c.id);

    for (const alt of c.jpermAltAlgs) {
      algs++;
      const check = await checkSameCase(c.set, alt, c.jpermAlg);
      if (!check.ok) failures.push(`${c.id} alternate: ${alt}  (${check.message})`);
    }
  }

  console.log(`${seed.length} cases, ${algs} algs, ${seen.size} distinct cases`);
  if (failures.length) {
    console.error(`${failures.length} failures:\n  ${failures.join("\n  ")}`);
    process.exit(1);
  }
  console.log("seed is valid");
  process.exit(0); // cubing.js can keep the process alive
}

main();
