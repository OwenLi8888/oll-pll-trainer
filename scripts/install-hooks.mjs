// Points git at .githooks. Does nothing outside a git checkout (for example on Vercel).
import { spawnSync } from "node:child_process";
import { existsSync } from "node:fs";

if (existsSync(".git")) spawnSync("git", ["config", "core.hooksPath", ".githooks"]);
