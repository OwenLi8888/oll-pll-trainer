/**
 * Adds the 41 F2L cases to data/seed.json from SpeedCube's public F2L page.
 * https://ca.speedcube.com.au/blogs/f2l-cfop-algorithms lists cases 1-30 and
 * ?page=2 the rest. Each case has a main alg in bold and alternates in a list.
 * The pages are read as text. No images are downloaded: pictures are drawn
 * from the algs, as they are for OLL and PLL.
 *
 * The cases are numbered, named and grouped as SpeedCubeDB does
 * (https://speedcubedb.com/a/3x3/F2L). Each SpeedCube case is matched to the
 * SpeedCubeDB case its algs solve, using the setup moves SpeedCubeDB gives.
 * The ids keep SpeedCube's numbers, so progress saved under them stays with
 * the same case.
 */
import { readFileSync, writeFileSync } from "node:fs";
import { caseProblem, caseSignature, checkSameCase, cleanAlg, getKPuzzle, signatureOf } from "../src/lib/cube";
import type { SeedCase } from "../src/lib/types";

const PAGES = [
  "https://ca.speedcube.com.au/blogs/f2l-cfop-algorithms",
  "https://ca.speedcube.com.au/blogs/f2l-cfop-algorithms?page=2",
];
const NAMES_PAGE = "https://speedcubedb.com/a/3x3/F2L";
const EXPECTED = 41;

const CASE = /class="link">F2L(\d+)<\/a><\/u><\/strong>\s*<p><strong>([\s\S]*?)<\/strong><\/p><p><i>([\s\S]*?)<\/i><\/p>/g;
const ITEM = /<li[^>]*>([\s\S]*?)<\/li>/g;

const text = (html: string) =>
  html
    .replace(/<[^>]*>/g, "")
    .replace(/&#39;|&#x27;|&rsquo;/g, "'")
    .replace(/&amp;/g, "&")
    .replace(/&nbsp;/g, " ");

/** Typos on the page, each checked to solve its case once corrected. */
const FIXES: Record<string, string> = {
  "y2 U' L U L' U2 L U' L": "y2 U' L U L' U2 L U' L'", // F2L 5: the last L' lost its prime
};

/** Writing the page uses that cubing.js does not read: "U2 '" and "U2'" both mean U2. */
const tidy = (alg: string) => {
  const clean = cleanAlg(alg).replace(/2 ?'/g, "2");
  return FIXES[clean] ?? clean;
};

const BLOCK = /<div class="row singlealgorithm[\s\S]*?(?=<div class="row singlealgorithm|$)/g;

/** SpeedCubeDB's number and group for each case, by the case's signature. */
async function speedCubeDb(): Promise<Map<string, { number: number; group: string }>> {
  const res = await fetch(NAMES_PAGE, { headers: { "User-Agent": "Mozilla/5.0" } });
  if (!res.ok) throw new Error(`${NAMES_PAGE}: HTTP ${res.status}`);
  const kpuzzle = await getKPuzzle();
  const found = new Map<string, { number: number; group: string }>();
  for (const [block] of (await res.text()).matchAll(BLOCK)) {
    const number = Number(/data-alg="F2L (\d+)"/.exec(block)?.[1]);
    const group = text(/data-subgroup="([^"]*)"/.exec(block)?.[1] ?? "");
    const setup = text(/<div class="setup-case[^>]*><div>setup:<\/div>([^<]*)<\/div>/.exec(block)?.[1] ?? "").trim();
    if (!number || !group || !setup) throw new Error(`could not read a case on ${NAMES_PAGE}`);
    const signature = signatureOf("F2L", kpuzzle.algToTransformation(cleanAlg(setup)));
    if (found.has(signature)) throw new Error(`SpeedCubeDB F2L ${number} repeats F2L ${found.get(signature)!.number}`);
    found.set(signature, { number, group });
  }
  if (found.size !== EXPECTED) throw new Error(`read ${found.size} cases on ${NAMES_PAGE}, expected ${EXPECTED}`);
  return found;
}

async function main() {
  const found = new Map<number, { alg: string; alts: string[] }>();
  for (const url of PAGES) {
    const res = await fetch(url);
    if (!res.ok) throw new Error(`${url}: HTTP ${res.status}`);
    for (const [, n, main, list] of (await res.text()).matchAll(CASE)) {
      const alts = [...list.matchAll(ITEM)].map(([, li]) => tidy(text(li)));
      found.set(Number(n), { alg: tidy(text(main)), alts });
    }
  }
  if (found.size !== EXPECTED) throw new Error(`parsed ${found.size} cases, expected ${EXPECTED}`);

  const names = await speedCubeDb();
  const cases: SeedCase[] = [];
  const dropped: string[] = [];
  for (const [number, { alg, alts }] of found) {
    const problem = await caseProblem("F2L", alg);
    if (problem) throw new Error(`F2L ${number}: main alg ${alg} ${problem}`);
    // An alternate that solves something else is a mistake on the page (SpeedCube's F2L 20
    // repeats one of its F2L 21's); leave it out.
    const kept: string[] = [];
    for (const alt of alts) {
      const check = await checkSameCase("F2L", alt, alg);
      if (check.ok) kept.push(alt);
      else dropped.push(`F2L ${number}: ${alt}  (${check.message})`);
    }
    const named = names.get(await caseSignature("F2L", alg));
    if (!named) throw new Error(`F2L ${number}: no SpeedCubeDB case matches ${alg}`);
    names.delete(await caseSignature("F2L", alg)); // each is used once
    cases.push({
      id: `F2L-${number}`,
      set: "F2L",
      number: named.number,
      jpermName: `F2L ${named.number}`,
      group: named.group,
      jpermAlg: alg,
      jpermAltAlgs: kept,
    });
  }

  cases.sort((a, b) => a.number - b.number);
  const seed = JSON.parse(readFileSync("data/seed.json", "utf8")) as SeedCase[];
  // After OLL and PLL, so code and tests that count on OLL 1 coming first still hold.
  const next = [...seed.filter((c) => c.set !== "F2L"), ...cases];
  writeFileSync("data/seed.json", JSON.stringify(next, null, 2) + "\n");
  console.log(`wrote ${cases.length} F2L cases to data/seed.json`);
  if (dropped.length) console.log(`left out ${dropped.length} alternates:\n  ${dropped.join("\n  ")}`);
  process.exit(0); // cubing.js can keep the process alive
}

main();
