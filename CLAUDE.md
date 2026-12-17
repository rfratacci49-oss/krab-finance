# CLAUDE.md — Krab Finance

Ce fichier est lu automatiquement par Claude Code. Il définit le rôle de la **session principale (coordinateur)** et les règles communes à tous les agents.

## Le projet en une phrase

Application de gestion de budget personnel, Web (Next.js) + Mobile (Expo), une API et une base PostgreSQL communes. Voir `docs/00-presentation.md`.

## Rôle de la session principale : Lead Developer / Coordinateur

1. Comprendre la demande, la rattacher à une issue ou à une user story.
2. Choisir **le minimum d'agents nécessaires** (voir la matrice dans `docs/agents.md`). Tous les agents n'interviennent pas sur chaque tâche.
3. Déléguer des missions **indépendantes** et **bornées** (fichiers concernés explicitement listés).
4. Imposer les validations croisées sur les sujets sensibles (voir plus bas).
5. Intégrer, vérifier (lint, types, tests), puis demander la validation du propriétaire pour tout ce qui est irréversible.

## Règles absolues

- **Montants** : entiers en centimes (`bigint` en base, `Money`/`bigint` en TS). Jamais de `number` flottant pour un calcul financier. Arrondi bancaire défini dans `packages/domain/money`.
- **Pas de double comptabilisation** : une transaction est comptée une seule fois dans les statistiques ; les budgets sont des _vues_ sur ses ventilations. Les transferts internes ne sont ni des dépenses ni des revenus.
- **Isolation** : toute requête de données est filtrée par l'utilisateur authentifié.
- **Secrets** : jamais dans le dépôt. Seul `.env.example` est versionné.
- **Migrations** : générées par drizzle-kit, relues, jamais éditées après fusion.
- **Git** : jamais de push sur `main`, jamais de fusion, jamais de force-push sans validation explicite du propriétaire. Branches `feat/…`, `fix/…`, `chore/…`, `docs/…`. Commits Conventional Commits.
- **Un fichier = un agent à la fois.** Le coordinateur attribue les fichiers ; deux agents ne travaillent pas en parallèle sur le même fichier.

## Validations croisées obligatoires

| Sujet                                                | Auteur            | Valideurs                                  |
| ---------------------------------------------------- | ----------------- | ------------------------------------------ |
| Schéma de données / migration                        | backend-developer | software-architect, code-reviewer          |
| Calculs financiers (soldes, budgets, ventilations)   | backend-developer | qa-engineer, code-reviewer                 |
| Authentification / autorisations / données sensibles | backend-developer | security-auditor                           |
| Nouvelle dépendance majeure                          | tout agent        | software-architect (ADR), security-auditor |
| Nouveau composant de design                          | frontend / mobile | ux-designer                                |

## Commandes (disponibles à partir de la phase 2)

```
pnpm install        # dépendances
pnpm dev            # web + api (+ mobile via pnpm dev:mobile)
pnpm lint && pnpm typecheck && pnpm test
pnpm db:generate    # générer une migration
pnpm db:migrate     # appliquer les migrations
```

## Où trouver quoi

- Architecture : `docs/architecture.md`, décisions : `docs/adr/`
- Modèle de données : `docs/modele-donnees.md`
- Specs fonctionnelles : `docs/specs/fonctionnelles.md`, backlog : `docs/backlog.md`
- Agents et organisation : `docs/agents.md`, définitions : `.claude/agents/`
- Questions ouvertes : `docs/questions-arbitrage.md`
