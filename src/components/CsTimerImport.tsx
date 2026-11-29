"use client";

import { useState } from "react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { csTimerChanges, parseCsTimer, type CsMode, type CsSession } from "@/lib/cstimer";
import { MODES } from "@/lib/modes";
import { importSolves, useStore } from "@/lib/store";

const KINDS: CsMode[] = ["333", "cross", "pair"];
// Everything is also kept in this browser, which allows about 5 MB.
const MAX_CHARS = 4_000_000;

/** Reads a csTimer export, shows what is in it, and adds the sessions that are picked. */
export function CsTimerImport() {
  const { state, canWrite } = useStore();
  const [sessions, setSessions] = useState<CsSession[] | null>(null);
  const [kinds, setKinds] = useState<Record<string, CsMode | "skip">>({});
  const [message, setMessage] = useState("");

  async function read(input: HTMLInputElement) {
    const file = input.files?.[0];
    if (!file) return;
    setMessage("");
    try {
      const found = parseCsTimer(await file.text());
      setSessions(found);
      setKinds(Object.fromEntries(found.map((s) => [s.key, "333"])));
    } catch {
      setMessage("That file is not a csTimer export.");
    }
    input.value = "";
  }

  const picked = (sessions ?? []).flatMap((session) => {
    const mode = kinds[session.key];
    return mode && mode !== "skip" ? [{ session, mode }] : [];
  });
  const changes = csTimerChanges(picked, state, new Date(0).toISOString());
  const count = Object.keys(changes.solves).length;
  const size =
    sessions && JSON.stringify(state).length + JSON.stringify(changes.solves).length;
  const tooBig = size !== null && size > MAX_CHARS;

  function add() {
    const made = csTimerChanges(picked, state, new Date().toISOString());
    importSolves(made.sessions, made.solves);
    setMessage(`Added ${count} solves in ${picked.length} sessions.`);
    setSessions(null);
  }

  return (
    <>
      <Button asChild variant="outline">
        <label className="has-focus-visible:ring-3 has-focus-visible:ring-ring/50">
          Import from csTimer
          <input
            type="file"
            accept=".txt,.json,text/plain,application/json"
            className="sr-only"
            disabled={!canWrite}
            onChange={(e) => void read(e.target)}
          />
        </label>
      </Button>
      {message && (
        <p role="status" className="mt-2 text-sm">
          {message}
        </p>
      )}
      <Dialog open={sessions !== null} onOpenChange={(open) => !open && setSessions(null)}>
        <DialogContent className="sm:max-w-2xl">
          <DialogHeader>
            <DialogTitle>Import from csTimer</DialogTitle>
            <DialogDescription>
              Each session is added beside yours. Choose what it holds, or skip it.
            </DialogDescription>
          </DialogHeader>
          <ul className="flex max-h-[50dvh] flex-col gap-2 overflow-y-auto pr-1">
            {sessions?.map((s) => (
              <li key={s.key} className="flex items-center gap-4">
                <span className="min-w-0 grow truncate">{s.name}</span>
                <span className="shrink-0 text-muted-foreground tabular-nums">
                  {`${s.solves.length} solves${s.skipped ? `, ${s.skipped} unreadable` : ""}`}
                </span>
                <select
                  aria-label={`What ${s.name} holds`}
                  className="field w-44 shrink-0"
                  value={kinds[s.key]}
                  onChange={(e) =>
                    setKinds({ ...kinds, [s.key]: e.target.value as CsMode | "skip" })
                  }
                >
                  {KINDS.map((k) => (
                    <option key={k} value={k}>
                      {MODES[k].name}
                    </option>
                  ))}
                  <option value="skip">Skip</option>
                </select>
              </li>
            ))}
          </ul>
          <p className="text-sm text-muted-foreground" data-testid="cs-summary">
            {`${count} new solves${changes.repeated ? `, ${changes.repeated} already here` : ""}`}
          </p>
          {tooBig && (
            <p role="alert" className="text-sm text-destructive">
              That is more than this app can hold. Skip some sessions.
            </p>
          )}
          <DialogFooter>
            <Button variant="outline" onClick={() => setSessions(null)}>
              Cancel
            </Button>
            <Button disabled={count === 0 || tooBig} onClick={add}>
              {`Add ${count} solves`}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
