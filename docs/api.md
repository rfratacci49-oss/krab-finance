# Documentation API

L'API est un service Hono (`apps/api`, port 3001) qui expose :

| Route         | Rôle                                                                                          |
| ------------- | --------------------------------------------------------------------------------------------- |
| `GET /health` | Santé du service                                                                              |
| `/api/auth/*` | Better Auth : `sign-up/email`, `sign-in/email`, `sign-out`, `get-session`, `delete-user`…     |
| `/trpc/*`     | Procédures tRPC typées (sérialisation superjson : les montants `bigint` circulent sans perte) |

## Procédures tRPC

| Procédure            | Type     | Accès    | Entrée                                                | Sortie                         |
| -------------------- | -------- | -------- | ----------------------------------------------------- | ------------------------------ |
| `health`             | query    | public   | —                                                     | `{ status: "ok" }`             |
| `me`                 | query    | connecté | —                                                     | `{ id, name, email }`          |
| `account.list`       | query    | connecté | `{ includeArchived?: boolean }`                       | comptes de l'utilisateur       |
| `account.netWorth`   | query    | connecté | —                                                     | `{ total: bigint }` (centimes) |
| `account.create`     | mutation | connecté | `accountCreateInput` (montants en texte « 1 234,56 ») | compte créé                    |
| `account.update`     | mutation | connecté | `accountUpdateInput`                                  | compte modifié                 |
| `account.archive`    | mutation | connecté | `{ id }`                                              | compte archivé                 |
| `account.exportData` | query    | connecté | —                                                     | export RGPD (voir plus bas)    |
| `category.list`      | query    | connecté | —                                                     | catégories actives             |
| `category.recent`    | query    | connecté | `{ kind: "expense" \| "income", limit?: 1..20 = 6 }`  | catégories + `uses` (nombre)   |
| `transaction.get`    | query    | connecté | `{ id }`                                              | transaction détaillée, ou 404  |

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

`PAYLOAD_TOO_LARGE` (413) si le corps dépasse la taille maximale (voir « Tailles maximales »).

## Tailles maximales

- **Corps de requête** : 100 Ko au plus sur `/trpc/*` et `/api/auth/*` (middleware `bodyLimit` de Hono, appliqué avant toute lecture du corps et avant l'authentification). Au-delà : HTTP 413, `{ code: "PAYLOAD_TOO_LARGE", message }`. Doubler par une limite au proxy inverse (`client_max_body_size` pour nginx).
- **Lots tRPC** : 20 appels au plus par lot (`maxBatchSize`) ; au-delà, tout le lot est refusé (400). Côté client, `httpBatchLink` doit donc rester sous ce seuil (`maxItems`).
- **Entrées** : toutes les chaînes Zod sont bornées. Montant saisi : 32 caractères au plus, et |montant| ≤ 999 999 999,99 € (`MAX_AMOUNT_CENTS` = 99 999 999 999 centimes, texte ou `bigint`). `transaction.list` : `limit` ≤ 200, `offset` ≤ 100 000, `types` ≤ 5. Better Auth : nom ≤ 80 caractères à l'inscription et dans le profil.
- **Base de données** : `statement_timeout` de 10 s sur chaque connexion de l'API (`DB_STATEMENT_TIMEOUT_MS`, 0 = aucune limite). Une requête plus longue est annulée (erreur interne 500).

## Adresse du client

L'adresse du client sert de clé de limitation et est enregistrée dans `session.ip_address`. Elle est calculée une seule fois par l'API (`apps/api/src/client-ip.ts`) :

- **`TRUSTED_PROXIES` vide (défaut, API exposée directement)** : adresse de la connexion TCP. `X-Forwarded-For` est ignoré.
- **`TRUSTED_PROXIES` renseigné** (IP ou CIDR, séparés par des virgules) : `X-Forwarded-For` n'est lu que si la connexion TCP vient d'un de ces proxys. La chaîne est lue de droite à gauche en sautant les proxys de confiance ; la première adresse restante est le client. Les valeurs plus à gauche, fournies par le client, ne comptent pas.

L'adresse retenue est transmise à Better Auth dans l'en-tête interne `x-krab-client-ip` (`advanced.ipAddress.ipAddressHeaders`), **toujours réécrit** par l'API : une valeur envoyée par le client est supprimée. Les adresses IPv6 sont regroupées par /64 pour la limitation.

## Limitation de débit

Trois niveaux :

- **`/api/auth/*`** : limitation de Better Auth par adresse du client (voir ci-dessus) : 100 requêtes / 60 s ; 5 / 60 s sur `sign-in/email`, `sign-up/email`, `delete-user` et `change-password`.
- **Connexion par email** : 10 tentatives de connexion par adresse email / 15 min glissantes, quelle que soit l'adresse IP (freine la force brute répartie). L'email est normalisé (espaces, casse) et seule son empreinte SHA-256 est gardée en mémoire. Réponse 429 `{ code: "TOO_MANY_REQUESTS", message }` avec `Retry-After`. Revers assumé : un tiers peut bloquer la connexion d'une adresse pendant 15 min au plus.
- **`/trpc/*`** : chaque procédure appelée compte (un lot tRPC de 4 appels compte 4). Clé : l'utilisateur connecté, sinon l'adresse du client. Les appels non authentifiés sur des procédures protégées comptent aussi, sur la clé IP.

| Type d'appel          | Limite par clé                    |
| --------------------- | --------------------------------- |
| lecture               | 300 appels / 60 s glissantes      |
| mutation              | 60 appels / 60 s glissantes       |
| connexion (par email) | 10 tentatives / 15 min glissantes |

Au-delà : `TOO_MANY_REQUESTS` (HTTP 429), message « Trop de requêtes : patiente quelques instants avant de réessayer. », en-tête `Retry-After` (secondes). Les deux limitations sont **désactivées si `NODE_ENV` vaut `development` ou `test`** (actives en production, valeur par défaut).

Algorithme : fenêtre glissante approchée (compteur de la fenêtre courante + compteur de la précédente pondéré), mémoire constante par clé (`apps/api/src/rate-limit.ts`). Mémoire bornée à 50 000 clés : les clés échues sont balayées au plus une fois par fenêtre, puis la clé la moins récemment utilisée est évincée (elle repart de zéro).

**Limites connues** : stockage en mémoire du processus. Il convient à une seule instance de l'API ; avec plusieurs instances, chacune applique sa propre limite (limite effective multipliée par le nombre d'instances) et un redémarrage remet les compteurs à zéro. Derrière un proxy inverse non déclaré dans `TRUSTED_PROXIES`, tous les clients partagent l'adresse du proxy : déclarer le proxy. Pour du multi-instances : implémenter l'interface `RateLimiter` sur un stockage partagé (Redis, ou une table PostgreSQL dédiée — ce qui demanderait une migration validée par l'architecte).

## Données personnelles (RGPD)

**Export (portabilité, art. 20)** : `account.exportData` (query, connecté) renvoie toutes les données de l'utilisateur, y compris les lignes supprimées logiquement, lues dans un instantané cohérent : `{ format: "krab-finance-export", version: 1, exportedAt, amountUnit: "cents", profile, sessions, credentials, institutions, accounts, paymentMethods, categories, projects, projectCategories, recurringRules, transactions, transactionSplits, budgetGroups, budgetPeriods, budgetLines, auditLog }`. **Montants : chaînes de centimes** (`"-1234"` = -12,34 €), dates en ISO 8601 : le résultat est du JSON pur, prêt à être enregistré tel quel. Exclus (secrets) : jetons de session, empreinte du mot de passe, jetons OAuth.

**Suppression du compte (art. 17)** : `POST /api/auth/delete-user` (Better Auth, `authClient.deleteUser({ password })`), session requise, **mot de passe obligatoire** (400 sinon, 400 `INVALID_PASSWORD` s'il est faux), limité à 5 essais / 60 s. Effacement immédiat et définitif, en une seule requête SQL (`DELETE FROM "user"`) : la cascade `ON DELETE CASCADE` efface sessions, identifiants, banques, comptes, moyens de paiement, catégories, transactions et ventilations, budgets, projets, récurrences et journal d'audit. Les cookies de session sont expirés dans la réponse. Le client doit ensuite vider ses caches locaux (React Query, SecureStore).

**Durées de conservation** :

| Donnée                                                  | Conservation                                 |
| ------------------------------------------------------- | -------------------------------------------- |
| Données financières et profil                           | jusqu'à la suppression du compte             |
| Sessions (dont adresse IP et user-agent)                | jusqu'à leur expiration (30 jours glissants) |
| Jetons de vérification Better Auth                      | jusqu'à leur expiration                      |
| Transactions et lignes de budget supprimées logiquement | 30 jours après la suppression                |
| Journal d'audit (`audit_log`)                           | 12 mois                                      |
| Compteurs de limitation de débit                        | mémoire du processus, 31 min au plus         |

**Purge** : `pnpm --filter @krab/api purge` (fonction `purgeExpiredData`, `apps/api/src/services/account-data.ts`) supprime, en une transaction SQL, les sessions et jetons de vérification expirés, le journal d'audit de plus de 12 mois, et les transactions (avec leurs ventilations) et lignes de budget supprimées logiquement depuis plus de 30 jours. Sans effet sur les soldes et statistiques, qui excluent déjà ces lignes. Affiche le nombre de lignes supprimées en JSON. **Aucune tâche planifiée n'est fournie** : à lancer au moins une fois par jour (cron de l'hébergeur), avec `DATABASE_URL`.
