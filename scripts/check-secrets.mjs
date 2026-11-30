// Blocks secrets from being committed.
//   node scripts/check-secrets.mjs            staged changes (pre-commit hook)
//   node scripts/check-secrets.mjs --tree     every tracked or untracked, non-ignored file
//   node scripts/check-secrets.mjs --history  every patch on every ref
// Also runs gitleaks when it is on PATH. Matched values are never printed.
import { execFileSync, spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";

const mode = process.argv[2] ?? "--staged";
const git = (...args) =>
  execFileSync("git", args, { encoding: "utf8", maxBuffer: 512 * 1024 * 1024 });

const RULES = [
  ["assigned env secret", /\b(?:UPSTASH_[A-Z_]+|KV_[A-Z_]+|REDIS_URL|APP_PASSCODE|PROCESSOR_TOKEN|DATABASE_URL[A-Z_]*|POSTGRES_[A-Z_]+)\b["']?[ \t]*[=:][ \t]*["']?(?!process\.env\.|(?:http|postgres):\/\/localhost)[A-Za-z0-9+/_.:-]{6,}/],
  ["Upstash hostname", /[a-z0-9-]+\.upstash\.io/i],
  ["redis URL with password", /rediss?:\/\/[^\s:@/]*:[^\s@/]+@/],
  ["Neon hostname", /[a-z0-9-]+\.neon\.tech/i],
  ["Postgres URL with password", /postgres(?:ql)?:\/\/[^\s:@/]+:[^\s@/]+@/],
  ["GitHub token", /\b(?:gh[pousr]_[A-Za-z0-9]{30,}|github_pat_[A-Za-z0-9_]{30,})/],
  ["AWS key", /\bAKIA[0-9A-Z]{16}\b/],
  ["API key", /\bsk-[A-Za-z0-9_-]{24,}/],
  ["private key", /-----BEGIN [A-Z ]*PRIVATE KEY-----/],
];
const forbidden = (path) => {
  const name = path.split("/").pop() ?? "";
  return (
    (/^\.env(\..*)?$/.test(name) && name !== ".env.example") ||
    name.endsWith(".backup.json") ||
    /\.(mp4|mov|m4v|avi|mkv|webm|onnx|pt|pth)$/i.test(name) ||
    /(^|\/)(backups|\.vercel|processor\/data)\//.test(path)
  );
};

const problems = [];
function scan(label, text) {
  text.split("\n").forEach((line, i) => {
    for (const [rule, re] of RULES)
      if (re.test(line)) problems.push(`${label}:${i + 1}  ${rule}`);
  });
}
function checkPath(path, where = "") {
  if (forbidden(path)) problems.push(`${path}  forbidden file${where}`);
}

if (mode === "--history") {
  let where = "";
  let n = 0;
  for (const line of git("log", "--all", "-p", "--format=commit %h").split("\n")) {
    const c = /^commit ([0-9a-f]+)$/.exec(line);
    const f = /^\+\+\+ b\/(.+)$/.exec(line);
    if (c) where = c[1];
    else if (f) {
      where = `${where.split(" ")[0]} ${f[1]}`;
      checkPath(f[1], ` in ${where.split(" ")[0]}`);
      n++;
    } else if (/^[+-]/.test(line))
      for (const [rule, re] of RULES) if (re.test(line)) problems.push(`${where}  ${rule}`);
  }
  console.log(`scanned ${n} file changes in history`);
} else {
  const staged = mode !== "--tree";
  const files = (
    staged
      ? git("diff", "--cached", "--name-only", "--diff-filter=ACMR", "-z")
      : git("ls-files", "-co", "--exclude-standard", "-z")
  )
    .split("\0")
    .filter(Boolean);
  for (const f of files) {
    checkPath(f);
    let text;
    try {
      text = staged ? git("show", `:${f}`) : readFileSync(f, "utf8");
    } catch {
      continue; // deleted from the working tree
    }
    if (!text.includes("\0")) scan(f, text);
  }
  console.log(`scanned ${files.length} files`);
}

const gitleaksArgs = { "--staged": ["git", "--staged"], "--tree": ["dir"], "--history": ["git"] }[mode];
const leaks = spawnSync("gitleaks", [...gitleaksArgs, "--no-banner", "--redact", "."], { encoding: "utf8" });
if (leaks.error) console.log("gitleaks not installed, used built-in rules only");
else if (leaks.status !== 0) problems.push(`gitleaks: ${leaks.stdout}${leaks.stderr}`);

if (problems.length) {
  console.error(`\nBLOCKED: possible secrets or private files\n  ${problems.join("\n  ")}`);
  process.exit(1);
}
console.log("no secrets found");
