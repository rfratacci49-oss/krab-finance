import { defineConfig } from "@playwright/test";

/** Suppose l'API (3001) et le web (3000) démarrés, base migrée. Voir docs/tests.md. */
export default defineConfig({
  testDir: "./tests",
  timeout: 30_000,
  retries: process.env.CI ? 1 : 0,
  use: { baseURL: process.env.WEB_URL ?? "http://localhost:3000", trace: "off" },
  reporter: process.env.CI ? "github" : "list",
});
