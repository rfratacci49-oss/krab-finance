# 0001 — Monorepo TypeScript pnpm + Turborepo

**Statut** : Accepté (validé par Le Krab le 17/12/2026) · **Date** : 2026-12-17

## Contexte

Deux clients (Web, Mobile) et une API doivent partager validation, logique métier, types et design tokens, sans architecture inutilement complexe.

## Décision

Un seul dépôt `krab-finance`, géré avec **pnpm workspaces** et **Turborepo**, organisé en `apps/` (web, mobile, api) et `packages/` (domain, db, validation, api-client, design-tokens, ui-web, ui-mobile, config). TypeScript strict partout.

## Conséquences

- ✅ Une modification de type ou de règle métier est visible immédiatement partout ; une seule CI.
- ✅ Modèle éprouvé (create-t3-turbo).
- ⚠️ Configuration Expo + pnpm à soigner (hoisting) ; prévoir `node-linker=hoisted` si nécessaire.
