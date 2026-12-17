# 0004 — Montants en centimes entiers (bigint)

**Statut** : Accepté (validé par Le Krab le 17/12/2026) · **Date** : 2026-12-17

## Contexte

Les flottants binaires (`0.1 + 0.2 ≠ 0.3`) sont interdits pour les calculs financiers.

## Décision

Tous les montants sont stockés en **`bigint` de centimes** (`amount_minor`) avec une colonne `currency`. En TypeScript, type `Money` à base de `bigint` dans `packages/domain/money`. Saisie et affichage passent par un parseur / formateur `fr-FR`. Répartition d'un montant (ex. 100 € en 3) par `allocate` qui distribue les centimes restants sans perte.

## Conséquences

- ✅ Exactitude garantie, sommes toujours justes.
- ⚠️ `bigint` n'est pas sérialisable en JSON nativement : utilisation de superjson dans tRPC.
- ⚠️ Multi-devises (si un jour) : conversion explicite avec taux stocké, jamais implicite.
