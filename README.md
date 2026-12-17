# 🦀 Krab Finance

Application de gestion de budget personnel — **Web & Mobile** — pour centraliser comptes, livrets, cartes, budgets mensuels et budgets projets.

> **Statut : phase 3 (MVP Web) terminée.** Comptes, transactions ventilées, transferts, budgets mensuels, budgets projets et tableau de bord sont utilisables sur le Web. Prochaine étape : l'application mobile.

## Documentation

| Document                                                      | Contenu                                   |
| ------------------------------------------------------------- | ----------------------------------------- |
| [Présentation](docs/00-presentation.md)                       | Le projet en une page                     |
| [Architecture](docs/architecture.md)                          | Stack, monorepo, principes                |
| [Décisions (ADR)](docs/adr/README.md)                         | Choix structurants justifiés              |
| [Modèle de données](docs/modele-donnees.md)                   | Tables, relations, règles de calcul       |
| [Spécifications fonctionnelles](docs/specs/fonctionnelles.md) | Règles métier, cas particuliers, parcours |
| [Analyse du fichier Excel](docs/analyse-excel.md)             | Organisation budgétaire actuelle          |
| [Backlog](docs/backlog.md)                                    | Epics et user stories                     |
| [Roadmap](ROADMAP.md)                                         | Phases et milestones                      |
| [Agents](docs/agents.md)                                      | Équipe d'agents Claude Code               |
| [Risques](docs/risques.md)                                    | Registre des risques                      |
| [Questions à arbitrer](docs/questions-arbitrage.md)           | Décisions en attente                      |
| [Contribuer](CONTRIBUTING.md)                                 | Branches, commits, PR, DoR/DoD            |

## Stack

TypeScript · Next.js · Expo · Hono + tRPC · PostgreSQL + Drizzle · Better Auth · Tailwind + shadcn/ui · Turborepo

## Démarrage

Prérequis : Node 22, pnpm 10, Docker (ou un PostgreSQL 16+ local).

```
cp .env.example .env      # puis renseigner BETTER_AUTH_SECRET
pnpm install
pnpm db:up                # PostgreSQL via Docker
pnpm db:migrate
pnpm db:seed              # catégories par défaut
pnpm --filter @krab/api seed:demo   # facultatif : compte demo@krab.local avec 6 mois de données
pnpm dev                  # Web sur http://localhost:3000, API sur http://localhost:3001
```

Le script de démonstration refuse de s'exécuter en production.
