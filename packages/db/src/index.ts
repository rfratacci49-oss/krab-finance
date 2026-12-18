import { drizzle } from "drizzle-orm/postgres-js";
import postgres from "postgres";
import * as schema from "./schema";

export { schema };
export * from "drizzle-orm";

export interface CreateDbOptions {
  /**
   * `statement_timeout` PostgreSQL (ms) posé sur chaque connexion : une requête plus longue est
   * annulée. 0 ou absent = pas de limite (migrations).
   */
  statementTimeoutMs?: number;
}

export function createDb(url = process.env.DATABASE_URL, options: CreateDbOptions = {}) {
  if (!url) throw new Error("DATABASE_URL manquante (voir .env.example)");
  const { statementTimeoutMs } = options;
  const client = postgres(url, {
    max: 10,
    ...(statementTimeoutMs ? { connection: { statement_timeout: statementTimeoutMs } } : {}),
  });
  return { db: drizzle(client, { schema, casing: "snake_case" }), client };
}

export type Database = ReturnType<typeof createDb>["db"];
export { DEFAULT_CATEGORIES, createDefaultCategories } from "./defaults";
