# Roadmap — Krab Finance

```mermaid
gantt
    dateFormat YYYY-MM-DD
    axisFormat %d/%m
    section Phase 1
    Analyse et conception           :done, p1, 2026-12-17, 3d
    section Phase 2
    Initialisation (monorepo, CI, DB, auth) :done, p2, after p1, 1d
    section Phase 3
    MVP Web                         :done, p3, after p2, 1d
    section Phase 4
    Application mobile              :done, p4, after p3, 1d
    section Phase 5
    Tests, audit, stabilisation     :done, p5, after p4, 1d
    section Phase 6
    Évolutions                      :p6, after p5, 30d
```

_Durées indicatives, en jours de travail assisté ; elles dépendent de la disponibilité pour les validations._

| Phase | Milestone GitHub     | Contenu                                                   | Critère de sortie                                                    |
| ----- | -------------------- | --------------------------------------------------------- | -------------------------------------------------------------------- |
| 1     | `M1 - Conception`    | Analyse, architecture, modèle de données, agents, backlog | Arbitrages validés par Le Krab                                       |
| 2     | `M2 - Socle`         | EPIC 0 + EPIC 1 (auth de base)                            | CI verte, `pnpm dev` lance web + api + base, connexion fonctionnelle |
| 3     | `M3 - MVP Web`       | EPICS 2 à 7                                               | Un mois réel géré de bout en bout sur le web, calculs vérifiés       |
| 4     | `M4 - Mobile`        | EPIC 8                                                    | Ajout rapide ≤ 3 gestes, données synchronisées avec le web           |
| 5     | `M5 - Stabilisation` | Tests complets, audit sécurité, docs                      | 0 bug critique, rapport d'audit traité                               |
| 6     | `M6 - Évolutions`    | EPICS 9 et 10                                             | Selon priorités choisies                                             |

### Ordre de développement du MVP Web (phase 3)

1. Comptes + transferts → 2. Catégories → 3. Transactions + ventilations → 4. Budgets mensuels → 5. Budgets projets → 6. Dashboard & graphiques.
