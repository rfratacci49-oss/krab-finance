import { drizzle } from "drizzle-orm/postgres-js";
import postgres from "postgres";
import * as schema from "./schema";

export { schema };
export * from "drizzle-orm";

export function createDb(url = process.env.DATABASE_URL) {
  if (!url) throw new Error("DATABASE_URL manquante (voir .env.example)");
  const client = postgres(url, { max: 10 });
  return { db: drizzle(client, { schema, casing: "snake_case" }), client };
}

export type Database = ReturnType<typeof createDb>["db"];
export { DEFAULT_CATEGORIES, createDefaultCategories } from "./defaults";
