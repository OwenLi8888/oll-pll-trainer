import { NextResponse, type NextRequest } from "next/server";
import { COOKIE, publicRead, validSession } from "@/lib/auth";
import { readState, storageConfigured, writeState } from "@/lib/redis";
import { emptyState, mergeStates, parseState, type AppState } from "@/lib/state";

// Vercel itself refuses bodies over 4.5 MB. This is at least 15,000 solves.
const MAX_BYTES = 4_000_000;

// proxy.ts already gates these; checking again means a proxy mistake cannot expose data.
const signedIn = (req: NextRequest) => validSession(req.cookies.get(COOKIE)?.value);
const reply = (body: object, status = 200) =>
  NextResponse.json(body, { status, headers: { "cache-control": "no-store" } });

async function loadState(): Promise<AppState> {
  const raw = await readState();
  return raw == null ? emptyState() : parseState(raw);
}

export async function GET(req: NextRequest) {
  const canWrite = signedIn(req);
  if (!canWrite && !publicRead()) return reply({ error: "Login required" }, 401);
  if (!storageConfigured()) return reply({ error: "Storage is not configured", canWrite }, 503);
  try {
    return reply({ state: await loadState(), canWrite });
  } catch {
    return reply({ error: "Storage is unavailable", canWrite }, 502);
  }
}

export async function PUT(req: NextRequest) {
  if (!signedIn(req)) return reply({ error: "Login required" }, 401);
  if (!storageConfigured()) return reply({ error: "Storage is not configured" }, 503);
  const text = await req.text();
  if (text.length > MAX_BYTES) return reply({ error: "Too large" }, 413);
  let incoming: AppState;
  try {
    incoming = parseState(JSON.parse(text));
  } catch {
    return reply({ error: "Invalid state" }, 400);
  }
  try {
    const state = mergeStates(await loadState(), incoming);
    await writeState(state);
    return reply({ state });
  } catch {
    return reply({ error: "Storage is unavailable" }, 502);
  }
}
