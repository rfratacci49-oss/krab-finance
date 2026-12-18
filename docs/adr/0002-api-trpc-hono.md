# 0002 — API tRPC sur un service Hono dédié

**Statut** : Accepté (validé par Le Krab le 17/12/2026) · **Date** : 2026-12-17

## Contexte

Web et Mobile consomment la même API. On veut un typage de bout en bout, peu de code répétitif, et une API indépendante du déploiement du site web (webhooks bancaires, jobs, notifications).

## Décision

`apps/api` : serveur Node avec **Hono**, exposant **tRPC v11** (`/trpc`) et Better Auth (`/api/auth`). Les clients utilisent `packages/api-client` (tRPC + TanStack Query). Les routes non-tRPC (webhooks publics, export de fichiers authentifié) sont des routes Hono classiques.

## Conséquences

- ✅ Typage automatique côté clients, aucun SDK à générer.
- ✅ L'API se déploie, se met à l'échelle et se teste seule.
- ⚠️ tRPC ne produit pas d'OpenAPI natif : la documentation API sera générée depuis les routeurs (ou via `trpc-to-openapi` si une API publique devient nécessaire).
- Alternative notée : oRPC (OpenAPI natif) si une API publique devient prioritaire.
