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

| Colonne                                | Type   | Notes                                                    |
| -------------------------------------- | ------ | -------------------------------------------------------- |
| `account_id`                           | uuid   | compte utilisé                                           |
| `type`                                 | enum   | `expense`, `income`, `transfer`, `refund`, `adjustment`  |
| `amount_minor`                         | bigint | **signé** : négatif = sortie du compte, positif = entrée |
| `date`                                 | date   | date d'opération                                         |
| `value_date`                           | date?  | date de valeur (débit différé, import)                   |
| `label`                                | text   | libellé                                                  |
| `payee`                                | text?  | tiers (« Carrefour »)                                    |
| `payment_method_id`                    | uuid?  |                                                          |
| `transfer_id`                          | uuid?  | identifiant commun des deux jambes d'un transfert        |
| `refund_of_id`                         | uuid?  | transaction d'origine d'un remboursement                 |
| `recurring_rule_id`                    | uuid?  | transaction générée par une récurrence                   |
| `status`                               | enum   | `planned` (à venir), `pending`, `cleared` (pointée)      |
| `is_exceptional`                       | bool   | exclue des moyennes / prévisions                         |
| `note`                                 | text?  | commentaire                                              |
| `external_id`, `source`, `import_hash` | text?  | dédoublonnage import / synchro                           |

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

### `project` — budget éphémère

`id`, `user_id`, `name`, `description`, `target_minor`, `start_date`, `end_date?`, `status` (`planned`, `active`, `completed`, `archived`), `color`, `icon`, `linked_account_id?` (compte d'épargne dédié, facultatif).
**Dépensé** = Σ ventilations avec `project_id` ; **restant** = cible − dépensé ; **avancement** = dépensé / cible.

### `project_category`

`id`, `project_id`, `name` (« Billets d'avion », « Hébergement »), `planned_minor?`, `sort_order`.

### `recurring_rule` — dépenses/revenus récurrents

`id`, `user_id`, `template` (jsonb : compte, montant, libellé, ventilations), `rrule` (RFC 5545, ex. mensuel le 5), `next_occurrence`, `end_date?`, `auto_post` (créer automatiquement ou proposer), `active`.

### Tables techniques

- `audit_log` : `user_id`, `entity`, `entity_id`, `action`, `diff` (jsonb), `at` — historique des modifications (utile pour « consulter l'historique » d'un compte et pour le débogage des calculs).
- `balance_snapshot` (optionnel, phase 3+) : solde par compte et par jour/mois pour les courbes d'évolution rapides.
- _(Futur)_ `bank_connection`, `import_batch`, `notification_rule`, `device_push_token`, `savings_goal`.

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

## 4. Index principaux

- `transaction (user_id, date desc)`, `transaction (account_id, date)`, `transaction (transfer_id)`
- `transaction_split (category_id)`, `transaction_split (project_id)`
- `budget_line (budget_period_id)`, unique `budget_period (user_id, month)`
- Recherche plein texte : index trigram sur `transaction.label`, `payee`.
