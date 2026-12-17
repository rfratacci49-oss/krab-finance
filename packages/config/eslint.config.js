// Configuration ESLint partagée (flat config).
import js from "@eslint/js";
import tseslint from "typescript-eslint";

export const base = tseslint.config(
  {
    ignores: ["**/dist/**", "**/.next/**", "**/node_modules/**", "**/migrations/**", "**/.expo/**"],
  },
  js.configs.recommended,
  ...tseslint.configs.recommended,
  {
    rules: {
      "@typescript-eslint/no-unused-vars": [
        "error",
        { argsIgnorePattern: "^_", varsIgnorePattern: "^_" },
      ],
      "@typescript-eslint/consistent-type-imports": "error",
      // Règle d'or : pas de parseFloat / Number() sur des montants. Utiliser @krab/domain/money.
      "no-restricted-globals": [
        "error",
        { name: "parseFloat", message: "Utiliser parseMoney() de @krab/domain pour les montants." },
      ],
    },
  },
);

export default base;
