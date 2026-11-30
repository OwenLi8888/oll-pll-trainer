import { createHash, createHmac, timingSafeEqual } from "node:crypto";

/* Server only. Used by proxy.ts and the API routes. */

const DAY = 24 * 60 * 60;
export const SESSION_SECONDS = 30 * DAY;
// The __Host- prefix makes browsers insist on Secure, no Domain and Path=/.
export const COOKIE = process.env.NODE_ENV === "production" ? "__Host-session" : "session";

export const sessionCookie = {
  httpOnly: true,
  secure: process.env.NODE_ENV === "production",
  sameSite: "lax",
  path: "/",
  maxAge: SESSION_SECONDS,
} as const;

export const passcodeConfigured = () => Boolean(process.env.APP_PASSCODE);
/** Anything except exactly "true" keeps the site private. */
export const publicRead = () => process.env.PUBLIC_READ === "true";

const digest = (s: string) => createHash("sha256").update(s).digest();
const sameText = (a: string, b: string) => timingSafeEqual(digest(a), digest(b));

export function checkPasscode(input: unknown): boolean {
  const expected = process.env.APP_PASSCODE;
  return Boolean(expected) && typeof input === "string" && sameText(input, expected!);
}

// Keyed by the passcode, so changing it signs every device out.
const sign = (payload: string) =>
  createHmac("sha256", `session:${process.env.APP_PASSCODE}`).update(payload).digest("base64url");

export function createSession(nowMs = Date.now()): string {
  const expires = String(Math.floor(nowMs / 1000) + SESSION_SECONDS);
  return `${expires}.${sign(expires)}`;
}

export function validSession(value: string | undefined, nowMs = Date.now()): boolean {
  if (!passcodeConfigured() || !value) return false;
  const [expires, signature, ...rest] = value.split(".");
  if (!/^\d+$/.test(expires) || !signature || rest.length) return false;
  return sameText(signature, sign(expires)) && Number(expires) * 1000 > nowMs;
}

const MIN_TOKEN = 32;
/** Checks an Authorization header against PROCESSOR_TOKEN. A short token counts as none. */
export function processorToken(header: string | null): boolean {
  const expected = process.env.PROCESSOR_TOKEN ?? "";
  return expected.length >= MIN_TOKEN && header !== null && sameText(header, `Bearer ${expected}`);
}
/** All the processor may do: read a session and send results. */
const processorMay = (path: string, method: string) =>
  (path === "/api/processor" && method === "GET") || (path === "/api/solves" && method === "POST");

export type Access = "allow" | "login" | "unauthorized";

/** One access rule for pages and API routes alike. */
export function decideAccess(
  path: string,
  method: string,
  signedIn: boolean,
  isPublic: boolean,
  isProcessor = false,
): Access {
  if (signedIn) return "allow";
  if (isProcessor && processorMay(path, method)) return "allow";
  if (["/login", "/api/login", "/api/logout", "/robots.txt"].includes(path)) return "allow";
  const isApi = path === "/api" || path.startsWith("/api/");
  const reading = method === "GET" || method === "HEAD";
  const ownerOnly = /^\/(settings|import|record|api\/processor)(\/|$)/.test(path);
  if (isPublic && reading && !ownerOnly) return "allow";
  return isApi || !reading ? "unauthorized" : "login";
}
