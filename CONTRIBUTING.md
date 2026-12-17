# Contribuer à Krab Finance

## Branches

- `main` : toujours stable, protégée. **Aucun push direct, aucune fusion sans validation de Le Krab.**
- Branches de travail : `feat/<sujet>`, `fix/<sujet>`, `chore/<sujet>`, `docs/<sujet>`, `refactor/<sujet>`, `test/<sujet>`.

## Commits — Conventional Commits

```
feat(budgets): reprendre le budget du mois précédent
fix(transactions): recalculer les ventilations après modification du montant
```

Types : `feat`, `fix`, `docs`, `style`, `refactor`, `perf`, `test`, `build`, `ci`, `chore`. Portée = package ou domaine.

## Pull requests

1. Une PR = une issue (lien `Closes #N`).
2. Template rempli : contexte, changements, captures (UI), tests, risques.
3. CI verte : lint, format, types, tests, build.
4. Revue **code-reviewer** ; revue **security-auditor** si auth / données sensibles ; **qa-engineer** si calculs financiers.
5. Fusion en _squash_ par Le Krab (ou avec son accord explicite).

## Definition of Ready (story prête)

Objectif, contexte, critères d'acceptation Given/When/Then, dépendances identifiées, estimation, maquette si écran.

## Definition of Done

- Critères d'acceptation vérifiés, tests écrits (unitaires + intégration pour le métier), CI verte.
- Pas de montant en `number` flottant, pas de secret, pas de `any` non justifié.
- Documentation mise à jour (specs, API, ADR si décision, CHANGELOG).

## Règles de code

- TypeScript strict ; logique métier dans `packages/domain` (pure, testée), jamais dans les composants.
- Validation par schémas Zod partagés.
- Migrations générées par drizzle-kit et relues ; jamais modifiées après fusion.
- Accessibilité WCAG 2.2 AA pour toute UI.

## Tests

Voir `docs/tests.md` (créé en phase 2) : Vitest (unitaires, propriétés avec fast-check), Testcontainers (PostgreSQL), Playwright (web), Maestro (mobile).
