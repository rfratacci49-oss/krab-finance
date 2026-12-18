import { defineConfig } from "vitest/config";

/**
 * Tests unitaires de la logique pure de l'app mobile (aucun composant React Native).
 * Les fichiers qui importent react-native / expo ne sont pas couverts ici.
 */
export default defineConfig({
  test: {
    include: ["src/**/*.test.ts"],
    environment: "node",
  },
});
