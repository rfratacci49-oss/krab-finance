# Changelog

Toutes les évolutions notables sont consignées ici. Format : [Keep a Changelog](https://keepachangelog.com/fr/1.1.0/), versionnage [SemVer](https://semver.org/lang/fr/).

## [Non publié]

### Ajouté

- Widget de bureau, en lecture seule :
  - route `GET /api/widget/budget` : reste à dépenser et budget prévu du mois, rien d'autre, avec un jeton personnel ;
  - page Sécurité : créer un jeton (affiché une seule fois, valable 180 jours) et le révoquer ;
  - migration `0012_widget_token`.
- Projets et enveloppes, dans le même onglet :
  - un **projet** vise un moment précis (dates, statut À venir / En cours / Terminé) ; une **enveloppe** est une réserve à utiliser n'importe quand (pas de dates, Disponible ou Archivée) ;
  - deux sections et deux boutons (« Nouveau projet », « Nouvelle enveloppe »), formulaire et fiche adaptés, champ Type pour passer de l'un à l'autre ;
  - les listes de choix (saisie, filtres, objectifs) signalent les enveloppes ;
  - les lignes du budget mensuel s'appellent désormais des **postes**, pour que « enveloppe » n'ait qu'un sens ;
  - migration `0010_project_kind`.
- Budget mensuel → enveloppes :
  - une ligne de budget peut verser de l'argent dans une enveloppe (groupe « Versements dans les enveloppes ») : affecté et mis de côté dans le mois, la réserve de l'enveloppe grossit d'autant ;
  - payer depuis une enveloppe ne fait plus baisser le budget du mois (aucun poste consommé), la dépense compte une fois dans les statistiques ;
  - reprise du mois précédent : les versements suivent ; migration `0011_budget_line_envelope`.
- Projets — dépenses prévues et suppression :
  - plus de budget fixe : on liste les dépenses prévues (ex. canapé 80 €, four 250 €), le budget du projet en est la somme ;
  - chaque dépense prévue montre ce qui a été payé (« À payer », « Payé », « Dépassé ») ; bouton pour enregistrer l'achat pré-rempli ;
  - ajout, modification et suppression des dépenses prévues depuis le détail du projet ;
  - bouton « Supprimer » le projet : ses opérations sont conservées, sans projet ;
  - migrations `0008` (reprise des anciens budgets cibles) et `0009`.
- Phase 6 — Import de relevés CSV :
  - Transactions → Importer : fichier lu sur l'appareil, colonnes détectées (séparateurs, Débit/Crédit, formats de date, Windows-1252) ;
  - doublons évités : réimport sans effet, doublons probables décochés, échéances prévues validées au lieu d'être recréées ;
  - transferts vers l'épargne proposés, catégories proposées d'après l'historique, récapitulatif avant import ;
  - IBAN, numéros de carte et références de mandat masqués ; migration `0007`.
- Phase 6 — Export Excel et CSV :
  - Transactions → Exporter : période, compte, format Excel (.xlsx) ou CSV ;
  - Excel : onglets Opérations (une ligne par ventilation), Synthèse mensuelle, Comptes ;
  - CSV au format français, protégé contre l'injection de formules ;
  - sans nouvelle dépendance (ADR 0009), fichier jamais stocké, limité à 50 000 lignes.
- Phase 6 — Objectifs d'épargne :
  - objectif avec montant cible, date facultative, priorité, et soit un compte d'épargne lié, soit un montant suivi à la main ;
  - un compte partagé entre plusieurs objectifs se répartit par priorité ;
  - effort mensuel à prévoir, date d'atteinte estimée au rythme des 3 derniers mois, statut (en avance, en retard, atteint) ;
  - création en un clic d'un virement récurrent vers le compte lié ;
  - page Objectifs (Web), bloc sur le tableau de bord (Web et mobile), écran Objectifs (mobile) ;
  - migration `0006`.
- Phase 6 — Transactions récurrentes (EPIC 9) :
  - règles hebdomadaires, mensuelles (jour fixe ou dernier jour) et annuelles, pour les dépenses, revenus et transferts ;
  - échéances proposées jusqu'à la fin du mois suivant, à valider (montant ajustable) ou ignorer, validation automatique facultative ;
  - solde prévisionnel de fin de mois ;
  - page Récurrences (Web), échéances du mois sur Budgets et le tableau de bord (Web et mobile) ;
  - migrations `0004` et `0005`.
- Phase 5 — Stabilisation :
  - export de toutes ses données (JSON) et suppression définitive du compte, purge des données expirées ;
  - écran Sécurité : sessions actives, déconnexion des autres appareils ;
  - détection des modifications concurrentes (Web et mobile) ;
  - rééquilibrage proportionnel des ventilations quand le montant change (R3) ;
  - une seule ligne par transfert dans la liste, « source → destination » ;
  - `transaction.get` et `category.recent` (catégories récentes calculées par l'API) ;
  - messages d'erreur avec « Réessayer » partout sur le Web ;
  - 96 tests unitaires mobiles, guide utilisateur, rapport de tests, rapport d'audit.

### Sécurité

- Correction critique : la limite d'essais de mots de passe ne pouvait plus être contournée par un en-tête falsifié ; limite par email ajoutée.
- Taille des requêtes bornée, limitation de débit sur l'API, CSP stricte avec nonce, proxy de redirection, avertissement « pas d'IBAN » dans les notes.
- Migration `0003` : la suppression isolée d'un compte ou d'une catégorie utilisés reste refusée, la suppression d'un utilisateur efface tout.

### Modifié

- Les montants négatifs s'affichent avec le vrai signe moins « − ».

- Phase 4 — Application mobile (Expo) :
  - ajout rapide d'une dépense en 3 gestes (montant au pavé, catégorie récente, enregistré), avec annulation ;
  - soldes et patrimoine, budgets du mois avec reste à dépenser, dernières transactions avec modification simple et suppression annulable ;
  - verrouillage biométrique facultatif et écran de confidentialité ;
  - synchronisation avec le Web : rafraîchissement au retour dans l'app, tirer pour rafraîchir, bandeau hors ligne ;
  - aperçu web de l'app testé par Playwright en CI (5 parcours) ;
  - ADR 0008 : styles natifs, biométrie, aperçu web.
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
