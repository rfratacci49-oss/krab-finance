# Documentation API

L'API est un service Hono (`apps/api`, port 3001) qui expose :

| Route         | Rôle                                                                                          |
| ------------- | --------------------------------------------------------------------------------------------- |
| `GET /health` | Santé du service                                                                              |
| `/api/auth/*` | Better Auth : `sign-up/email`, `sign-in/email`, `sign-out`, `get-session`…                    |
| `/trpc/*`     | Procédures tRPC typées (sérialisation superjson : les montants `bigint` circulent sans perte) |

## Procédures tRPC

| Procédure          | Type     | Accès    | Entrée                                                | Sortie                         |
| ------------------ | -------- | -------- | ----------------------------------------------------- | ------------------------------ |
| `health`           | query    | public   | —                                                     | `{ status: "ok" }`             |
| `me`               | query    | connecté | —                                                     | `{ id, name, email }`          |
| `account.list`     | query    | connecté | `{ includeArchived?: boolean }`                       | comptes de l'utilisateur       |
| `account.netWorth` | query    | connecté | —                                                     | `{ total: bigint }` (centimes) |
| `account.create`   | mutation | connecté | `accountCreateInput` (montants en texte « 1 234,56 ») | compte créé                    |
| `account.update`   | mutation | connecté | `accountUpdateInput`                                  | compte modifié                 |
| `account.archive`  | mutation | connecté | `{ id }`                                              | compte archivé                 |
| `category.list`    | query    | connecté | —                                                     | catégories actives             |

Toutes les procédures ci-dessous exigent une session et filtrent par utilisateur. Montants en centimes (`bigint`).

| Procédure                                                | Type             | Rôle                                                                                                                   |
| -------------------------------------------------------- | ---------------- | ---------------------------------------------------------------------------------------------------------------------- |
| `category.create` / `update` / `archive`                 | mutation         | Catégories et sous-catégories (un seul niveau, même nature que le parent ; la nature ne change plus une fois utilisée) |
| `paymentMethod.list` / `create` / `archive`              | query / mutation | Cartes et autres moyens de paiement rattachés à un compte                                                              |
| `transaction.list`                                       | query            | Liste filtrée (compte, catégorie et sous-catégories, projet, période, texte, statut), paginée                          |
| `transaction.create` / `update`                          | mutation         | Dépense, revenu ou remboursement, ventilé sur 1 à 20 catégories (Σ ventilations = montant, contrôlé en base)           |
| `transaction.delete` / `restore`                         | mutation         | Suppression logique et annulation ; un transfert est supprimé avec ses deux jambes                                     |
| `transaction.duplicate`                                  | mutation         | Copie en statut « en attente »                                                                                         |
| `transaction.transfer`                                   | mutation         | Transfert entre deux comptes de l'utilisateur, ni dépense ni revenu                                                    |
| `transaction.adjustBalance`                              | mutation         | Ajustement vers un solde constaté, exclu des statistiques                                                              |
| `budget.get`                                             | query            | Budget d'un mois : lignes, consommé, report, synthèse (reste à vivre, reste à dépenser, hors budget)                   |
| `budget.create` / `copyFromPrevious`                     | mutation         | Créer le mois, vide ou repris du mois précédent                                                                        |
| `budget.upsertLine` / `deleteLine` / `setExpectedIncome` | mutation         | Gérer les lignes et les revenus prévus                                                                                 |
| `project.list` / `get`                                   | query            | Projets avec dépensé par catégorie de projet                                                                           |
| `project.create` / `update` / `addCategory`              | mutation         | Gérer un projet et ses catégories                                                                                      |
| `stats.month`                                            | query            | Totaux du mois, épargne, dépenses par catégorie parente                                                                |
| `stats.evolution`                                        | query            | Revenus, dépenses, épargne et patrimoine sur 1 à 36 mois                                                               |

Les schémas d'entrée sont dans `packages/validation`. Les clients Web et Mobile utilisent `@krab/api-client` : les types sont inférés automatiquement, aucune génération de code.

## Erreurs

`UNAUTHORIZED` (401) sans session, `NOT_FOUND` (404) si la ressource n'existe pas **ou appartient à un autre utilisateur** (on ne révèle pas son existence), `BAD_REQUEST` (400) avec le détail Zod en cas d'entrée invalide.
