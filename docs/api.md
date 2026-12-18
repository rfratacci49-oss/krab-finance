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
| `category.recent`  | query    | connecté | `{ kind: "expense" \| "income", limit?: 1..20 = 6 }`  | catégories + `uses` (nombre)   |
| `transaction.get`  | query    | connecté | `{ id }`                                              | transaction détaillée, ou 404  |

Toutes les procédures ci-dessous exigent une session et filtrent par utilisateur. Montants en centimes (`bigint`).

| Procédure                                                | Type             | Rôle                                                                                                                   |
| -------------------------------------------------------- | ---------------- | ---------------------------------------------------------------------------------------------------------------------- |
| `category.create` / `update` / `archive`                 | mutation         | Catégories et sous-catégories (un seul niveau, même nature que le parent ; la nature ne change plus une fois utilisée) |
| `paymentMethod.list` / `create` / `archive`              | query / mutation | Cartes et autres moyens de paiement rattachés à un compte                                                              |
| `transaction.list`                                       | query            | Liste filtrée (compte, catégorie et sous-catégories, projet, période, texte, statut), paginée                          |
| `transaction.get`                                        | query            | Une transaction, même forme qu'un élément de `transaction.list` ; 404 si absente, supprimée ou d'un autre utilisateur  |
| `transaction.create` / `update`                          | mutation         | Dépense, revenu ou remboursement, ventilé sur 1 à 20 catégories (Σ ventilations = montant, contrôlé en base)           |
| `category.recent`                                        | query            | Catégories les plus utilisées récemment (ajout rapide mobile), calculées en SQL                                        |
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

### Détails

**Élément de transaction** (`transaction.list`, `transaction.get`) : colonnes de la transaction (dont `updatedAt`), `splits` (ventilations signées), et pour un transfert `counterpartAccountId`, `counterpartAccountName` (compte de l'autre jambe) et `transferDirection` (`"out"` si `accountId` est le compte de départ, `"in"` sinon ; `null` hors transfert).

**Transferts dans `transaction.list`** : un transfert est stocké en deux écritures liées. Avec un filtre `accountId`, on renvoie la jambe de ce compte (sortante ou entrante). **Sans filtre de compte, une seule entrée par transfert** : la jambe sortante (montant négatif, `accountId` = compte de départ, `counterpartAccountId` = compte d'arrivée). Le filtrage est fait en SQL, donc la pagination (`limit`, `hasMore`) compte une entrée par transfert et aucun montant n'est doublé. Les transferts restent exclus des revenus et dépenses.

**`transaction.update`** remplace la transaction (même entrée que `create`, plus `id`) :

- **Ventilations (règle R3)** : si `splits` est fourni, il prime. Si `categoryId`, `projectId` ou `projectCategoryId` est fourni (même `null`), la transaction devient une ventilation unique. Si aucun de ces champs n'est fourni, les ventilations existantes (catégories, projets, notes) sont conservées et le nouveau montant est réparti au prorata des anciennes avec `allocate` (plus fort reste, Σ = montant au centime). Si une part tombe à 0, l'appel échoue (`BAD_REQUEST`) : il faut alors fournir les ventilations.
- **Concurrence** : `expectedUpdatedAt` (facultatif, `Date` ou chaîne ISO 8601) est l'`updatedAt` lu par le client. S'il ne correspond plus à la valeur en base (comparaison à la milliseconde), la modification est refusée avec `CONFLICT` (409) « Cette transaction a été modifiée ailleurs, recharge-la. ». Sans ce champ, la dernière écriture l'emporte. La vérification se fait sous verrou (comptes puis ligne), deux modifications simultanées avec la même version ne peuvent pas passer toutes les deux.

**`category.recent`** : parmi les 100 dernières dépenses, revenus et remboursements non supprimés de l'utilisateur (par date puis création), compte les ventilations par catégorie de la nature demandée (catégories actives, non archivées). Tri : nombre d'utilisations décroissant, puis la plus récemment utilisée, puis l'ordre de l'utilisateur. Chaque élément est une catégorie complète plus `uses`.

Les schémas d'entrée sont dans `packages/validation`. Les clients Web et Mobile utilisent `@krab/api-client` : les types sont inférés automatiquement, aucune génération de code.

## Erreurs

`UNAUTHORIZED` (401) sans session, `NOT_FOUND` (404) si la ressource n'existe pas **ou appartient à un autre utilisateur** (on ne révèle pas son existence), `BAD_REQUEST` (400) avec le détail Zod en cas d'entrée invalide.
`TOO_MANY_REQUESTS` (429) en cas de dépassement de la limitation de débit (voir ci-dessous), `CONFLICT` (409) pour une modification concurrente de transaction.

## Limitation de débit

Deux niveaux :

- **`/api/auth/*`** : limitation de Better Auth (100 requêtes / 60 s, 5 / 60 s sur `sign-in/email` et `sign-up/email`).
- **`/trpc/*`** : chaque procédure appelée compte (un lot tRPC de 4 appels compte 4). Clé : l'utilisateur connecté, sinon l'adresse IP de la connexion TCP (l'en-tête `X-Forwarded-For` n'est pas lu, car falsifiable sans proxy de confiance). Les appels non authentifiés sur des procédures protégées comptent aussi, sur la clé IP.

| Type d'appel | Limite par clé               |
| ------------ | ---------------------------- |
| lecture      | 300 appels / 60 s glissantes |
| mutation     | 60 appels / 60 s glissantes  |

Au-delà : `TOO_MANY_REQUESTS` (HTTP 429), message « Trop de requêtes : patiente quelques instants avant de réessayer. », en-tête `Retry-After` (secondes). Les deux limitations sont **désactivées si `NODE_ENV` vaut `development` ou `test`** (actives en production, valeur par défaut).

Algorithme : fenêtre glissante approchée (compteur de la fenêtre courante + compteur de la précédente pondéré), mémoire constante par clé (`apps/api/src/rate-limit.ts`).

**Limites connues** : stockage en mémoire du processus. Il convient à une seule instance de l'API ; avec plusieurs instances, chacune applique sa propre limite (limite effective multipliée par le nombre d'instances) et un redémarrage remet les compteurs à zéro. Derrière un proxy inverse, tous les appels anonymes partagent l'adresse du proxy (sans gravité : seules `health` et les réponses 401 sont accessibles sans session). Pour du multi-instances : implémenter l'interface `RateLimiter` sur un stockage partagé (Redis, ou une table PostgreSQL dédiée — ce qui demanderait une migration validée par l'architecte).
