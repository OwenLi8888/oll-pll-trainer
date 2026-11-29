import { NextResponse, type NextRequest } from "next/server";
import { COOKIE, publicRead, validSession } from "@/lib/auth";
import { readState, storageConfigured, writeNewest } from "@/lib/redis";
import { parseState, type AppState } from "@/lib/state";

// Vercel itself refuses bodies over 4.5 MB. Clients send changes in far smaller pieces.
const MAX_BYTES = 4_000_000;

// proxy.ts already gates these; checking again means a proxy mistake cannot expose data.
const signedIn = (req: NextRequest) => validSession(req.cookies.get(COOKIE)?.value);
const reply = (body: object, status = 200) =>
  NextResponse.json(body, { status, headers: { "cache-control": "no-store" } });

export async function GET(req: NextRequest) {
  const canWrite = signedIn(req);
  if (!canWrite && !publicRead()) return reply({ error: "Login required" }, 401);
  if (!storageConfigured()) return reply({ error: "Storage is not configured", canWrite }, 503);
  try {
    return reply({ state: await readState(), canWrite });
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
  let changesOnly: boolean;
  try {
    const body = JSON.parse(text);
    changesOnly = body?.changesOnly === true;
    incoming = parseState(body);
  } catch {
    return reply({ error: "Invalid state" }, 400);
  }
  try {
    const newer = await writeNewest(incoming);
    // Tabs opened before changes were sent by themselves expect everything back.
    return reply(changesOnly ? { newer } : { state: await readState() });
  } catch {
    return reply({ error: "Storage is unavailable" }, 502);
  }
}
