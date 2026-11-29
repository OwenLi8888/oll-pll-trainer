"use client";

import { useState } from "react";
import { checkSameCase } from "@/lib/cube";
import { diffImport, parseImport, type ImportChange } from "@/lib/importer";
import { activeAlg, saveAlg } from "@/lib/state";
import { applyEdits, useStore } from "@/lib/store";

type Preview = { changes: (ImportChange & { warning: string })[]; errors: string[]; total: number };

export default function ImportPage() {
  const { cases, canWrite } = useStore();
  const [text, setText] = useState("");
  const [preview, setPreview] = useState<Preview | null>(null);
  const [done, setDone] = useState("");

  async function makePreview() {
    const { rows, errors } = parseImport(text);
    const changes = await Promise.all(
      diffImport(rows, cases).map(async (ch) => {
        const check = await checkSameCase(ch.target.set, ch.alg, ch.target.jpermAlg);
        return { ...ch, warning: check.ok ? "" : check.message };
      }),
    );
    setDone("");
    setPreview({ changes, errors, total: rows.length });
  }
  function apply() {
    if (!preview) return;
    applyEdits(
      Object.fromEntries(
        preview.changes.map(({ target, alg, name }) => [
          target.id,
          {
            ...(alg !== activeAlg(target) ? saveAlg(target, alg) : {}),
            ...(name !== undefined ? { displayName: name } : {}),
          },
        ]),
      ),
    );
    setDone(`Applied ${preview.changes.length} changes.`);
    setPreview(null);
    setText("");
  }

  return (
    <main className="mx-auto flex max-w-4xl flex-col gap-4 p-4">
      <h1 className="text-2xl font-semibold">Import algs</h1>
      <p className="text-sm text-muted">
        Paste CSV lines as set,number,alg,name (name is optional), or a JSON list of objects with
        the same fields.
      </p>
      <textarea
        aria-label="Algs to import"
        className="field font-mono text-sm"
        rows={8}
        spellCheck={false}
        value={text}
        placeholder={"PLL,13,R U R' U' R' F R2 U' R' U' R U R' F',T perm"}
        onChange={(e) => {
          setText(e.target.value);
          setPreview(null);
        }}
      />
      <div>
        <button className="btn btn-primary" disabled={!text.trim() || !canWrite} onClick={() => void makePreview()}>
          Preview changes
        </button>
      </div>
      {done && <p role="status">{done}</p>}
      {preview && (
        <section className="panel flex flex-col gap-3" data-testid="preview">
          <p>{`${preview.total} rows read, ${preview.changes.length} would change, ${preview.errors.length} skipped.`}</p>
          {preview.errors.map((e) => (
            <p key={e} className="text-sm text-red-600 dark:text-red-400">
              {e}
            </p>
          ))}
          <ul className="flex flex-col gap-3">
            {preview.changes.map(({ target, alg, name, warning }) => (
              <li key={target.id} className="border-t border-line pt-3 text-sm">
                <p className="font-semibold">
                  {target.id}
                  {name !== undefined && name !== target.displayName &&
                    `: rename "${target.displayName}" to "${name}"`}
                </p>
                {alg !== activeAlg(target) && (
                  <>
                    <p className="alg text-red-700 dark:text-red-400">{`- ${activeAlg(target)}`}</p>
                    <p className="alg text-green-700 dark:text-green-400">{`+ ${alg}`}</p>
                  </>
                )}
                {warning && (
                  <p className="text-amber-700 dark:text-amber-400">{`Warning: ${warning}`}</p>
                )}
              </li>
            ))}
          </ul>
          {preview.changes.length > 0 && (
            <div>
              <button className="btn btn-primary" onClick={apply}>
                {`Apply ${preview.changes.length} changes`}
              </button>
            </div>
          )}
        </section>
      )}
    </main>
  );
}
