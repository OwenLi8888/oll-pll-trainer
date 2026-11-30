import { NextResponse, type NextRequest } from "next/server";
import { COOKIE, processorToken, publicRead, validSession } from "@/lib/auth";
import { dbConfigured } from "@/lib/db";
import { parseReconstruction, type Reconstruction } from "@/lib/moves";
import {
  deleteReconstruction,
  listReconstructions,
  putReconstruction,
  reconstructionsOf,
} from "@/lib/reconstructionDb";

const MAX_BYTES = 4_000_000;
const MAX_SOLVES = 100;

// proxy.ts already gates these; checking again means a proxy mistake cannot expose data.
const signedIn = (req: NextRequest) => validSession(req.cookies.get(COOKIE)?.value);
const reply = (body: object, status = 200) =>
  NextResponse.json(body, { status, headers: { "cache-control": "no-store" } });
const noStorage = () => reply({ error: "Postgres is not configured" }, 503);
const down = () => reply({ error: "Storage is unavailable" }, 502);

/** Every reconstruction without its moves, or all of one solve with ?solve=. */
export async function GET(req: NextRequest) {
  if (!signedIn(req) && !publicRead()) return reply({ error: "Login required" }, 401);
  if (!dbConfigured()) return noStorage();
  const solve = req.nextUrl.searchParams.get("solve");
  try {
    return reply(
      solve === null
        ? { solves: await listReconstructions() }
        : { reconstructions: await reconstructionsOf(solve) },
    );
  } catch {
    return down();
  }
}

/** Takes `{ solves: [...] }` from the processor or the app. All of them or none. */
export async function POST(req: NextRequest) {
  if (!signedIn(req) && !processorToken(req.headers.get("authorization")))
    return reply({ error: "Login required" }, 401);
  if (!dbConfigured()) return noStorage();
  const text = await req.text();
  if (text.length > MAX_BYTES) return reply({ error: "Too large" }, 413);
  let parsed: Reconstruction[];
  try {
    const { solves } = JSON.parse(text);
    if (!Array.isArray(solves) || solves.length > MAX_SOLVES) throw new Error("Bad solves");
    parsed = solves.map(parseReconstruction);
  } catch (e) {
    const why = e instanceof SyntaxError || e instanceof TypeError ? "Invalid body" : (e as Error).message;
    return reply({ error: why }, 400);
  }
  try {
    const saved = [];
    for (const r of parsed) saved.push(await putReconstruction(r));
    return reply({ saved });
  } catch {
    return down();
  }
}

export async function DELETE(req: NextRequest) {
  if (!signedIn(req)) return reply({ error: "Login required" }, 401);
  if (!dbConfigured()) return noStorage();
  const { searchParams } = req.nextUrl;
  try {
    await deleteReconstruction(searchParams.get("solve") ?? "", searchParams.get("source") ?? "");
    return reply({ ok: true });
  } catch {
    return down();
  }
}
