import "server-only";
import { sql } from "drizzle-orm";
import { drizzle, type PostgresJsDatabase } from "drizzle-orm/postgres-js";
import postgres, { type Sql } from "postgres";
import { getEnv } from "@/env";
import * as schema from "./schema";

type AppDatabase = PostgresJsDatabase<typeof schema>;

declare global {
  var __blogexpoSqlClient: Sql | undefined;
  var __blogexpoDb: AppDatabase | undefined;
}

export function getDb(): AppDatabase {
  if (!globalThis.__blogexpoDb) {
    const { DATABASE_URL } = getEnv();
    const usesTransactionPooler =
      DATABASE_URL.includes(":6543") ||
      DATABASE_URL.includes("pooler.supabase.com");
    const client = postgres(DATABASE_URL, {
      max: 5,
      prepare: !usesTransactionPooler,
      connect_timeout: 10,
      idle_timeout: 20,
    });
    globalThis.__blogexpoSqlClient = client;
    globalThis.__blogexpoDb = drizzle({ client, schema });
  }
  return globalThis.__blogexpoDb;
}

export async function checkDatabaseConnection(): Promise<boolean> {
  try {
    const db = getDb();
    await db.execute(sql`SELECT 1`);
    return true;
  } catch {
    return false;
  }
}
