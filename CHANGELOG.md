# Changelog

Toutes les évolutions notables sont consignées ici. Format : [Keep a Changelog](https://keepachangelog.com/fr/1.1.0/), versionnage [SemVer](https://semver.org/lang/fr/).

## [Non publié]

### Ajouté

- Phase 1 — Analyse et conception : architecture, ADR 0001-0007, modèle de données, spécifications fonctionnelles, backlog, roadmap, registre des risques, questions à arbitrer.
- Analyse du fichier « Maîtrise Budget.xlsx ».
- Équipe de 11 agents Claude Code (`.claude/agents/`) et organisation (`docs/agents.md`, `CLAUDE.md`).
- Phase 2 — Socle technique : monorepo pnpm + Turborepo, API Hono + tRPC, PostgreSQL + Drizzle, Better Auth, Web Next.js, Mobile Expo, CI GitHub.
- Phase 3 — MVP Web :
  - transactions (dépense, revenu, remboursement) avec ventilation sur plusieurs catégories, recherche et filtres, duplication, suppression annulable ;
  - transferts entre comptes (ni dépense ni revenu) et ajustements de solde (hors statistiques) ;
  - moyens de paiement par compte (cartes à débit immédiat) ;
  - catégories et sous-catégories (un niveau) ;
  - budget mensuel : revenus prévus, charges fixes, enveloppes, épargne par livret, report du mois précédent, reprise des lignes du mois précédent, reste à vivre et reste à dépenser ;
  - budgets projets avec catégories propres, option « hors budget mensuel » ;
  - tableau de bord : patrimoine, revenus, dépenses, capacité d'épargne, répartition par catégorie, prévu / réel, évolution sur 12 mois, soldes par compte ;
  - script de données de démonstration (`pnpm --filter @krab/api seed:demo`).
- Migration `0002` : unicité des périodes budgétaires limitée aux périodes non supprimées.

### Sécurité

- Verrou sur les comptes pendant chaque écriture (pas de solde faux en cas de saisies simultanées).
- Toutes les nouvelles procédures filtrent par utilisateur ; une ressource d'un autre utilisateur répond « introuvable ».
