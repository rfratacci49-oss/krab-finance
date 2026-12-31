# Modèle de données initial

> Statut : **proposition (phase 1)**. Conventions : tables au singulier en `snake_case`, clés primaires `id uuid` (v7), toutes les tables métier ont `user_id`, `created_at`, `updated_at`, `deleted_at` (suppression logique). Montants : `*_minor bigint` (centimes) + `currency char(3)`.

## 1. Diagramme

```mermaid
erDiagram
    USER ||--o{ ACCOUNT : possède
    USER ||--o{ CATEGORY : définit
    USER ||--o{ TRANSACTION : enregistre
    USER ||--o{ BUDGET_PERIOD : planifie
    USER ||--o{ PROJECT : suit
    USER ||--o{ RECURRING_RULE : programme
    USER ||--o{ SAVINGS_GOAL : vise
    ACCOUNT ||--o{ SAVINGS_GOAL : "finance (facultatif)"
    PROJECT ||--o{ SAVINGS_GOAL : "financé par (facultatif)"
    INSTITUTION ||--o{ ACCOUNT : "banque (facultatif)"
    ACCOUNT ||--o{ PAYMENT_METHOD : "cartes"
    ACCOUNT ||--o{ TRANSACTION : "mouvements"
    TRANSACTION ||--|{ TRANSACTION_SPLIT : "ventilée en"
    CATEGORY ||--o{ CATEGORY : "sous-catégories"
    CATEGORY ||--o{ TRANSACTION_SPLIT : classe
    PROJECT ||--o{ PROJECT_CATEGORY : contient
    PROJECT ||--o{ TRANSACTION_SPLIT : "affectation projet"
    PROJECT_CATEGORY ||--o{ TRANSACTION_SPLIT : classe
    BUDGET_PERIOD ||--o{ BUDGET_LINE : contient
    CATEGORY ||--o{ BUDGET_LINE : "plafond pour"
    BUDGET_GROUP ||--o{ BUDGET_LINE : regroupe
    TRANSACTION }o--o| TRANSACTION : "transfert lié"
    RECURRING_RULE ||--o{ TRANSACTION : génère
    PAYMENT_METHOD ||--o{ TRANSACTION : "payé avec"
```

## 2. Tables

### `user` (gérée par Better Auth, + préférences)

`id`, `email`, `name`, `default_currency` (EUR), `locale` (fr-FR), `week_start`, `month_start_day` (**1**, décidé ; champ conservé pour évolution), `theme`.
Tables Better Auth associées : `session`, `account_auth` (renommée pour éviter la confusion avec les comptes bancaires), `verification`, `two_factor`.

### `institution` — banques

`id`, `user_id`, `name`, `logo`, `color`. _(Plus tard : identifiant chez l'agrégateur bancaire.)_

### `account` — supports financiers

| Colonne                 | Type         | Notes                                                                                                                                  |
| ----------------------- | ------------ | -------------------------------------------------------------------------------------------------------------------------------------- |
| `name`                  | text         | « Compte courant Boursorama »                                                                                                          |
| `type`                  | enum         | `checking`, `savings_regulated` (Livret A, LDDS, LEP), `savings`, `credit_card` (débit différé), `cash`, `investment`, `loan`, `other` |
| `institution_id`        | uuid?        | banque facultative                                                                                                                     |
| `initial_balance_minor` | bigint       | solde initial                                                                                                                          |
| `opening_date`          | date         | date de création / d'ouverture                                                                                                         |
| `current_balance_minor` | bigint       | **matérialisé**, mis à jour dans chaque transaction SQL, recalculable                                                                  |
| `currency`              | char(3)      | EUR                                                                                                                                    |
| `color`, `icon`         | text         | personnalisation                                                                                                                       |
| `note`                  | text?        | commentaire                                                                                                                            |
| `include_in_net_worth`  | bool         | patrimoine                                                                                                                             |
| `is_default`            | bool         | compte par défaut pour l'ajout rapide mobile                                                                                           |
| `archived_at`           | timestamptz? | archivage (caché mais historique conservé)                                                                                             |
| `external_id`, `source` | text?        | `manual` / `import` / `bank_sync` (futur)                                                                                              |
| `sort_order`            | int          |                                                                                                                                        |

### `payment_method` — moyens de paiement (cartes, chèques…)

`id`, `user_id`, `account_id` (compte débité), `type` (`debit_card`, `deferred_card`, `cheque`, `transfer`, `direct_debit`, `cash`, `other`), `name`, `last4` (facultatif, jamais le numéro complet), `color`, `archived_at`.

> **Décidé** : les cartes de Le Krab sont à débit immédiat, ce sont donc des **moyens de paiement** du compte courant. Le type `credit_card` reste disponible pour un éventuel débit différé futur.

### `category`

`id`, `user_id`, `parent_id?` (sous-catégorie), `name`, `kind` (`expense` | `income`), `group` (`fixed`, `variable`, `savings`, `income`), `color`, `icon`, `is_system` (Épargne, Ajustement, Transfert), `archived_at`, `sort_order`.

### `transaction`

| Colonne                                | Type   | Notes                                                                                                                                                                                                            |
| -------------------------------------- | ------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `account_id`                           | uuid   | compte utilisé                                                                                                                                                                                                   |
| `type`                                 | enum   | `expense`, `income`, `transfer`, `refund`, `adjustment`                                                                                                                                                          |
| `amount_minor`                         | bigint | **signé** : négatif = sortie du compte, positif = entrée                                                                                                                                                         |
| `date`                                 | date   | date d'opération                                                                                                                                                                                                 |
| `value_date`                           | date?  | date de valeur (débit différé, import)                                                                                                                                                                           |
| `label`                                | text   | libellé                                                                                                                                                                                                          |
| `payee`                                | text?  | tiers (« Carrefour »)                                                                                                                                                                                            |
| `payment_method_id`                    | uuid?  |                                                                                                                                                                                                                  |
| `transfer_id`                          | uuid?  | identifiant commun des deux jambes d'un transfert                                                                                                                                                                |
| `refund_of_id`                         | uuid?  | transaction d'origine d'un remboursement                                                                                                                                                                         |
| `recurring_rule_id`                    | uuid?  | transaction générée par une récurrence                                                                                                                                                                           |
| `occurrence_date`                      | date?  | échéance prévue par la récurrence (clé d'idempotence)                                                                                                                                                            |
| `status`                               | enum   | `planned` (à venir), `pending`, `cleared` (pointée)                                                                                                                                                              |
| `is_exceptional`                       | bool   | exclue des moyennes / prévisions                                                                                                                                                                                 |
| `note`                                 | text?  | commentaire                                                                                                                                                                                                      |
| `external_id`, `source`, `import_hash` | text?  | dédoublonnage import / synchro ; `import_hash` = compte + empreinte SHA-256 de la ligne de relevé, unique par compte (index partiel `transaction_import_unique`, lignes supprimées comprises jusqu'à leur purge) |

### `transaction_split` — ventilation (cœur anti-double-comptage)

| Colonne               | Type   | Notes                                                                                                        |
| --------------------- | ------ | ------------------------------------------------------------------------------------------------------------ |
| `transaction_id`      | uuid   |                                                                                                              |
| `amount_minor`        | bigint | même signe que la transaction ; **Σ = montant de la transaction**                                            |
| `category_id`         | uuid?  | null pour transfert / ajustement                                                                             |
| `project_id`          | uuid?  | affectation à un budget projet                                                                               |
| `project_category_id` | uuid?  | catégorie propre au projet                                                                                   |
| `budget_line_id`      | uuid?  | **forçage** optionnel vers une ligne de budget précise (sinon rattachement automatique par catégorie + mois) |
| `note`                | text?  |                                                                                                              |

Une transaction simple a **une seule** ventilation (créée automatiquement, invisible pour l'utilisateur).

### `budget_period` — plan mensuel

`id`, `user_id`, `month` (date, 1er du mois), `expected_income_minor` (calculé ou saisi), `note`, `status` (`draft`, `active`, `closed`), `copied_from_id?`.

### `budget_group`

`id`, `user_id`, `name` (Revenus, Charges fixes, Dépenses variables, Épargne), `sort_order`.

### `budget_line` — ligne de budget / enveloppe

| Colonne                       | Notes                                                                                                         |
| ----------------------------- | ------------------------------------------------------------------------------------------------------------- |
| `budget_period_id`            | mois                                                                                                          |
| `budget_group_id`             | groupe d'affichage                                                                                            |
| `name`                        | « Courses »                                                                                                   |
| `category_id`                 | catégorie(s) suivie(s) ; extension possible via table `budget_line_category` pour suivre plusieurs catégories |
| `planned_minor`               | montant prévisionnel                                                                                          |
| `account_id?`                 | compte associé si nécessaire                                                                                  |
| `rollover`                    | `none`, `carry_remaining`, `carry_overspent` (report du reliquat)                                             |
| `color`, `note`, `sort_order` |                                                                                                               |

**Consommé** (calculé) = Σ ventilations de la catégorie sur le mois, nettes des remboursements. **Restant** = prévu + report − consommé. **% consommé** = consommé / prévu.

### `project` — projet ou enveloppe

`id`, `user_id`, `kind` (`project` : moment précis, daté ; `envelope` : réserve utilisable n'importe quand, **jamais** de `end_date` — contrainte `project_envelope_no_end`), `name`, `description`, `start_date`, `end_date?`, `status` (`planned`, `active`, `completed`, `archived`), `count_in_monthly_budget`, `color`, `icon`, `linked_account_id?` (compte d'épargne dédié, facultatif), `deleted_at?`.
Pas de budget fixe : **budget (total prévu)** = Σ `planned` des dépenses prévues non supprimées, calculé à la lecture. **Dépensé** = Σ ventilations avec `project_id` ; **restant** = prévu − dépensé ; **avancement** = dépensé / prévu.
**Suppression** (logique) : les ventilations du projet sont détachées (`project_id` et `project_category_id` à null) et restent dans soldes, budgets et statistiques ; les objectifs d'épargne liés sont détachés ; les dépenses prévues sont supprimées logiquement.
**Enveloppe** : réserve (total prévu) = Σ montants réservés + Σ `budget_line.planned` des lignes qui la visent (`budget_line.project_id`), pour les mois jusqu'au mois en cours (heure de Paris). Ses ventilations sont **exclues du consommé du budget mensuel** (`sumsByCategory({ forMonthlyBudget: true })`), car l'argent a déjà été affecté par le versement ; elles restent dans soldes et statistiques.
Migration `0010_project_kind` : ajout de `kind` (les projets existants restent `project`).
Migrations `0008_project_planned_expenses_data` (la part d'un ancien `target` non couverte par des dépenses prévues devient une dépense prévue « Budget global ») et `0009_project_drop_target` (suppression de `target`).

### `project_category` — dépense prévue

`id`, `project_id`, `name` (« Canapé », « Four »), `planned` (centimes, ≥ 0, défaut 0), `sort_order`, `deleted_at?`. Nom de table historique conservé. Une ventilation peut s'y rattacher (`transaction_split.project_category_id`) : la dépense prévue affiche alors son réel (payé, dépassé). Supprimer une dépense prévue détache ses ventilations, qui restent affectées au projet (« hors dépenses prévues »).

### `recurring_rule` — dépenses/revenus récurrents

| Colonne           | Type  | Notes                                                                                                                                                                                                                                                      |
| ----------------- | ----- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `template`        | jsonb | validé par Zod, montants en chaînes de centimes. Opération : `type` (`expense`/`income`), compte, montant, libellé, catégorie ou ventilations, moyen de paiement, projet. Transfert : `type` = `transfer`, comptes source et destination, montant, libellé |
| `rrule`           | text  | sous-ensemble RFC 5545 analysé par `packages/domain/src/recurrence.ts` : `FREQ=WEEKLY\|MONTHLY\|YEARLY`, `INTERVAL`, `BYMONTHDAY` (1..31, -1 = dernier jour ; 31 → dernier jour des mois courts), `BYDAY` (hebdo)                                          |
| `start_date`      | date  | DTSTART (une date qui ne respecte pas la règle n'est pas une occurrence) ; obligatoire, sans défaut (0005)                                                                                                                                                 |
| `next_occurrence` | date? | curseur de génération : première échéance pas encore générée ; null = terminée                                                                                                                                                                             |
| `end_date`        | date? | ≥ `start_date` (contrainte)                                                                                                                                                                                                                                |
| `auto_post`       | bool  | vrai : l'échéance est validée (`cleared`) automatiquement à sa date ; faux : proposée                                                                                                                                                                      |
| `active`          | bool  | faux = en pause                                                                                                                                                                                                                                            |
| `deleted_at`      | ts?   | suppression logique                                                                                                                                                                                                                                        |

Chaque échéance est une `transaction` au statut `planned` portant `recurring_rule_id` et `occurrence_date` (date prévue par la règle ; `date` peut être ajustée à la validation). Un transfert récurrent produit les deux jambes liées. **Index unique partiel** `(recurring_rule_id, occurrence_date)` sur les écritures générées (jambe sortante pour un transfert), **y compris supprimées logiquement** : la génération est idempotente et une échéance ignorée n'est jamais régénérée. Les échéances `planned` n'affectent ni le solde réel ni les statistiques / budgets (R6) ; elles alimentent le solde prévisionnel. Contrainte `transaction_recurring_occurrence_check` : `recurring_rule_id IS NULL OR occurrence_date IS NOT NULL` (toute écriture générée porte son échéance). Une règle dont une référence devient inutilisable (compte, catégorie, moyen de paiement, projet archivé ou supprimé) est mise en pause à la génération (`active = false`, `next_occurrence = null`). Migrations : `0004_recurring_rules`, `0005_recurring_constraints` (retrait du `DEFAULT CURRENT_DATE` de `start_date`, contrainte ci-dessus, rattrapage `occurrence_date = date` des lignes antérieures).

### `savings_goal` — objectifs d'épargne

| Colonne                       | Type         | Notes                                                                                                 |
| ----------------------------- | ------------ | ----------------------------------------------------------------------------------------------------- |
| `name`                        | text         | « Fonds d'urgence », « Voiture »                                                                      |
| `target_amount`               | bigint       | cible en centimes, > 0 (`savings_goal_target_positive`)                                               |
| `currency`                    | char(3)      | EUR                                                                                                   |
| `target_date`                 | date?        | date cible facultative (sans elle : pas d'effort mensuel, statut « sans échéance »)                   |
| `account_id`                  | uuid?        | compte qui finance l'objectif ; `ON DELETE SET NULL`                                                  |
| `manual_amount`               | bigint?      | « déjà mis de côté », saisi à la main, **seulement sans compte** (`savings_goal_manual_check`), ≥ 0   |
| `project_id`                  | uuid?        | projet financé par cet objectif (ex. « Vacances d'été ») ; `ON DELETE SET NULL`                       |
| `priority`                    | int          | ordre de remplissage (0 = servi en premier), réécrit par `goal.reorder` ; index `(user_id, priority)` |
| `color`, `icon`               | text?        | personnalisation                                                                                      |
| `archived_at`, `completed_at` | timestamptz? | archivé (masqué) ; terminé (affiché atteint) — tous deux hors répartition, réversibles                |
| `deleted_at`                  | timestamptz? | suppression logique                                                                                   |

**Progression jamais stockée** (`packages/domain/src/savings-goal.ts`, règles G1 à G8) : avec un compte, le solde réel positif du compte est réparti entre ses objectifs **actifs** par priorité (chacun reçoit au plus sa cible, le reste passe au suivant : Σ parts ≤ solde, aucun euro compté deux fois) ; sans compte, `manual_amount`. Un objectif n'est qu'une vue : il ne crée aucune écriture et n'entre ni dans les statistiques, ni dans les budgets, ni dans le patrimoine. Migration : `0006_savings_goals`.

### Tables techniques

- `audit_log` : `user_id`, `entity`, `entity_id`, `action`, `diff` (jsonb), `at` — historique des modifications (utile pour « consulter l'historique » d'un compte et pour le débogage des calculs).
- `widget_token` : `user_id` (cascade), `token_hash` (SHA-256, unique ; le jeton n'est jamais stocké), `created_at`, `expires_at`, `revoked_at`, `last_used_at` — accès en lecture seule du widget de bureau. Migration : `0012_widget_token`.
- `balance_snapshot` (optionnel, phase 3+) : solde par compte et par jour/mois pour les courbes d'évolution rapides.
- _(Futur)_ `bank_connection`, `import_batch`, `notification_rule`, `device_push_token`.

## 3. Règles de calcul clés

| Indicateur            | Formule                                                                                        |
| --------------------- | ---------------------------------------------------------------------------------------------- |
| Solde d'un compte     | `initial_balance + Σ transaction.amount` (toutes natures, y compris transferts et ajustements) |
| Patrimoine            | Σ soldes des comptes `include_in_net_worth` non archivés                                       |
| Revenus du mois       | Σ ventilations `income` du mois (hors transferts, hors ajustements)                            |
| Dépenses du mois      | − Σ ventilations `expense` + `refund` du mois (dépense nette)                                  |
| Capacité d'épargne    | Revenus − Dépenses                                                                             |
| Épargne du mois       | Σ transferts entrants nets vers comptes d'épargne                                              |
| Reste à vivre (Excel) | Revenus − charges fixes                                                                        |
| Reste à affecter      | Revenus prévus − Σ `planned` des lignes de budget                                              |
| Reste à dépenser      | Σ (restant des lignes de dépenses variables)                                                   |
| Atteint d'un objectif | part du solde du compte lié (répartition par priorité) ou montant saisi ; jamais stocké        |
| Effort mensuel        | ⌈(cible − atteint) / max(1, mois de M à l'échéance)⌉ au centime                                |

## 4. Index principaux

- `transaction (user_id, date desc)`, `transaction (account_id, date)`, `transaction (transfer_id)`
- unique partiel `transaction (recurring_rule_id, occurrence_date)` (générées ; jambe sortante des transferts), `recurring_rule (user_id)`
- `savings_goal (user_id, priority)`, `savings_goal (account_id)`
- `transaction_split (category_id)`, `transaction_split (project_id)`
- `budget_line (budget_period_id)`, unique `budget_period (user_id, month)`
- Recherche plein texte : index trigram sur `transaction.label`, `payee`.
