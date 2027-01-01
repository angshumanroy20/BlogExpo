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
    const hasExplicitSslMode = DATABASE_URL.includes("sslmode=");
    const client = postgres(DATABASE_URL, {
      max: 5,
      prepare: !usesTransactionPooler,
      ...(usesTransactionPooler && !hasExplicitSslMode
        ? { ssl: "require" as const }
        : {}),
      connect_timeout: 10,
      idle_timeout: 20,
    });
    globalThis.__blogexpoSqlClient = client;
    globalThis.__blogexpoDb = drizzle({ client, schema });
  }
  return globalThis.__blogexpoDb;
}

function summarizeError(error: unknown): string {
  if (!error || typeof error !== "object") {
    return "Unknown database error";
  }
  const err = error as { name?: unknown; code?: unknown; message?: unknown; cause?: unknown };
  const cause = err.cause && typeof err.cause === "object"
    ? (err.cause as { code?: unknown; message?: unknown })
    : undefined;
  const code = typeof err.code === "string"
    ? err.code
    : typeof cause?.code === "string"
      ? cause.code
      : "";
  const rawMessage = typeof err.message === "string" ? err.message : "";
  // Scrub any connection string credentials before logging.
  const safeMessage = rawMessage
    .replace(/postgres(?:ql)?:\/\/[^\s"'`]+/gi, "postgres://[redacted]")
    .slice(0, 240);
  return `${typeof err.name === "string" ? err.name : "Error"}${code ? ` (${code})` : ""}: ${safeMessage}`;
}

export async function checkDatabaseConnection(): Promise<boolean> {
  try {
    const db = getDb();
    await db.execute(sql`SELECT 1`);
    return true;
  } catch (error) {
    console.error("[db:health]", summarizeError(error));
    return false;
  }
}
