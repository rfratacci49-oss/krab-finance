# Organisation des agents

L'équipe est composée d'une **session principale (coordinateur)** et de **11 sous-agents Claude Code** définis dans `.claude/agents/`. Claude Code les charge automatiquement ; on peut les appeler explicitement (« utilise l'agent qa-engineer pour… ») ou laisser le coordinateur déléguer selon leur `description`.

## Organigramme

```mermaid
flowchart TD
    U[Le Krab<br/>propriétaire / arbitre] --> C[Coordinateur<br/>session principale<br/>Lead Dev / TPM]
    C --> PO[product-owner]
    C --> AR[software-architect]
    C --> UX[ux-designer]
    C --> PM[github-project-manager]
    C --> BE[backend-developer]
    C --> FE[frontend-developer]
    C --> MO[mobile-developer]
    C --> QA[qa-engineer]
    C --> CR[code-reviewer]
    C --> SE[security-auditor]
    C --> RE[reporter]
    PO -. critères d'acceptation .-> QA
    AR -. plan / contrats .-> BE & FE & MO
    BE -. contrat API .-> FE & MO
    SE -. contre-validation .-> BE
    CR -. revue .-> BE & FE & MO
```

## Tableau des agents

| Agent                  | Mission                                              | Écrit du code ?         | Fichiers dont il est propriétaire                               |
| ---------------------- | ---------------------------------------------------- | ----------------------- | --------------------------------------------------------------- |
| software-architect     | Architecture, conventions, ADR, impacts              | Squelettes / interfaces | `docs/architecture.md`, `docs/adr/`, `docs/modele-donnees.md`   |
| product-owner          | Specs, user stories, critères d'acceptation, backlog | Non                     | `docs/specs/`, `docs/backlog.md`, `docs/questions-arbitrage.md` |
| ux-designer _(ajouté)_ | Design system, parcours, accessibilité               | Tokens                  | `packages/design-tokens`, `docs/design-system.md`               |
| github-project-manager | Issues, labels, milestones, PR, roadmap, changelog   | Non                     | `.github/`, `ROADMAP.md`, `CHANGELOG.md`                        |
| backend-developer      | API, services métier, schéma, migrations             | Oui                     | `apps/api`, `packages/db`, `packages/domain`                    |
| frontend-developer     | Application Web                                      | Oui                     | `apps/web`, `packages/ui-web`                                   |
| mobile-developer       | Application Mobile                                   | Oui                     | `apps/mobile`, `packages/ui-mobile`                             |
| qa-engineer            | Stratégie et écriture des tests, rapports            | Tests uniquement        | `**/*.test.ts`, `e2e/`, `docs/tests.md`                         |
| code-reviewer          | Revue de PR                                          | Non (lecture seule)     | —                                                               |
| security-auditor       | Audit sécurité, dépendances, secrets                 | Non par défaut          | `docs/securite.md`, rapports                                    |
| reporter               | Comptes rendus, notes de version, guides             | Non                     | `docs/reports/`, `docs/guide/`                                  |

**Pourquoi un agent UX/UI Designer en plus ?** L'expérience utilisateur est un critère de réussite majeur du projet et la cohérence Web/Mobile repose sur un design system partagé. Sans propriétaire dédié, les tokens et composants dérivent entre les deux applications.

## Matrice : qui intervient sur quel type de tâche

| Type de tâche           | Agents mobilisés (dans l'ordre)                                                                                                                                          |
| ----------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Nouvelle fonctionnalité | product-owner → software-architect (si impact structurel) → ux-designer (si écran) → backend → frontend/mobile → qa → code-reviewer → (security si sensible) → github-pm |
| Bug                     | qa (reproduction + test qui échoue) → développeur concerné → code-reviewer                                                                                               |
| Changement de schéma    | software-architect → backend → qa → code-reviewer                                                                                                                        |
| Évolution UI seule      | ux-designer → frontend ou mobile → code-reviewer                                                                                                                         |
| Point d'avancement      | github-pm → reporter                                                                                                                                                     |
| Audit                   | security-auditor (+ qa pour les calculs)                                                                                                                                 |

## Cycle de vie d'une user story

```mermaid
sequenceDiagram
    participant C as Coordinateur
    participant PO as product-owner
    participant DEV as développeur(s)
    participant QA as qa-engineer
    participant CR as code-reviewer
    participant PM as github-pm
    participant U as Le Krab
    C->>PO: affiner la story (critères d'acceptation)
    C->>DEV: implémenter (fichiers attribués)
    C->>QA: tests sur les critères d'acceptation
    C->>CR: revue
    CR-->>DEV: corrections éventuelles
    C->>PM: PR prête (template rempli)
    PM->>U: demande de validation / fusion
```

## Règles de communication entre agents

1. Les agents ne s'appellent pas entre eux : **tout passe par le coordinateur**, qui transmet les livrables (évite les boucles et les conflits).
2. Chaque mission précise : objectif, fichiers autorisés, fichiers interdits, livrable attendu, critère de fin.
3. Chaque agent termine par un bloc **Résultat** : ce qui est fait, fichiers modifiés, points d'attention, décisions à arbitrer.
4. Les missions sans dépendance sont lancées en parallèle ; celles qui partagent un fichier sont séquentielles.
5. Une décision structurante n'est jamais prise par un agent seul : elle remonte au coordinateur, puis au propriétaire.
