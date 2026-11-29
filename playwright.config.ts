import { randomBytes } from "node:crypto";
import { defineConfig } from "@playwright/test";

// A throwaway passcode per run. Workers inherit it through the environment.
process.env.E2E_PASSCODE ??= randomBytes(12).toString("hex");
const env = {
  UPSTASH_REDIS_REST_URL: "http://localhost:3399",
  UPSTASH_REDIS_REST_TOKEN: "test",
  APP_PASSCODE: process.env.E2E_PASSCODE,
};
const app = (port: number, publicRead: string) => ({
  command: `npx next start -p ${port}`,
  url: `http://localhost:${port}/login`,
  env: { ...env, PUBLIC_READ: publicRead },
});

// Run `npm run build` first.
export default defineConfig({
  testDir: "e2e",
  workers: 1,
  webServer: [
    { command: "node e2e/fake-upstash.mjs", url: "http://localhost:3399/health" },
    app(3301, "false"),
    app(3302, "true"),
  ],
});
