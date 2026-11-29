import { NextResponse, type NextRequest } from "next/server";
import { COOKIE, checkPasscode, createSession, passcodeConfigured, sessionCookie } from "@/lib/auth";
import { allowLoginAttempt, clearLoginAttempts } from "@/lib/redis";

// Vercel sets both headers itself, so a client cannot spoof them there.
const clientIp = (req: NextRequest) =>
  req.headers.get("x-real-ip") ?? req.headers.get("x-forwarded-for")?.split(",")[0].trim() ?? "unknown";

export async function POST(req: NextRequest) {
  if (!passcodeConfigured())
    return NextResponse.json({ error: "APP_PASSCODE is not set on the server." }, { status: 503 });
  const ip = clientIp(req);
  if (!(await allowLoginAttempt(ip)))
    return NextResponse.json(
      { error: "Too many attempts. Try again in 15 minutes." },
      { status: 429 },
    );
  const body = await req.json().catch(() => null);
  if (!checkPasscode(body?.passcode))
    return NextResponse.json({ error: "Wrong passcode." }, { status: 401 });
  await clearLoginAttempts(ip);
  const res = NextResponse.json({ ok: true });
  res.cookies.set(COOKIE, createSession(), sessionCookie);
  return res;
}
