/**
 * Adds the 41 F2L cases to data/seed.json from SpeedCube's public F2L page.
 * https://ca.speedcube.com.au/blogs/f2l-cfop-algorithms lists cases 1-30 and
 * ?page=2 the rest. Each case has a main alg in bold and alternates in a list.
 * The pages are read as text. No images are downloaded: pictures are drawn
 * from the algs, as they are for OLL and PLL.
 *
 * The page has no groups, so cases are grouped by where the pair starts.
 */
import { readFileSync, writeFileSync } from "node:fs";
import { caseProblem, checkSameCase, cleanAlg, pairPlace } from "../src/lib/cube";
import type { SeedCase } from "../src/lib/types";

const PAGES = [
  "https://ca.speedcube.com.au/blogs/f2l-cfop-algorithms",
  "https://ca.speedcube.com.au/blogs/f2l-cfop-algorithms?page=2",
];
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

async function group(alg: string): Promise<string> {
  const { edge, corner, whiteUp } = await pairPlace(alg);
  if (corner === "top" && edge === "top") return whiteUp ? "White on top" : "White to the side";
  if (corner === "top") return "Edge in slot";
  if (edge === "top") return "Corner in slot";
  return "Both in slot";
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

  const cases: SeedCase[] = [];
  const dropped: string[] = [];
  for (const [number, { alg, alts }] of [...found].sort(([a], [b]) => a - b)) {
    const problem = await caseProblem("F2L", alg);
    if (problem) throw new Error(`F2L ${number}: main alg ${alg} ${problem}`);
    // An alternate that solves something else is a mistake on the page (F2L 20 repeats one
    // of F2L 21's); leave it out.
    const kept: string[] = [];
    for (const alt of alts) {
      const check = await checkSameCase("F2L", alt, alg);
      if (check.ok) kept.push(alt);
      else dropped.push(`F2L ${number}: ${alt}  (${check.message})`);
    }
    cases.push({
      id: `F2L-${number}`,
      set: "F2L",
      number,
      jpermName: `F2L ${number}`,
      group: await group(alg),
      jpermAlg: alg,
      jpermAltAlgs: kept,
    });
  }

  const seed = JSON.parse(readFileSync("data/seed.json", "utf8")) as SeedCase[];
  // After OLL and PLL, so code and tests that count on OLL 1 coming first still hold.
  const next = [...seed.filter((c) => c.set !== "F2L"), ...cases];
  writeFileSync("data/seed.json", JSON.stringify(next, null, 2) + "\n");
  console.log(`wrote ${cases.length} F2L cases to data/seed.json`);
  if (dropped.length) console.log(`left out ${dropped.length} alternates:\n  ${dropped.join("\n  ")}`);
  process.exit(0); // cubing.js can keep the process alive
}

main();
