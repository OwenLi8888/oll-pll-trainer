import { Redis } from "@upstash/redis";
import { fromFields, inChunks, toFields } from "./fields";
import { changesSince, parseState, type AppState } from "./state";

/* Server only. Created lazily so the build needs no secrets. */

// One hash field per case, session, solve and so on, so a save touches only what changed.
const DATA_KEY = "oll-pll-trainer:data";
// Everything as one document, from before. Read once to fill the hash and then left as it was.
const OLD_KEY = "oll-pll-trainer:state";
const MOVED = "moved";
const CHUNK = 500;
let client: Redis | null = null;

function redis(): Redis | null {
  const env = process.env;
  // The Vercel Marketplace integration uses the KV_ names. Never mix the two pairs.
  const [url, token] = env.UPSTASH_REDIS_REST_URL
    ? [env.UPSTASH_REDIS_REST_URL, env.UPSTASH_REDIS_REST_TOKEN]
    : [env.KV_REST_API_URL, env.KV_REST_API_TOKEN];
  if (!url || !token) return null;
  return (client ??= new Redis({ url, token }));
}

export const storageConfigured = () => redis() !== null;

/** Writes what is newer than the stored version, and returns what is stored newer than it. */
async function writeFields(incoming: AppState): Promise<AppState> {
  const db = redis()!;
  const names = Object.keys(toFields(incoming));
  const found: Record<string, unknown> = {};
  for (const some of inChunks(names, CHUNK))
    Object.assign(found, await db.hmget<Record<string, unknown>>(DATA_KEY, ...some));
  const stored = parseState(fromFields(found));
  for (const some of inChunks(Object.entries(toFields(changesSince(incoming, stored))), CHUNK))
    await db.hset(DATA_KEY, Object.fromEntries(some));
  return changesSince(stored, incoming);
}

let moved = false;
async function moveOldData() {
  if (moved) return;
  const db = redis()!;
  if ((await db.hget(DATA_KEY, MOVED)) === null) {
    const old = await db.get(OLD_KEY);
    // Newest wins here too, so two servers doing this at once cannot undo a save.
    if (old !== null) await writeFields(parseState(old));
    await db.hset(DATA_KEY, { [MOVED]: new Date().toISOString() });
  }
  moved = true;
}

export async function readState(): Promise<AppState> {
  await moveOldData();
  return parseState(fromFields((await redis()!.hgetall(DATA_KEY)) ?? {}));
}
export async function writeNewest(incoming: AppState): Promise<AppState> {
  await moveOldData();
  return writeFields(incoming);
}

const MAX_ATTEMPTS = 5;
const WINDOW_SECONDS = 15 * 60;
const memory = new Map<string, { count: number; resetAt: number }>();

/**
 * Counts a login attempt before the passcode is checked, so parallel guesses
 * cannot slip past the limit. Returns false once an IP is over the limit.
 * Falls back to per-instance memory when Redis is missing or down.
 */
export async function allowLoginAttempt(ip: string): Promise<boolean> {
  const db = redis();
  if (db) {
    try {
      const key = `oll-pll-trainer:login:${ip}`;
      const [count] = await db
        .multi()
        .incr(key)
        .expire(key, WINDOW_SECONDS, "NX")
        .exec<[number, number]>();
      return count <= MAX_ATTEMPTS;
    } catch {
      // fall through to memory
    }
  }
  const now = Date.now();
  const entry = memory.get(ip);
  const live = entry && entry.resetAt > now ? entry : { count: 0, resetAt: now + WINDOW_SECONDS * 1000 };
  live.count++;
  memory.set(ip, live);
  return live.count <= MAX_ATTEMPTS;
}

export async function clearLoginAttempts(ip: string) {
  memory.delete(ip);
  try {
    await redis()?.del(`oll-pll-trainer:login:${ip}`);
  } catch {
    // the counter expires by itself
  }
}
