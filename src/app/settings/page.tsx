"use client";

import Link from "next/link";
import { useTheme } from "next-themes";
import { useState, useSyncExternalStore } from "react";
import { CsTimerImport } from "@/components/CsTimerImport";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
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
    <main className="mx-auto flex max-w-2xl flex-col gap-6 px-6 pt-6 pb-16">
      <h1 className="text-2xl font-semibold">Settings</h1>
      <Card>
        <CardHeader>
          <CardTitle>Theme</CardTitle>
          <CardDescription>System follows your computer. Kept in this browser.</CardDescription>
        </CardHeader>
        <CardContent>
          <ThemePicker />
        </CardContent>
      </Card>
      <Card>
        <CardHeader>
          <CardTitle>Backup</CardTitle>
          <CardDescription>
            A backup holds your statuses, algs, names, notes, times, sessions and trainer settings.
            Importing one adds its times and keeps the ones you have. Keep it out of any public
            folder.
          </CardDescription>
        </CardHeader>
        <CardContent className="flex flex-wrap items-center gap-2">
          <Button variant="outline" onClick={exportBackup}>
            Export backup
          </Button>
          <Button asChild variant="outline">
            <label className="has-focus-visible:ring-3 has-focus-visible:ring-ring/50">
              Import backup
              <input
                type="file"
                accept="application/json,.json"
                className="sr-only"
                disabled={!canWrite}
                onChange={(e) => void restore(e.target)}
              />
            </label>
          </Button>
          {message && (
            <p role="status" className="w-full text-sm">
              {message}
            </p>
          )}
        </CardContent>
      </Card>
      <Card>
        <CardHeader>
          <CardTitle>Times from csTimer</CardTitle>
          <CardDescription>
            In csTimer choose Export, then Export to file, and pick that file here. Importing it
            again later adds only the new solves.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <CsTimerImport />
        </CardContent>
      </Card>
      <Card>
        <CardHeader>
          <CardTitle>Second alg set</CardTitle>
          <CardDescription>Paste a list of algs and preview it before anything changes.</CardDescription>
        </CardHeader>
        <CardContent>
          <Button asChild variant="outline">
            <Link href="/import">Import algs</Link>
          </Button>
        </CardContent>
      </Card>
      <Card>
        <CardHeader>
          <CardTitle>Session</CardTitle>
        </CardHeader>
        <CardContent>
          <Button variant="outline" onClick={() => void logout()}>
            Log out on this device
          </Button>
        </CardContent>
      </Card>
    </main>
  );
}

const never = () => () => {};

function ThemePicker() {
  const { theme, setTheme } = useTheme();
  // The saved theme is only known in the browser.
  const mounted = useSyncExternalStore(never, () => true, () => false);
  return (
    <ToggleGroup
      type="single"
      variant="outline"
      spacing={0}
      aria-label="Theme"
      value={mounted ? theme : ""}
      onValueChange={(v) => v && setTheme(v)}
    >
      {["system", "light", "dark"].map((t) => (
        <ToggleGroupItem key={t} value={t} className="px-4! capitalize">
          {t}
        </ToggleGroupItem>
      ))}
    </ToggleGroup>
  );
}
