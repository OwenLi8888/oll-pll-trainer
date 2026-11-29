// Minimal in-memory stand-in for the Upstash REST API, for tests only.
import { createServer } from "node:http";

const db = new Map();

function run([cmd, key, ...args]) {
  switch (String(cmd).toLowerCase()) {
    case "get":
      return db.get(key) ?? null;
    case "set":
      db.set(key, String(args[0]));
      return "OK";
    case "del":
      return db.delete(key) ? 1 : 0;
    case "incr": {
      const n = Number(db.get(key) ?? 0) + 1;
      db.set(key, String(n));
      return n;
    }
    case "expire":
      return 1;
    default:
      throw new Error(`unsupported ${cmd}`);
  }
}

createServer((req, res) => {
  let body = "";
  req.on("data", (d) => (body += d));
  req.on("end", () => {
    res.setHeader("content-type", "application/json");
    if (req.url === "/health") return res.end("{}");
    if (req.url === "/reset") {
      db.clear();
      return res.end("{}");
    }
    if (req.headers.authorization !== "Bearer test") {
      res.statusCode = 401;
      return res.end('{"error":"auth"}');
    }
    const cmd = JSON.parse(body);
    const wantsB64 = req.headers["upstash-encoding"] === "base64";
    const b64 = (v) => (wantsB64 && typeof v === "string" ? Buffer.from(v).toString("base64") : v);
    const out = Array.isArray(cmd[0])
      ? cmd.map((c) => ({ result: b64(run(c)) }))
      : { result: b64(run(cmd)) };
    res.end(JSON.stringify(out));
  });
}).listen(3399);
