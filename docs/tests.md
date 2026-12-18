# Stratégie de tests

## Pyramide

| Niveau                 | Outil                         | Où                                       | Ce qui est testé                                                                              |
| ---------------------- | ----------------------------- | ---------------------------------------- | --------------------------------------------------------------------------------------------- |
| Unitaires + propriétés | Vitest + fast-check           | `packages/domain`, `packages/validation` | Montants (parse, format, arrondi, répartition), périodes, ventilations, statistiques, budgets |
| Intégration base       | Vitest + PostgreSQL réel      | `packages/db`                            | Contraintes et trigger d'invariant (Σ ventilations = montant), centimes > 2^53                |
| Intégration API        | Vitest + `app.request()` Hono | `apps/api`                               | Auth, sessions, isolation entre utilisateurs, création de comptes                             |
| End-to-end web         | Playwright                    | `e2e/`                                   | Parcours inscription → comptes → patrimoine                                                   |
| End-to-end mobile      | Maestro                       | `apps/mobile/.maestro` (phase 4)         | Ajout rapide, synchronisation                                                                 |

Les tests d'intégration utilisent la base pointée par `DATABASE_URL` (service PostgreSQL en CI). Sans `DATABASE_URL`, ils sont ignorés.

## Lancer les tests

```bash
pnpm db:up && pnpm db:migrate     # base locale
pnpm test                         # unitaires + intégration
pnpm --filter @krab/api start &   # puis le web, pour l'e2e
pnpm --filter @krab/web build && pnpm --filter @krab/web start &
# aperçu web de l'app mobile, pour les parcours mobiles
pnpm --filter @krab/mobile exec expo export -p web --output-dir dist
pnpm --filter @krab/e2e exec serve -s ../apps/mobile/dist -l 8081 &
pnpm --filter @krab/e2e e2e      # projets Playwright « web » et « mobile »
```

## Règles

- Tout calcul financier a des tests unitaires **et** au moins une propriété (invariant) testée avec fast-check.
- Les exemples du fichier Excel de référence servent de jeux de données (`budget.test.ts` : reste à vivre 795,02 €, reste à affecter 35,02 €).
- Un bug financier commence par un test qui échoue.
- Interdit : désactiver un test pour faire passer la CI.

## État actuel (phase 6, récurrences)

353 tests unitaires et d'intégration (api 112, mobile 111, domain 106, validation 17, db 7) et 22 tests e2e Playwright (15 Web, 7 mobile sur l'aperçu web de l'app Expo, écran Pixel 7), tous verts. Détail : `docs/reports/rapport-tests-2026-12-18.md`.

Les 18 scénarios financiers de `apps/api/src/finance.test.ts` vérifient sur une vraie base : soldes, statistiques, transferts, remboursements, budgets (dont sous-catégories et épargne par livret, sans double comptage), report, projets hors budget mensuel, bornes de dates, isolation entre utilisateurs et 20 écritures simultanées.

Limites connues : pas encore de tests de composants Web ni de tests unitaires mobiles (ils demandent jest-expo, à décider) ; la biométrie et l'écran de confidentialité ne sont pas testables sur l'aperçu web et restent à vérifier sur appareil.
