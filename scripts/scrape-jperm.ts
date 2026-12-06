/**
 * Builds data/seed.json from JPerm's public algorithm data.
 * https://jperm.net/algs/oll and /algs/pll are JS-rendered; the case list each
 * page shows comes from /lib/oll.js and /lib/pll.js. The files are read as text
 * and never executed. No images are downloaded.
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import type { CaseSet, SeedCase } from "../src/lib/types";

const STRING = String.raw`"(?:[^"\\]|\\.)*"`;
const ENTRY = new RegExp(
  String.raw`\{name:(${STRING}|\d+),alg:(\[(?:${STRING},?)+\]),group:(${STRING})`,
  "g",
);

async function scrape(set: CaseSet, expected: number): Promise<SeedCase[]> {
  const page = set.toLowerCase();
  const res = await fetch(`https://jperm.net/lib/${page}.js`);
  if (!res.ok) throw new Error(`${page}: HTTP ${res.status}`);
  const text = await res.text();
  const cases = [...text.matchAll(ENTRY)].map(([, name, algs, group], i): SeedCase => {
    const label = String(JSON.parse(name));
    const [jpermAlg, ...jpermAltAlgs] = JSON.parse(algs) as string[];
    return {
      id: `${set}-${label}`,
      set,
      number: set === "OLL" ? Number(label) : i + 1,
      jpermName: set === "OLL" ? `OLL ${label}` : label,
      group: JSON.parse(group),
      jpermAlg,
      jpermAltAlgs,
    };
  });
  if (cases.length !== expected)
    throw new Error(`${page}: parsed ${cases.length} cases, expected ${expected}`);
  return cases;
}

async function main() {
  const scraped = [...(await scrape("OLL", 57)), ...(await scrape("PLL", 21))];
  // F2L comes from scrape-speedcube.ts and is kept.
  const old = existsSync("data/seed.json")
    ? (JSON.parse(readFileSync("data/seed.json", "utf8")) as SeedCase[])
    : [];
  const seed = [...scraped, ...old.filter((c) => c.set === "F2L")];
  mkdirSync("data", { recursive: true });
  writeFileSync("data/seed.json", JSON.stringify(seed, null, 2) + "\n");
  console.log(`wrote ${seed.length} cases to data/seed.json`);
}

main();
