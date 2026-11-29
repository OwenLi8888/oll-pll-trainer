import { randomBytes } from "node:crypto";
import { defineConfig } from "@playwright/test";

// A throwaway passcode per run. Workers inherit it through the environment.
process.env.E2E_PASSCODE ??= randomBytes(12).toString("hex");
const storage = (url: string, token: string) => ({ [url]: "http://localhost:3399", [token]: "test" });
const app = (port: number, publicRead: string, env: Record<string, string>) => ({
  command: `npx next start -p ${port}`,
  url: `http://localhost:${port}/login`,
  env: { ...env, APP_PASSCODE: process.env.E2E_PASSCODE!, PUBLIC_READ: publicRead },
});

// Run `npm run build` first.
export default defineConfig({
  testDir: "e2e",
  workers: 1,
  // Shared machines are slower and less even.
  retries: process.env.CI ? 2 : 0,
  webServer: [
    { command: "node e2e/fake-upstash.mjs", url: "http://localhost:3399/health" },
    app(3301, "false", storage("UPSTASH_REDIS_REST_URL", "UPSTASH_REDIS_REST_TOKEN")),
    // The names the Vercel Marketplace uses.
    app(3302, "true", storage("KV_REST_API_URL", "KV_REST_API_TOKEN")),
  ],
});
