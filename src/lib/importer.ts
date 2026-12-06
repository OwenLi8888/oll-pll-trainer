import { cleanAlg } from "./cube";
import { isSet, SET_SIZE, SETS, type Case, type CaseSet } from "./types";

export type ImportRow = { set: CaseSet; number: number; alg: string; name?: string };
export type ImportResult = { rows: ImportRow[]; errors: string[] };

/** One CSV line into cells, with "quoted, cells" and "" escapes. */
export function splitCsv(line: string): string[] {
  const cells: string[] = [];
  let cell = "";
  let quoted = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (quoted && ch === '"' && line[i + 1] === '"') {
      cell += '"';
      i++;
    } else if (ch === '"') quoted = !quoted;
    else if (ch === "," && !quoted) {
      cells.push(cell);
      cell = "";
    } else cell += ch;
  }
  cells.push(cell);
  return cells.map((c) => c.trim());
}

type Raw = { set?: unknown; number?: unknown; alg?: unknown; name?: unknown };

/** Reads pasted JSON or CSV (`set,number,alg[,name]`). Bad rows are reported, not dropped silently. */
export function parseImport(text: string): ImportResult {
  const body = text.trim();
  const errors: string[] = [];
  let raws: [string, Raw][] = [];
  if (!body) return { rows: [], errors };

  if (/^[[{]/.test(body)) {
    try {
      const json = JSON.parse(body);
      const list: unknown[] = Array.isArray(json) ? json : [json];
      raws = list.map((r, i) => [`Item ${i + 1}`, (r ?? {}) as Raw]);
    } catch (e) {
      return { rows: [], errors: [`Not valid JSON: ${(e as Error).message}`] };
    }
  } else {
    body.split(/\r?\n/).forEach((line, i) => {
      if (!line.trim() || (i === 0 && /^"?set"?\s*,/i.test(line))) return;
      const [set, number, alg, name] = splitCsv(line);
      raws.push([`Line ${i + 1}`, { set, number, alg, name }]);
    });
  }

  const rows: ImportRow[] = [];
  const seen = new Set<string>();
  for (const [where, r] of raws) {
    const set = String(r.set ?? "").trim().toUpperCase();
    const number = Number(r.number);
    const alg = typeof r.alg === "string" ? cleanAlg(r.alg) : "";
    if (!isSet(set)) errors.push(`${where}: set must be ${SETS.join(", ")}`);
    else if (!Number.isInteger(number) || number < 1 || number > SET_SIZE[set])
      errors.push(`${where}: no such case ${set} ${String(r.number)}`);
    else if (!alg) errors.push(`${where}: alg is missing`);
    else if (alg.length > 500) errors.push(`${where}: alg is too long`);
    else if (seen.has(`${set}-${number}`)) errors.push(`${where}: ${set} ${number} appears twice`);
    else {
      seen.add(`${set}-${number}`);
      const name = typeof r.name === "string" ? r.name.trim().slice(0, 100) : "";
      rows.push({ set, number, alg, ...(name ? { name } : {}) });
    }
  }
  return { rows, errors };
}

export type ImportChange = { target: Case; alg: string; name?: string };

/** Only the rows that would change something. */
export function diffImport(rows: ImportRow[], cases: Case[]): ImportChange[] {
  return rows.flatMap(({ set, number, alg, name }) => {
    const target = cases.find((c) => c.set === set && c.number === number);
    if (!target) return [];
    const algChanges = alg !== (target.myAlg ?? target.defaultAlg);
    const nameChanges = name !== undefined && name !== target.displayName;
    return algChanges || nameChanges ? [{ target, alg, name }] : [];
  });
}
