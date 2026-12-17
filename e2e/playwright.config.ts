import { defineConfig, devices } from "@playwright/test";

/**
 * Suppose l'API (3001), le web (3000) et l'aperçu web du mobile (8081) démarrés, base migrée.
 * Voir docs/tests.md.
 */
export const WEB_URL = process.env.WEB_URL ?? "http://localhost:3000";
export const MOBILE_URL = process.env.MOBILE_URL ?? "http://localhost:8081";

export default defineConfig({
  testDir: "./tests",
  timeout: 30_000,
  retries: process.env.CI ? 1 : 0,
  use: { trace: "off" },
  reporter: process.env.CI ? "github" : "list",
  projects: [
    { name: "web", testIgnore: "mobile/**", use: { baseURL: WEB_URL } },
    {
      name: "mobile",
      testMatch: "mobile/**/*.spec.ts",
      // Chromium avec un écran et un tactile de téléphone (aperçu web de l'app Expo).
      use: { ...devices["Pixel 7"], baseURL: MOBILE_URL },
    },
  ],
});
