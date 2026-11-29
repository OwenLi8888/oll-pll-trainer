"use client";

import { addSession, deleteSession, renameSession, useStore } from "@/lib/store";
import { Button } from "@/components/ui/button";
import { DEFAULT_SESSION } from "@/lib/times";

/** Chooses a session, and makes, renames or deletes one. `allowAll` adds "All sessions". */
export function SessionPicker({
  value,
  onChange,
  allowAll = false,
}: {
  value: string;
  onChange: (id: string) => void;
  allowAll?: boolean;
}) {
  const { sessions, solves, canWrite } = useStore();
  const session = sessions.find((s) => s.id === value);

  function create() {
    const name = window.prompt("Name for the new session", `Session ${sessions.length + 1}`)?.trim();
    if (name) onChange(addSession(name.slice(0, 60)));
  }
  function rename() {
    if (!session) return;
    const name = window.prompt("New name", session.name)?.trim();
    if (name) renameSession(session.id, name.slice(0, 60));
  }
  function remove() {
    if (!session) return;
    const ids = solves.filter((s) => s.sessionId === session.id).map((s) => s.id);
    const verb = session.id === DEFAULT_SESSION ? "Empty" : "Delete";
    if (!window.confirm(`${verb} "${session.name}" and its ${ids.length} times?`)) return;
    deleteSession(session.id, ids);
    onChange(allowAll ? "all" : DEFAULT_SESSION);
  }

  return (
    <div className="flex flex-wrap items-center gap-2">
      <select
        aria-label="Session"
        className="field w-auto min-w-40"
        value={value}
        onChange={(e) => onChange(e.target.value)}
      >
        {allowAll && <option value="all">All sessions</option>}
        {sessions.map((s) => (
          <option key={s.id} value={s.id}>
            {s.name}
          </option>
        ))}
      </select>
      {canWrite && (
        <>
          <Button variant="outline" onClick={create}>
            New session
          </Button>
          <Button variant="outline" onClick={rename} disabled={!session}>
            Rename
          </Button>
          <Button variant="outline" onClick={remove} disabled={!session}>
            {value === DEFAULT_SESSION ? "Empty" : "Delete session"}
          </Button>
        </>
      )}
    </div>
  );
}
