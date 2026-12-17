# Documentation API

L'API est un service Hono (`apps/api`, port 3001) qui expose :

| Route         | Rôle                                                                                          |
| ------------- | --------------------------------------------------------------------------------------------- |
| `GET /health` | Santé du service                                                                              |
| `/api/auth/*` | Better Auth : `sign-up/email`, `sign-in/email`, `sign-out`, `get-session`…                    |
| `/trpc/*`     | Procédures tRPC typées (sérialisation superjson : les montants `bigint` circulent sans perte) |

## Procédures tRPC (phase 2)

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

Les schémas d'entrée sont dans `packages/validation`. Les clients Web et Mobile utilisent `@krab/api-client` : les types sont inférés automatiquement, aucune génération de code.

## Erreurs

`UNAUTHORIZED` (401) sans session, `NOT_FOUND` (404) si la ressource n'existe pas **ou appartient à un autre utilisateur** (on ne révèle pas son existence), `BAD_REQUEST` (400) avec le détail Zod en cas d'entrée invalide.
