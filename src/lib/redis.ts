import { Redis } from "@upstash/redis";

/* Server only. Created lazily so the build needs no secrets. */

const STATE_KEY = "oll-pll-trainer:state";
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
export const readState = async (): Promise<unknown> => redis()!.get(STATE_KEY);
export const writeState = async (state: unknown) => {
  await redis()!.set(STATE_KEY, state);
};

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
