import { PGlite } from "@electric-sql/pglite";
import { createSchema, type Query } from "@/lib/db";

/** An empty Postgres inside the test process. */
export async function testDb(): Promise<Query> {
  const db = new PGlite();
  await createSchema((sql) => db.exec(sql));
  return (text, params) => db.query<Record<string, unknown>>(text, params);
}
