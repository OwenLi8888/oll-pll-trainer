/** Builds data/defaults.json from oll_algs.csv and pll_algs.csv: writes the trigger names out as moves and checks every alg. */
import { readFileSync, writeFileSync } from "node:fs";
import { checkSameCase, cleanAlg } from "../src/lib/cube";
import { splitCsv } from "../src/lib/importer";
import { STATUSES, type Defaults, type SeedCase } from "../src/lib/types";

const TRIGGERS: Record<string, string> = {
  Sexy: "R U R' U'",
  "Reverse Sexy": "U R U' R'",
  "Lefty Sexy": "L' U' L U",
  "Lefty Reverse Sexy": "U' L' U L",
  Sledge: "R' F R F'",
  "Left Sledge": "L F' L' F",
  Hedge: "F R' F' R",
  Sune1: "R U R' U R U2 R'",
  Sune2: "R' U2 R U R' U R",
  Antisune1: "R' U' R U' R' U2 R",
  Antisune2: "R U2 R' U' R U' R'",
  "Lefty Sune1": "L' U' L U' L' U2 L",
  "Lefty Antisune2": "L' U2 L U L' U L",
};
const LONGEST_FIRST = Object.keys(TRIGGERS).sort((a, b) => b.length - a.length);
const NAMES = new RegExp(String.raw`(Fat )?\b(${LONGEST_FIRST.join("|")})\b`, "g");

/** Makes the first and last turns wide. */
function fat(moves: string): string {
  const list = moves.split(" ");
  return list.map((m, i) => (i === 0 || i === list.length - 1 ? m.toLowerCase() : m)).join(" ");
}

function writtenOut(text: string): string {
  // "replace the last R' with r'" is about the whole alg.
  const last = / *\(replace the last (\S+) with (\S+)\)/.exec(text);
  let s = last ? text.replace(last[0], "") : text;
  // "Sexy (first R as r)" is about the trigger before it.
  s = s.replace(NAMES, (_, f: string | undefined, name: string) =>
    f ? `[${fat(TRIGGERS[name])}]` : `[${TRIGGERS[name]}]`,
  );
  s = s.replace(/\[([^\]]*)\] \(first (\S+) as (\S+)\)/g, (_, moves: string, from: string, to: string) => {
    const list = moves.split(" ");
    list[list.indexOf(from)] = to;
    return `[${list.join(" ")}]`;
  });
  s = s.replace(/[[\]]/g, "").replace(/ \+ /g, " ");
  s = s.replace(/\(([^)]*)\)x(\d)/g, (_, moves: string, n: string) => Array(Number(n)).fill(moves).join(" "));
  if (last) {
    const list = s.split(" ");
    list[list.lastIndexOf(last[1])] = last[2];
    s = list.join(" ");
  }
  return cleanAlg(s);
}

/** "R' R'" is "R2". */
function merged(alg: string): string {
  const out: string[] = [];
  const quarters = (m: string) => (m.endsWith("2") ? 2 : m.endsWith("'") ? 3 : 1);
  for (const move of alg.split(" ")) {
    const last = out.at(-1);
    if (last?.[0] !== move[0]) {
      out.push(move);
      continue;
    }
    out.pop();
    const turns = (quarters(last) + quarters(move)) % 4;
    if (turns) out.push(move[0] + ["", "", "2", "'"][turns]);
  }
  return out.join(" ");
}

const SETS = [
  ["OLL", "oll_algs.csv"],
  ["PLL", "pll_algs.csv"],
] as const;

async function main() {
  const seed = JSON.parse(readFileSync("data/seed.json", "utf8")) as SeedCase[];
  const defaults: Defaults = {};
  const failures: string[] = [];
  for (const [set, file] of SETS) {
    const [header, ...lines] = readFileSync(file, "utf8").replace(/^﻿/, "").trim().split(/\r?\n/);
    const columns = splitCsv(header);
    for (const line of lines) {
      const cells = splitCsv(line);
      const cell = (name: string) => cells[columns.indexOf(name)] ?? "";
      if (cell(set) === "KEY") continue;
      const c = seed.find((s) => s.id === `${set}-${cell(set)}`);
      const status = STATUSES.find((s) => s === cell("Status").toLowerCase());
      if (!c || !status) {
        failures.push(`${set} ${cell(set)}: no such case or status`);
        continue;
      }
      const alg = merged(writtenOut(cell("Alg")));
      const full = cell("Notes / full moves");
      if (/^[rlRLUFBDMx'2 ]+$/.test(full) && merged(full) !== alg)
        failures.push(`${c.id}: ${cell("Alg")} is ${alg}, but the full moves say ${full}`);
      const check = await checkSameCase(set, alg, c.jpermAlg);
      if (!check.ok) failures.push(`${c.id}: ${cell("Alg")} = ${alg}  (${check.message})`);
      if (defaults[c.id]) failures.push(`${c.id}: appears twice`);
      // Same moves as JPerm's, only bracketed there: keep JPerm's way of writing it.
      const same = c.jpermAlg.replace(/[()]/g, "") === alg;
      defaults[c.id] = { alg: same ? c.jpermAlg : alg, status };
    }
  }
  const left = seed.filter((c) => !defaults[c.id]).map((c) => c.id);
  console.log(`${Object.keys(defaults).length} defaults, source algs kept for ${left.join(", ") || "none"}`);
  if (failures.length) {
    console.error(`${failures.length} failures:\n  ${failures.join("\n  ")}`);
    process.exit(1);
  }
  const text = JSON.stringify(defaults, null, 2) + "\n";
  if (process.argv.includes("--check")) {
    if (readFileSync("data/defaults.json", "utf8").replace(/\r\n/g, "\n") !== text) {
      console.error("data/defaults.json is out of date, run npm run defaults");
      process.exit(1);
    }
  } else writeFileSync("data/defaults.json", text);
  console.log("defaults are valid");
  process.exit(0); // cubing.js can keep the process alive
}

main();
