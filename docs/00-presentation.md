# Krab Finance — Présentation du projet (fin de phase 1)

## 1. La vision

Une application personnelle pour **tout voir et tout maîtriser** : comptes, livrets, cartes, budgets mensuels et projets ponctuels.

- **Web** : le poste de pilotage (budgets, analyses, tableaux de bord).
- **Mobile** : le compagnon du quotidien (ajouter une dépense en 3 gestes, voir ce qu'il reste).
- **Une seule base**, synchronisée en temps réel.

## 2. Ce que m'apprend ton fichier Excel

Tu gères ton budget selon la méthode **Revenus → Charges fixes → Reste à vivre → Enveloppes → Reste**. C'est une excellente base, proche de YNAB.
L'application la conserve et l'améliore :

- un seul montant par enveloppe (le fichier en a parfois deux différents) ;
- dépenses illimitées, datées, rattachées à un compte ;
- **l'épargne devient un transfert vers un livret**, comptée automatiquement et jamais comme une dépense ;
- charges fixes générées automatiquement chaque mois ;
- report du reliquat possible (Vacances, Cadeaux) ;
- historique, graphiques et comparaisons mensuelles.
  Détail : `docs/analyse-excel.md`.

## 3. La stack recommandée

|         |                                                   |
| ------- | ------------------------------------------------- |
| Langage | TypeScript partout                                |
| Web     | Next.js 16 + Tailwind + shadcn/ui + Recharts      |
| Mobile  | Expo (React Native) + NativeWind + Victory Native |
| API     | Hono + tRPC (types partagés automatiquement)      |
| Base    | PostgreSQL + Drizzle ORM                          |
| Auth    | Better Auth (2FA, passkeys, mobile)               |
| Qualité | Vitest, Playwright, Maestro, GitHub Actions       |

**Pourquoi** : un seul langage, la logique financière écrite une fois et testée, les deux applications partagent les règles, et chaque brique est standard, gratuite et remplaçable. Détail : `docs/architecture.md`, `docs/adr/`.

## 4. Les trois principes qui protègent tes chiffres

1. **Centimes entiers** : aucun calcul en nombre à virgule flottante.
2. **Ventilations** : une dépense est découpée en parts (catégorie, projet) ; elle alimente budget mensuel et projet **sans jamais être comptée deux fois**.
3. **Budgets calculés, pas stockés** : modifier ou supprimer une dépense met tout à jour automatiquement. Les transferts entre tes comptes ne sont ni des dépenses ni des revenus.

## 5. L'équipe d'agents

Un coordinateur (la session principale) et 11 agents spécialisés : Architecte, Product Owner, Project Manager GitHub, Frontend, Mobile, Backend, Reviewer, QA, Sécurité, Reporter, et **UX/UI Designer** (ajouté car l'expérience utilisateur est centrale). Validations croisées obligatoires sur les calculs, le schéma et la sécurité. Détail : `docs/agents.md`.

## 6. La roadmap

| Phase            | Résultat                                                                    |
| ---------------- | --------------------------------------------------------------------------- |
| 1. Conception ✅ | Ce dossier                                                                  |
| 2. Socle         | Monorepo, base, API, auth, CI, design system                                |
| 3. MVP Web       | Comptes, transactions, budgets mensuels et projets, dashboard               |
| 4. Mobile        | Ajout rapide, soldes, budgets, synchro                                      |
| 5. Stabilisation | Tests complets, audit sécurité                                              |
| 6. Évolutions    | Récurrences, import bancaire, notifications, prévisions, export, hors ligne |

Backlog détaillé (10 epics, ~50 stories) : `docs/backlog.md`.

## 7. Ce dont j'ai besoin de toi

Les arbitrages listés dans `docs/questions-arbitrage.md`, en priorité :

1. Valider la stack.
2. Choisir l'hébergement (cloud géré ou auto-hébergé).
3. Début du mois budgétaire (1er ou jour de paie).
4. Confirmer la logique Revenus → Charges fixes → Enveloppes → Reste.
