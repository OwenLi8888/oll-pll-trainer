import { NextResponse } from "next/server";
import { COOKIE, sessionCookie } from "@/lib/auth";

export async function POST() {
  const res = NextResponse.json({ ok: true });
  res.cookies.set(COOKIE, "", { ...sessionCookie, maxAge: 0 });
  return res;
}
