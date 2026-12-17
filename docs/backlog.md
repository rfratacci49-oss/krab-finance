# Backlog initial — Epics et User Stories

Estimation indicative en points (1 = quelques heures, 3 = ~1 jour, 5 = 2-3 jours, 8 = ~1 semaine). Priorité MoSCoW. Chaque story aura, sur GitHub : objectif, contexte, description, critères d'acceptation (Given/When/Then), dépendances, estimation.

## EPIC 0 — Socle technique (phase 2)
| ID | Type | Titre | Est. | Prio |
|---|---|---|---|---|
| T-01 | Technical Task | Initialiser le monorepo pnpm + Turborepo + config TS/ESLint/Prettier | 3 | Must |
| T-02 | Technical Task | Docker Compose PostgreSQL + Drizzle + première migration | 3 | Must |
| T-03 | Technical Task | API Hono + tRPC + superjson + client partagé | 3 | Must |
| T-04 | Technical Task | `packages/domain/money` (bigint, parse, format fr-FR, allocate) + tests par propriétés | 3 | Must |
| T-05 | Technical Task | CI GitHub Actions (lint, format, types, tests, build, audit) | 3 | Must |
| T-06 | Technical Task | Templates issues / PR, labels, milestones | 1 | Must |
| T-07 | Technical Task | Design tokens + thèmes clair/sombre + shell web (navigation) | 5 | Must |
| T-08 | Technical Task | Seed de démonstration inspiré du budget Excel (anonymisé) | 2 | Should |

## EPIC 1 — Authentification et compte utilisateur
- **US-1.1** En tant qu'utilisateur, je crée un compte et je me connecte (email + mot de passe) pour accéder à mes données. *(5, Must)*
  - Given un email valide et un mot de passe ≥ 12 caractères, When je m'inscris, Then je suis connecté et redirigé vers l'onboarding.
- **US-1.2** J'active la double authentification (TOTP). *(3, Should)*
- **US-1.3** Je règle mes préférences (devise, début du mois budgétaire, thème). *(2, Must)*
- **US-1.4** Onboarding : je crée mes premiers comptes et catégories (modèle proposé). *(3, Should)*

## EPIC 2 — Comptes et moyens de paiement
- **US-2.1** Je crée un compte (nom, type, banque, solde initial, date, couleur/icône, commentaire). *(3, Must)*
- **US-2.2** Je modifie / archive un compte. *(2, Must)*
- **US-2.3** Je consulte l'historique d'un compte avec solde courant ligne à ligne. *(3, Must)*
- **US-2.4** J'ajuste manuellement le solde (écart enregistré comme ajustement, exclu des stats). *(2, Must)*
- **US-2.5** Je transfère de l'argent entre deux comptes (neutre pour les stats). *(3, Must)*
- **US-2.6** Je gère mes cartes / moyens de paiement rattachés à un compte. *(2, Should)*

## EPIC 3 — Transactions
- **US-3.1** J'ajoute une dépense ou un revenu (montant, date, libellé, catégorie, compte, commentaire, moyen de paiement). *(5, Must)*
- **US-3.2** Je modifie / supprime une transaction ; soldes et budgets se recalculent ; je peux annuler la suppression. *(3, Must)*
- **US-3.3** Je duplique une transaction. *(1, Should)*
- **US-3.4** Je recherche et filtre (période, compte, catégorie, budget, projet, montant). *(5, Must)*
- **US-3.5** Je ventile une transaction sur plusieurs catégories et/ou un projet. *(5, Must)*
- **US-3.6** J'enregistre un remboursement lié à une dépense. *(3, Should)*
- **US-3.7** Je marque une transaction comme exceptionnelle. *(1, Could)*

## EPIC 4 — Catégories
- **US-4.1** Je gère mes catégories et sous-catégories (nom, couleur, icône, groupe). *(3, Must)*
- **US-4.2** Je fusionne / archive une catégorie sans perdre l'historique. *(3, Could)*

## EPIC 5 — Budgets mensuels
- **US-5.1** Je crée le budget d'un mois avec des lignes (nom, catégorie, montant, compte, couleur, commentaire). *(5, Must)*
- **US-5.2** Je vois pour chaque ligne : prévu, consommé, restant, % et dépassement. *(3, Must)*
- **US-5.3** Je reprends / duplique le budget du mois précédent. *(2, Must)*
- **US-5.4** Je vois le **Reste à affecter** et le **Reste à vivre**. *(2, Must)*
- **US-5.5** Je choisis de reporter le reliquat d'une ligne au mois suivant. *(3, Should)*
- **US-5.6** Je compare prévisionnel et réalisé par groupe (charges fixes, variables, épargne). *(3, Should)*

## EPIC 6 — Budgets projets
- **US-6.1** Je crée un projet (nom, description, cible, dates, catégories propres, statut). *(3, Must)*
- **US-6.2** J'affecte des dépenses à un projet (avec ou sans budget mensuel). *(3, Must)*
- **US-6.3** Je suis l'avancement (dépensé, restant, %, par catégorie de projet). *(3, Must)*
- **US-6.4** J'archive / clôture un projet. *(1, Must)*

## EPIC 7 — Dashboard et statistiques (Web)
- **US-7.1** Patrimoine total et répartition par compte. *(3, Must)*
- **US-7.2** Revenus, dépenses, capacité d'épargne du mois. *(2, Must)*
- **US-7.3** Budget consommé / restant global. *(2, Must)*
- **US-7.4** Répartition des dépenses par catégorie (donut interactif). *(3, Must)*
- **US-7.5** Prévu vs réel par catégorie (barres). *(3, Must)*
- **US-7.6** Évolution des dépenses et de l'épargne (courbes, 12 mois). *(5, Should)*
- **US-7.7** Suivi des projets sur le dashboard. *(2, Should)*
- **US-7.8** Filtre de période global (mois, trimestre, année, personnalisé). *(3, Must)*

## EPIC 8 — Application mobile
- **US-8.1** Connexion mobile sécurisée (jeton en SecureStore, biométrie pour déverrouiller). *(5, Must)*
- **US-8.2** Ajout rapide de dépense (≤ 3 gestes). *(5, Must)*
- **US-8.3** Soldes des comptes et patrimoine. *(2, Must)*
- **US-8.4** Budgets du mois : restant, %, alertes. *(3, Must)*
- **US-8.5** Liste des dernières transactions, modification simple. *(3, Must)*
- **US-8.6** Synchronisation temps réel avec le Web (invalidation, rafraîchissement). *(3, Must)*

## EPIC 9 — Récurrences
- **US-9.1** Je crée une transaction récurrente (loyer le 5 du mois). *(5, Should)*
- **US-9.2** Les échéances sont générées / proposées automatiquement. *(3, Should)*

## EPIC 10 — Évolutions (phase 6)
Import CSV/OFX, synchronisation bancaire (agrégateur DSP2), notifications, prévisions de solde, objectifs d'épargne, export Excel/CSV, sauvegarde/restauration, hors ligne mobile, multi-utilisateurs / foyer.
