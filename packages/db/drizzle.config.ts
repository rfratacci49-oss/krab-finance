import { defineConfig } from "drizzle-kit";

export default defineConfig({
  schema: "./src/schema/index.ts",
  out: "./migrations",
  dialect: "postgresql",
  dbCredentials: {
    url: process.env.DATABASE_URL ?? "postgres://krab:krab_dev_only@localhost:5432/krab_finance",
  },
  casing: "snake_case",
  strict: true,
});
