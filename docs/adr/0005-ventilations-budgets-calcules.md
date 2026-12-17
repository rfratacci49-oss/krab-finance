# 0005 — Transactions à ventilations, budgets calculés

**Statut** : Accepté (validé par Le Krab le 17/12/2026) · **Date** : 2026-12-17

## Contexte

Une dépense peut concerner un budget mensuel, un budget projet, ou les deux, voire plusieurs catégories (ticket de supermarché). Elle ne doit jamais être comptée deux fois. Les transferts internes ne sont ni des revenus ni des dépenses.

## Décision

- Une **transaction** (`transaction`) porte le montant total, le compte, la date. Elle est décomposée en **ventilations** (`transaction_split`) : chaque ventilation a un montant, une catégorie et, optionnellement, un projet (`project_id`, `project_category_id`).
- Invariant : **Σ ventilations = montant de la transaction** (vérifié dans le service et par trigger différé).
- Les statistiques globales (revenus, dépenses, catégories) somment **les ventilations**, une seule fois chacune.
- Un **budget mensuel** consomme les ventilations dont la catégorie et la date correspondent ; un **budget projet** consomme celles qui portent son `project_id`. Une même ventilation peut ainsi alimenter les deux vues **sans être dupliquée dans les totaux**.
- Le consommé d'un budget est **calculé**, jamais stocké.
- Un **transfert** = deux transactions de type `transfer` reliées par `transfer_id` ; exclues des revenus/dépenses ; un transfert vers un compte d'épargne alimente l'indicateur « Épargne ».
- Une correction manuelle de solde crée une transaction `adjustment`, exclue des statistiques.
- Un **remboursement** est une transaction positive de type `refund` ventilée sur la catégorie d'origine : il réduit la dépense nette de cette catégorie.

## Conséquences

- ✅ Pas de double comptage par construction ; modification/suppression recalcule tout.
- ✅ Compatible avec l'import bancaire (une ligne bancaire = une transaction, ventilée ensuite).
- ⚠️ Requêtes d'agrégation un peu plus riches ; index sur (`user_id`, `date`, `category_id`).
