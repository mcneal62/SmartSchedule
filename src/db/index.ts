import { drizzle, type PostgresJsDatabase } from "drizzle-orm/postgres-js";
import postgres from "postgres";
import * as schema from "./schema";

export type DB = PostgresJsDatabase<typeof schema>;

const globalForDb = globalThis as unknown as { __db?: DB };

/** Lazily creates one shared database client (reused across hot reloads in dev). */
export function getDb(): DB {
  if (!globalForDb.__db) {
    const url = process.env.DATABASE_URL;
    if (!url) throw new Error("DATABASE_URL is not set. Copy .env.example to .env.local.");
    globalForDb.__db = drizzle(postgres(url, { max: 5 }), { schema });
  }
  return globalForDb.__db;
}

export { schema };
