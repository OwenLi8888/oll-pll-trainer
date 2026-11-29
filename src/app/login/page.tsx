"use client";

import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";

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

  // Layout of shadcn's login-01 block, with a passcode instead of an email and password.
  return (
    <main className="flex min-h-svh w-full items-center justify-center p-6">
      <Card className="w-full max-w-sm">
        <CardHeader>
          <CardTitle>
            <h1>OLL/PLL Trainer</h1>
          </CardTitle>
          <CardDescription>Enter your passcode to open your library.</CardDescription>
        </CardHeader>
        <CardContent>
          <form onSubmit={submit} className="flex flex-col gap-4">
            <label className="flex flex-col gap-2 text-sm font-medium">
              Passcode
              <Input
                type="password"
                autoComplete="current-password"
                autoFocus
                required
                aria-invalid={error ? true : undefined}
                value={passcode}
                onChange={(e) => setPasscode(e.target.value)}
              />
            </label>
            {error && (
              <p role="alert" className="text-sm text-destructive">
                {error}
              </p>
            )}
            <Button type="submit" size="lg" disabled={busy}>
              {busy ? "Checking" : "Log in"}
            </Button>
          </form>
        </CardContent>
      </Card>
    </main>
  );
}
