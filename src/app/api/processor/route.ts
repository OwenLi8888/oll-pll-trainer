import { NextResponse, type NextRequest } from "next/server";
import { COOKIE, processorToken, validSession } from "@/lib/auth";
import { readState, storageConfigured } from "@/lib/redis";
import { activeAlg, buildCases } from "@/lib/state";
import { solveMode } from "@/lib/times";

const reply = (body: object, status = 200) =>
  NextResponse.json(body, { status, headers: { "cache-control": "no-store" } });

/** What the video processor needs for ?session=: its solves in order, and the algs in use. */
export async function GET(req: NextRequest) {
  // Never public, even when the site is.
  const allowed =
    validSession(req.cookies.get(COOKIE)?.value) ||
    processorToken(req.headers.get("authorization"));
  if (!allowed) return reply({ error: "Login required" }, 401);
  if (!storageConfigured()) return reply({ error: "Storage is not configured" }, 503);
  const id = req.nextUrl.searchParams.get("session") ?? "";
  try {
    const state = await readState();
    const recording = Object.hasOwn(state.recordings, id) ? state.recordings[id] : undefined;
    if (!recording || recording.deleted) return reply({ error: "No such session" }, 404);
    const solves = Object.entries(state.solves)
      .filter(([, s]) => s.recordingId === id && !s.deleted && s.startedAt !== undefined)
      .map(([solveId, s]) => ({
        solveId,
        scramble: s.scramble ?? "",
        startedAt: s.startedAt!,
        stoppedAt: s.startedAt! + s.ms,
        mode: solveMode(s),
        penalty: s.penalty ?? null,
      }))
      .sort((a, b) => a.startedAt - b.startedAt);
    const algs = buildCases(state).map((c) => ({ id: c.id, set: c.set, alg: activeAlg(c) }));
    return reply({ session: { id, ...recording }, solves, algs });
  } catch {
    return reply({ error: "Storage is unavailable" }, 502);
  }
}
