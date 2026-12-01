import { NextResponse, type NextRequest } from "next/server";
import { COOKIE, decideAccess, processorToken, publicRead, validSession } from "@/lib/auth";

// Next.js 16 calls middleware "proxy". This runs before every page and API route.
export function proxy(request: NextRequest) {
  const { pathname } = request.nextUrl;
  const signedIn = validSession(request.cookies.get(COOKIE)?.value);
  const isProcessor = processorToken(request.headers.get("authorization"));
  switch (decideAccess(pathname, request.method, signedIn, publicRead(), isProcessor)) {
    case "allow":
      return NextResponse.next();
    case "unauthorized":
      return NextResponse.json({ error: "Login required" }, { status: 401 });
    case "login": {
      const url = new URL("/login", request.url);
      if (pathname !== "/") url.searchParams.set("next", pathname);
      return NextResponse.redirect(url);
    }
  }
}

export const config = {
  // Build assets are the only thing left open; they hold code, JPerm data and defaults, never user data.
  matcher: ["/((?!_next/static/|_next/image).*)"],
};
