"use client";

import { useState } from "react";

/** Only same-site paths, so a crafted link cannot bounce you elsewhere after login. */
function nextPath(): string {
  const next = new URLSearchParams(window.location.search).get("next") ?? "";
  const url = new URL(next || "/algs", window.location.origin);
  return url.origin === window.location.origin ? url.pathname : "/algs";
}

export default function LoginPage() {
  const [passcode, setPasscode] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError("");
    try {
      const res = await fetch("/api/login", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ passcode }),
      });
      if (res.ok) {
        // Full load, so nothing cached while signed out is reused.
        window.location.replace(nextPath());
        return;
      }
      setError((await res.json()).error ?? "Login failed.");
    } catch {
      setError("Could not reach the server.");
    }
    setBusy(false);
  }

  return (
    <main className="mx-auto flex min-h-dvh max-w-sm flex-col justify-center gap-4 p-6">
      <h1 className="text-2xl font-semibold">OLL/PLL Trainer</h1>
      <form onSubmit={submit} className="flex flex-col gap-3">
        <label className="flex flex-col gap-1 text-sm">
          Passcode
          <input
            type="password"
            autoComplete="current-password"
            autoFocus
            required
            value={passcode}
            onChange={(e) => setPasscode(e.target.value)}
            className="field text-base"
          />
        </label>
        <button className="btn btn-primary" disabled={busy}>
          {busy ? "Checking" : "Log in"}
        </button>
        {error && (
          <p role="alert" className="text-sm text-red-600 dark:text-red-400">
            {error}
          </p>
        )}
      </form>
    </main>
  );
}
