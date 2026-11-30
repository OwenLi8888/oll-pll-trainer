import { beforeEach, describe, expect, it } from "vitest";
import { checkPasscode, createSession, decideAccess, processorToken, publicRead, SESSION_SECONDS, validSession } from "@/lib/auth";
import { allowLoginAttempt, clearLoginAttempts } from "@/lib/redis";

beforeEach(() => {
  process.env.APP_PASSCODE = "pw";
  delete process.env.PUBLIC_READ;
});

describe("session", () => {
  it("accepts its own cookie and rejects tampering, expiry and passcode changes", () => {
    const s = createSession();
    expect(validSession(s)).toBe(true);
    expect(validSession(s.replace(/^\d/, "9"))).toBe(false);
    expect(validSession(`${s}x`)).toBe(false);
    expect(validSession(`${s}.x`)).toBe(false);
    for (const bad of [undefined, "", ".", "1.", "abc"]) expect(validSession(bad)).toBe(false);
    expect(validSession(s, Date.now() + SESSION_SECONDS * 1000 + 1000)).toBe(false);
    process.env.APP_PASSCODE = "other";
    expect(validSession(s)).toBe(false);
  });
  it("fails closed without a passcode", () => {
    const s = createSession();
    process.env.APP_PASSCODE = "";
    expect(checkPasscode("")).toBe(false);
    expect(validSession(s)).toBe(false);
    expect(validSession(createSession())).toBe(false);
  });
  it("checks the passcode", () => {
    expect(checkPasscode("pw")).toBe(true);
    for (const bad of ["p", "pw ", "", null, 1, ["pw"]]) expect(checkPasscode(bad)).toBe(false);
  });
});

describe("access", () => {
  it("is private unless PUBLIC_READ is exactly true", () => {
    for (const v of ["", "false", "1", "TRUE"]) {
      process.env.PUBLIC_READ = v;
      expect(publicRead()).toBe(false);
    }
  });
  it("private: only login is open", () => {
    for (const p of ["/", "/algs", "/algs/PLL-T", "/train", "/settings", "/login/x", "/loginx"])
      expect(decideAccess(p, "GET", false, false)).toBe("login");
    expect(decideAccess("/api/state", "GET", false, false)).toBe("unauthorized");
    expect(decideAccess("/api/state", "PUT", false, false)).toBe("unauthorized");
    expect(decideAccess("/login", "GET", false, false)).toBe("allow");
  });
  it("public: reads are open, writes and owner pages are not", () => {
    for (const p of ["/algs", "/train", "/api/state"]) expect(decideAccess(p, "GET", false, true)).toBe("allow");
    for (const m of ["PUT", "POST", "DELETE"]) expect(decideAccess("/api/state", m, false, true)).toBe("unauthorized");
    expect(decideAccess("/settings", "GET", false, true)).toBe("login");
    expect(decideAccess("/import", "GET", false, true)).toBe("login");
  });
  it("signed in: everything is open", () => {
    expect(decideAccess("/api/state", "PUT", true, false)).toBe("allow");
  });
});

describe("processor token", () => {
  const token = "t".repeat(32);
  it("needs a long token and the whole of it", () => {
    process.env.PROCESSOR_TOKEN = token;
    expect(processorToken(`Bearer ${token}`)).toBe(true);
    for (const bad of [null, "", token, "Bearer ", `Bearer ${token}x`, `bearer ${token}`])
      expect(processorToken(bad)).toBe(false);
    for (const weak of ["", "short"]) {
      process.env.PROCESSOR_TOKEN = weak;
      expect(processorToken(`Bearer ${weak}`)).toBe(false);
    }
    delete process.env.PROCESSOR_TOKEN;
    expect(processorToken("Bearer ")).toBe(false);
  });
  it("opens only reading a session and sending results", () => {
    const may = (path: string, method: string) => decideAccess(path, method, false, false, true) === "allow";
    expect(may("/api/processor", "GET")).toBe(true);
    expect(may("/api/solves", "POST")).toBe(true);
    for (const [path, method] of [
      ["/api/processor", "POST"], ["/api/solves", "GET"], ["/api/solves", "DELETE"],
      ["/api/state", "GET"], ["/api/state", "PUT"], ["/algs", "GET"], ["/settings", "GET"],
    ])
      expect(may(path, method), `${method} ${path}`).toBe(false);
  });
  it("is not public even when the site is", () => {
    expect(decideAccess("/api/processor", "GET", false, true)).toBe("unauthorized");
    expect(decideAccess("/record", "GET", false, true)).toBe("login");
    expect(decideAccess("/api/solves", "GET", false, true)).toBe("allow");
    expect(decideAccess("/api/solves", "POST", false, true)).toBe("unauthorized");
  });
});

describe("rate limit (memory fallback)", () => {
  it("blocks the sixth attempt per IP and resets on success", async () => {
    for (let i = 0; i < 5; i++) expect(await allowLoginAttempt("a")).toBe(true);
    expect(await allowLoginAttempt("a")).toBe(false);
    expect(await allowLoginAttempt("b")).toBe(true);
    await clearLoginAttempts("a");
    expect(await allowLoginAttempt("a")).toBe(true);
  });
});
