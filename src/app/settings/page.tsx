"use client";

import Link from "next/link";
import { useState } from "react";
import { parseState } from "@/lib/state";
import { importBackup, logout, useStore } from "@/lib/store";

export default function SettingsPage() {
  const { state, canWrite } = useStore();
  const [message, setMessage] = useState("");

  // A browser download only. Nothing is ever written to the project folder.
  function exportBackup() {
    const url = URL.createObjectURL(
      new Blob([JSON.stringify(state, null, 2)], { type: "application/json" }),
    );
    const a = document.createElement("a");
    a.href = url;
    a.download = `oll-pll-${new Date().toISOString().slice(0, 10)}.backup.json`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  async function restore(input: HTMLInputElement) {
    const file = input.files?.[0];
    if (!file) return;
    try {
      const backup = parseState(JSON.parse(await file.text()));
      const n = Object.keys(backup.cases).length;
      const t = Object.values(backup.solves).filter((s) => !s.deleted).length;
      if (window.confirm(`Replace all your current edits with this backup (${n} edited cases) and add its ${t} times?`)) {
        importBackup(backup);
        setMessage(`Restored ${n} edited cases and ${t} times.`);
      }
    } catch {
      setMessage("That file is not a trainer backup.");
    }
    input.value = "";
  }

  return (
    <main className="mx-auto flex max-w-2xl flex-col gap-4 p-4">
      <h1 className="text-2xl font-semibold">Settings</h1>
      <section className="panel flex flex-col gap-3">
        <h2 className="font-semibold">Backup</h2>
        <p className="text-sm text-muted-foreground">
          A backup holds your statuses, algs, names, notes, times, sessions and trainer settings.
          Importing one adds its times and keeps the ones you have. Keep it out of any public folder.
        </p>
        <div className="flex flex-wrap gap-2">
          <button className="btn" onClick={exportBackup}>
            Export backup
          </button>
          <label className="btn">
            Import backup
            <input
              type="file"
              accept="application/json,.json"
              className="sr-only"
              disabled={!canWrite}
              onChange={(e) => void restore(e.target)}
            />
          </label>
        </div>
        {message && <p role="status">{message}</p>}
      </section>
      <section className="panel flex flex-col items-start gap-3">
        <h2 className="font-semibold">Algs</h2>
        <Link href="/import" className="btn">
          Import algs
        </Link>
      </section>
      <section className="panel flex flex-col items-start gap-3">
        <h2 className="font-semibold">Session</h2>
        <button className="btn" onClick={() => void logout()}>
          Log out on this device
        </button>
      </section>
    </main>
  );
}
