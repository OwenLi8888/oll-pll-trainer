// An in-memory Postgres, for tests only.
import { createServer } from "node:http";
import { PGlite } from "@electric-sql/pglite";
import { PGLiteSocketServer } from "@electric-sql/pglite-socket";

const db = await PGlite.create();
await new PGLiteSocketServer({ db, port: 3398, host: "127.0.0.1", maxConnections: 20 }).start();

createServer(async (req, res) => {
  try {
    // The app makes the tables once per start, so they are emptied and not dropped.
    if (req.url === "/reset") {
      const { rows } = await db.query("SELECT tablename FROM pg_tables WHERE schemaname = 'public'");
      for (const { tablename } of rows) await db.exec(`TRUNCATE ${tablename}`);
    }
    res.end("{}");
  } catch (e) {
    res.statusCode = 500;
    res.end(String(e));
  }
}).listen(3397);
