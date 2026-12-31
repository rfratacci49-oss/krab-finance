# Documentation API

L'API est un service Hono (`apps/api`, port 3001) qui expose :

| Route                    | Rôle                                                                                          |
| ------------------------ | --------------------------------------------------------------------------------------------- |
| `GET /health`            | Santé du service                                                                              |
| `/api/auth/*`            | Better Auth : `sign-up/email`, `sign-in/email`, `sign-out`, `get-session`, `delete-user`…     |
| `GET /api/widget/budget` | Budget du mois pour un widget de bureau, avec un jeton (voir « Widget de bureau »)            |
| `/trpc/*`                | Procédures tRPC typées (sérialisation superjson : les montants `bigint` circulent sans perte) |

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
| `account.forecast`                                       | query            | Solde prévisionnel fin de mois par compte (R6)                                                                         |
| `recurring.list` / `upcoming`                            | query            | Règles récurrentes ; échéances d'un mois                                                                               |
| `recurring.sync`                                         | mutation         | Générer les échéances et valider les autoPost arrivées (à l'ouverture et au retour au premier plan)                    |
| `recurring.create` / `update` / `pause` / `resume`       | mutation         | Gérer une règle récurrente                                                                                             |
| `recurring.delete`                                       | mutation         | Suppression logique de la règle et de ses échéances non validées                                                       |
| `recurring.confirm` / `skip` / `confirmAll`              | mutation         | Valider (montant, date ajustables), ignorer, tout valider                                                              |
| `goal.list` / `get`                                      | query            | Objectifs d'épargne avec progression calculée (part du solde, reste, effort mensuel, statut, mois estimé)              |
| `goal.create` / `update` / `reorder`                     | mutation         | Gérer un objectif ; ordre de remplissage (priorités)                                                                   |
| `goal.archive` / `complete` / `delete`                   | mutation         | Archiver, marquer atteint (réversibles), supprimer (logique)                                                           |
| `goal.suggestRecurring`                                  | query            | Modèle de virement mensuel à passer tel quel à `recurring.create` (ne crée rien)                                       |
| `widgetToken.list` / `create` / `revoke`                 | query / mutation | Jetons du widget de bureau (voir « Widget de bureau »)                                                                 |

### Détails

**Élément de transaction** (`transaction.list`, `transaction.get`) : colonnes de la transaction (dont `updatedAt`), `splits` (ventilations signées), et pour un transfert `counterpartAccountId`, `counterpartAccountName` (compte de l'autre jambe) et `transferDirection` (`"out"` si `accountId` est le compte de départ, `"in"` sinon ; `null` hors transfert).

**Transferts dans `transaction.list`** : un transfert est stocké en deux écritures liées. Avec un filtre `accountId`, on renvoie la jambe de ce compte (sortante ou entrante). **Sans filtre de compte, une seule entrée par transfert** : la jambe sortante (montant négatif, `accountId` = compte de départ, `counterpartAccountId` = compte d'arrivée). Le filtrage est fait en SQL, donc la pagination (`limit`, `hasMore`) compte une entrée par transfert et aucun montant n'est doublé. Les transferts restent exclus des revenus et dépenses.

**`transaction.update`** remplace la transaction (même entrée que `create`, plus `id`) :

- **Ventilations (règle R3)** : si `splits` est fourni, il prime. Si `categoryId`, `projectId` ou `projectCategoryId` est fourni (même `null`), la transaction devient une ventilation unique. Si aucun de ces champs n'est fourni, les ventilations existantes (catégories, projets, notes) sont conservées et le nouveau montant est réparti au prorata des anciennes avec `allocate` (plus fort reste, Σ = montant au centime). Si une part tombe à 0, l'appel échoue (`BAD_REQUEST`) : il faut alors fournir les ventilations.
- **Concurrence** : `expectedUpdatedAt` (facultatif, `Date` ou chaîne ISO 8601) est l'`updatedAt` lu par le client. S'il ne correspond plus à la valeur en base (comparaison à la milliseconde), la modification est refusée avec `CONFLICT` (409) « Cette transaction a été modifiée ailleurs, recharge-la. ». Sans ce champ, la dernière écriture l'emporte. La vérification se fait sous verrou (comptes puis ligne), deux modifications simultanées avec la même version ne peuvent pas passer toutes les deux.

**`category.recent`** : parmi les 100 dernières dépenses, revenus et remboursements non supprimés de l'utilisateur (par date puis création), compte les ventilations par catégorie de la nature demandée (catégories actives, non archivées). Tri : nombre d'utilisations décroissant, puis la plus récemment utilisée, puis l'ordre de l'utilisateur. Chaque élément est une catégorie complète plus `uses`.

### Transactions récurrentes (EPIC 9)

Une **règle** (`recurring_rule`) génère des **échéances** : de vraies transactions au statut `planned`, portant `recurringRuleId` et `occurrenceDate` (échéance prévue, distincte de `date` qui peut être ajustée). Règle R6 : une échéance `planned` n'affecte ni le solde réel (`currentBalance`), ni les statistiques, ni les budgets, ni les projets ; elle compte dans le **solde prévisionnel**. Valider la passe en `cleared`.

**Génération** (`syncRecurring`, `apps/api/src/services/recurring.ts`) : pas de tâche planifiée et **aucune écriture dans les lectures** (`recurring.list`, `recurring.upcoming`, `account.forecast`, `budget.get`, `stats.month` ne génèrent ni ne valident rien). Elle est déclenchée par la mutation `recurring.sync`, que le Web et le mobile appellent **à l'ouverture et au retour au premier plan** (avant de lire), et par `recurring.create` / `update` / `resume`, `budget.create` et `budget.copyFromPrevious` (ces deux dernières jusqu'à la fin du mois concerné, pour préparer un budget au-delà de M+1). Elle crée les échéances jusqu'à la **fin du mois suivant** (ou jusqu'au mois demandé, 12 mois au plus), puis, pour les règles `autoPost`, valide celles dont la date est ≤ aujourd'hui (soldes recalculés ; jamais sur un compte archivé). Idempotente : curseur `next_occurrence` + index unique (`recurring_rule_id`, `occurrence_date`) ; sans travail à faire, deux lectures indexées et aucun verrou. Pas de génération rétroactive : la première échéance est ≥ max(date de début, aujourd'hui). « Aujourd'hui » = date à Paris.

**Verrous (anti-interblocage)** : verrou consultatif par utilisateur (`pg_advisory_xact_lock`) → règles concernées (`FOR UPDATE`, triées) → **tous les comptes concernés en une fois, triés par id** (comptes des modèles à générer + comptes des échéances autoPost arrivées ; pour `confirmAll`, comptes des deux jambes de toutes les échéances du lot) → lignes de transactions. Aucune insertion avant le verrouillage des comptes : le verrou de clé étrangère posé par un INSERT ne porte que sur un compte déjà verrouillé, dans le même ordre que le grand livre. Une échéance déplacée entre-temps vers un compte non verrouillé est laissée de côté (prochaine sync / lot) ; `recurring.confirm` renvoie alors `CONFLICT`.

**Revalidation des références** : à chaque génération ou validation automatique, le modèle est revérifié. Si un compte (l'un des deux pour un transfert), une catégorie, le moyen de paiement (archivé, supprimé ou rattaché à un autre compte) ou un projet / une catégorie de projet n'est plus utilisable, ou si la règle est illisible, la règle est **mise en pause** (`active = false`, `nextOccurrence = null`), ses échéances à venir non modifiées sont retirées (comme une pause), et `recurring.list` l'indique par `pausedReason`. La reprise est refusée (`BAD_REQUEST`) tant que la référence est inutilisable : il faut modifier la règle (`update`) puis la reprendre. Création et modification refusent aussi une catégorie archivée.

**Journal** : chaque suppression physique d'échéances à venir (`update`, `pause`, pause automatique) écrit dans `audit_log` une entrée `recurring_rule` / `drop_planned` avec `{ reason: "update" | "pause" | "auto_pause", transactionIds: [...] }` ; la pause automatique écrit aussi `auto_pause` avec `{ reason: pausedReason }`.

**Règle** (`rule`, structurée ; stockée en RFC 5545 dans `rrule`) : `{ freq: "WEEKLY" | "MONTHLY" | "YEARLY", interval?: 1..99 (défaut 1), byMonthDay?: 1..31 | -1, byDay?: ("MO".."SU")[] }`. `byMonthDay` (mensuel seulement) : un jour absent du mois tombe le dernier jour (31 → 28/29 février) ; -1 = dernier jour. `byDay` : hebdomadaire seulement. Sans ces champs : jour (et mois pour YEARLY) de `startDate`. `INTERVAL` compte depuis la période de `startDate` (semaines du lundi au dimanche). Libellé français : `describeRule` (« Tous les mois le 5 », « Toutes les 2 semaines le lundi », « Tous les mois le dernier jour »).

**Modèle** (`template`, union sur `type`) :

- opération : `{ type: "expense" | "income", accountId, amount (texte, > 0), label, payee?, categoryId?, projectId?, projectCategoryId?, splits?, paymentMethodId?, note? }` — mêmes contrôles qu'une transaction (propriété, nature de catégorie, moyen de paiement du compte, Σ ventilations = montant) ;
- transfert : `{ type: "transfer", fromAccountId, toAccountId, amount, label? (défaut « Virement interne »), note? }` — chaque échéance crée les **deux jambes liées** (même `transferId`), exclues des revenus / dépenses, comptées une fois dans l'épargne après validation.

**Procédures** (montants `bigint` en centimes via superjson ; entrées de montants en texte) :

- `recurring.sync(input?: { month?: "AAAA-MM" })` → `{ created: number, posted: number }` : `created` = échéances créées (un transfert compte pour une), `posted` = échéances autoPost validées automatiquement (idem). Horizon : fin du mois suivant, ou fin de `month` s'il est plus loin (12 mois au plus). Appel conseillé : `recurring.sync()` à l'ouverture et au retour au premier plan, puis invalider les requêtes `account.*`, `budget.*`, `stats.*`, `recurring.*`, `transaction.*` si `created + posted > 0`.
- `recurring.list()` → `RecurringRuleView[]` : `{ id, rrule, rule, description, template (montants bigint), startDate, endDate, autoPost, active, nextDate (prochaine échéance ≥ aujourd'hui, null si en pause ou terminée), pausedReason, createdAt, updatedAt }`. `pausedReason` (règle en pause seulement, sinon `null`) : `"account_unavailable" | "category_unavailable" | "payment_method_unavailable" | "project_unavailable" | "invalid_rule"`, calculé à la lecture ; `null` pour une pause volontaire dont les références sont valides.
- `recurring.create({ rule, startDate, endDate?, autoPost? = false, template })` → `RecurringRuleView`. `endDate ≥ startDate`.
- `recurring.update({ id, ...mêmes champs que create })` → `RecurringRuleView`. Remplace la règle ; supprime physiquement puis régénère les échéances **à venir** (échéance ≥ aujourd'hui) encore `planned` et **jamais modifiées** (`updatedAt = createdAt`). Les échéances validées, retouchées via `transaction.update` ou ignorées sont conservées.
- `recurring.pause({ id })` / `recurring.resume({ id })` → `RecurringRuleView`. La pause retire les échéances à venir non modifiées du prévisionnel ; la reprise repart d'aujourd'hui (pas de rattrapage de la période de pause). Reprise refusée (400) si une référence du modèle est inutilisable (message selon `pausedReason`).
- `recurring.delete({ id })` → `{ removedPlanned }` : suppression logique de la règle et de toutes ses échéances encore `planned` ; les validées restent.
- `recurring.upcoming({ month: "AAAA-MM" })` → `{ month, items, totals }`. Lecture seule : ne montre que les échéances déjà générées. Après `recurring.sync()`, c'est complet jusqu'à M+1 ; pour un mois plus lointain, le client appelle d'abord `recurring.sync({ month })`. `items` (tri par date) : `{ transactionId, ruleId, ruleDescription, date, occurrenceDate, status ("planned" | "pending" | "cleared"), overdue (planned et date passée), type, amount (signé ; transfert = jambe sortante), label, accountId, accountName, counterpartAccountId, counterpartAccountName, categoryId (1re ventilation), splitCount }`. Un transfert n'apparaît qu'une fois. `totals` : `{ plannedCount, confirmedCount, plannedIncome, plannedExpense, plannedTransfers }` (valeurs absolues, échéances encore prévues).
- `recurring.confirm({ transactionId, amount?, date? })` → `{ id, amount (signé), date, status: "cleared" }`. `transactionId` : toute transaction `planned` de l'utilisateur (pour un transfert, l'une ou l'autre jambe : les deux sont validées). Montant modifié sur une échéance ventilée : rééquilibrage au prorata (R3, `allocate`). Soldes recalculés. Erreurs : « Échéance introuvable » (404), « Cette échéance est déjà validée » (400).
- `recurring.skip({ transactionId })` → `{ id, skipped: true }` : suppression logique (les deux jambes d'un transfert) ; l'échéance n'est **jamais régénérée** (elle reste dans l'index unique). Restaurable par `transaction.restore`. Seule une échéance `planned` d'une règle peut être ignorée.
- `recurring.confirmAll({ month, upToDate? })` → `{ count }` : valide au montant prévu les échéances `planned` du mois datées ≤ `upToDate` (défaut : aujourd'hui). `count` = échéances effectivement validées (une échéance modifiée entre-temps est ignorée, sans faire échouer le lot).
- `account.forecast({ month })` → `{ month, accounts: [{ accountId, name, type, includeInNetWorth, currentBalance, plannedTotal, forecastBalance }], total: { currentBalance, plannedTotal, forecastBalance } }`. `forecastBalance = currentBalance + Σ planned datées avant la fin du mois` (échéances passées non validées comprises ; transactions `planned` saisies à la main aussi) **+ échéances pas encore générées**, calculées à la volée en lecture seule (à partir du curseur de chaque règle active, hors échéances déjà présentes ou ignorées, hors règles à référence inutilisable) : le résultat est le même avant et après `recurring.sync`. `total` : comptes inclus dans le patrimoine, non archivés. `month` : du mois courant à M+12 ; un mois passé ou plus lointain est refusé (`BAD_REQUEST`, « Prévision possible du mois courant à AAAA-MM seulement »).

**Limites** : une échéance retouchée à la main reste attachée à sa règle mais n'est plus mise à jour par `update`. Une référence archivée n'est détectée qu'à la génération ou validation automatique suivante (`recurring.sync`) ; les échéances déjà générées et passées restent proposées. **Purge** : une échéance ignorée dont l'échéance est encore à venir (`occurrence_date` ≥ aujourd'hui à Paris) et dont la règle existe toujours n'est **pas** purgée (c'est elle qui empêche sa régénération par `resume` / `update`, qui repartent d'aujourd'hui) ; elle l'est une fois l'échéance passée (la génération ne remonte jamais avant aujourd'hui) ou la règle supprimée.

### Objectifs d'épargne

Un **objectif** (`savings_goal`) est une **vue** : il ne crée, ne modifie ni ne déplace aucune écriture, et ne change ni les soldes, ni les statistiques, ni les budgets. Sa progression est **calculée à chaque lecture** (`computeGoals`, `packages/domain/src/savings-goal.ts`), jamais stockée. Règles G1 à G8 : `docs/specs/fonctionnelles.md`.

**Source de la progression (une seule)** : soit un **compte lié** (`accountId`), soit un **montant saisi** (`manualAmount`, « déjà mis de côté », sans compte). Les deux ensemble sont refusés (`BAD_REQUEST`, contrainte `savings_goal_manual_check` en base). Avec un compte lié, le **solde réel** du compte (positif, hors échéances `planned`) est réparti entre ses objectifs **actifs** par ordre de `priority` : le premier reçoit jusqu'à sa cible, le reste passe au suivant. Σ des parts ≤ solde : un euro n'est jamais attribué à deux objectifs. Les objectifs terminés ou archivés ne prennent pas part au partage.

**Élément `GoalView`** (`goal.list`, `goal.get`, et réponse des mutations sauf `delete` / `reorder`) : colonnes de la table (`id, name, targetAmount, currency, targetDate, accountId, manualAmount, projectId, priority, color, icon, archivedAt, completedAt, createdAt, updatedAt, deletedAt`) plus :

- `accountName`, `projectName` (ou `null`) ;
- `state` : `"active" | "completed" | "archived"` (archivé l'emporte sur terminé) ;
- `source` : `"account" | "manual"` ;
- `saved` (montant atteint : part du solde ou montant saisi ; terminé = cible, archivé = 0), `remaining` (≥ 0), `progressBp` (points de base, 10 000 = 100 % ; peut dépasser 10 000 pour un montant saisi supérieur à la cible) ;
- `monthlyEffort` : `ceil((cible − atteint) / mois restants)` au centime supérieur ; mois restants = mois entre le mois courant et celui de la date cible, au moins 1 (le versement du mois courant est supposé dans le solde) ; `null` sans date cible ou si l'objectif n'est pas actif, `0n` s'il est atteint ;
- `status` : `"reached" | "ahead" | "behind" | "no_deadline" | "archived"` — en avance si atteint × durée ≥ cible × temps écoulé (progression linéaire de la date de création, à Paris, à la date cible ; calcul entier) ; en retard sinon ou si la date cible est passée ;
- `estimatedMonth` (`"AAAA-MM"` ou `null`) : mois où le solde du compte couvrira la cible de cet objectif **et celles des objectifs prioritaires**, au rythme de l'épargne moyenne des 3 derniers mois complets (transferts nets réels reçus par le compte). `null` : montant saisi, compte indisponible, épargne ≤ 0, déjà atteint, ou plus de 100 ans ;
- `averageMonthlySavings` : cette épargne moyenne (arrondi bancaire), `null` sans compte ;
- `forecastSaved` : même répartition appliquée au **solde prévisionnel fin du mois courant** (`account.forecast`, R6) ; `null` sans compte ;
- `accountUnavailable` : compte lié archivé ou supprimé → `saved = 0`, plus de prévision ni d'estimation ; choisir un autre compte (`update`).

**Procédures** :

- `goal.list(input?: { includeArchived?: boolean = false })` → `{ goals: GoalView[], accounts: [{ accountId, name, balance, allocated, unallocated }] }`. `goals` trié par `priority` puis création ; terminés inclus, archivés seulement avec `includeArchived`. `accounts` : comptes liés utilisables ayant au moins un objectif actif ; `unallocated = max(solde, 0) − allocated` (non affecté).
- `goal.get({ id })` → `GoalView` (archivé compris) ; 404 si absent, supprimé ou d'un autre utilisateur.
- `goal.create({ name, targetAmount, targetDate?, accountId?, manualAmount?, projectId?, color?, icon? })` → `GoalView`. Montants en texte (« 4 000 ») ou `bigint` ; `targetAmount > 0`, `manualAmount ≥ 0`. `targetDate` passée refusée (400). Compte (non archivé) et projet vérifiés (404 sinon). Placé en dernière priorité.
- `goal.update({ id, ...champs de create, tous facultatifs })` → `GoalView`. `accountId` non nul efface `manualAmount` ; `accountId: null` détache le compte. Ajouter un montant saisi à un objectif lié à un compte : 400. Une nouvelle `targetDate` passée est refusée.
- `goal.reorder({ ids: uuid[] })` → même forme que `goal.list({ includeArchived: true })`. `ids` (du premier servi au dernier, sans doublon) passent en tête ; les autres suivent dans leur ordre actuel ; priorités réécrites de 0 à n − 1 sous verrou. Un identifiant inconnu → 404.
- `goal.archive({ id, archived? = true })`, `goal.complete({ id, completed? = true })` → `GoalView`. `false` annule.
- `goal.delete({ id })` → `{ id, deleted: true }` (suppression logique).
- `goal.suggestRecurring({ id, fromAccountId? })` → `{ rule: { freq: "MONTHLY", interval: 1, byMonthDay: 1 }, startDate: "<1er du mois suivant>", endDate: targetDate, autoPost: false, template: { type: "transfer", fromAccountId, toAccountId: accountId, amount: monthlyEffort (bigint), label: "Épargne : <nom>" } }` : à passer tel quel à `recurring.create` (le client peut l'ajuster). Nombre de versements = mois restants, donc Σ ≥ reste. Compte débité par défaut : compte par défaut, sinon premier compte courant actif (≠ compte de l'objectif). 400 si : objectif non actif, sans compte utilisable, sans date cible, déjà atteint, échéance dans le mois courant (« fais plutôt un virement ponctuel »), comptes identiques ou aucun compte à débiter.

**Limites** : un compte de n'importe quel type peut être lié (en pratique un livret). Un montant saisi est déclaratif : il n'entre ni dans les soldes ni dans le patrimoine ; si l'argent est sur un compte suivi, lier ce compte plutôt. Les efforts mensuels de plusieurs objectifs d'un même compte s'additionnent.

### Import de relevés CSV

Règles I1 à I8 : `docs/specs/fonctionnelles.md`. Le client lit le fichier (`@krab/domain`, `bank-import.ts`) et n'envoie que des lignes normalisées, libellés masqués ; `key` = SHA-256 hexadécimal de `importKeys(…)`.

- `bankImport.preview({ accountId, rows: [{ key, date, amount, label }] })` (mutation, 2 000 lignes au plus, corps jusqu'à 1 Mo) → par ligne `{ key, status: "new" | "imported" | "planned" | "duplicate", match, suggestedKind, suggestedCategoryId, suggestedCounterpartAccountId }`.
- `bankImport.commit({ accountId, rows: [{ key, date, amount, label, kind, categoryId?, counterpartAccountId?, plannedId? }] })` (200 lignes au plus, une transaction SQL) → `{ created, confirmed, skipped, conflicts }`. Idempotent ; `conflicts` = clés dont l'échéance n'est plus à valider (rien créé pour elles).

### Export Excel / CSV (route Hono, hors tRPC)

`GET /export/operations?format=xlsx|csv&from=AAAA-MM-JJ&to=AAAA-MM-JJ[&accountId=<uuid>]`, session par cookie, appelé par `fetch(…, { credentials: "include" })`. Règles X1 à X6 : `docs/specs/fonctionnelles.md`. Fichier construit à la demande, jamais stocké (ADR 0010).

- **200** : fichier en pièce jointe (`Content-Disposition: attachment; filename="krab-finance-operations-<from>-au-<to>.<ext>"`, `Cache-Control: no-store`). XLSX : onglets « Opérations », « Synthèse mensuelle » (omise avec `accountId`), « Comptes ». CSV : les opérations seules, format français (`;`, virgule décimale, JJ/MM/AAAA, UTF-8 avec BOM, CRLF).
- **400** paramètres invalides (format, dates, `from > to`, plus de 10 ans) ; **401** sans session ; **403** requête de navigation (`Sec-Fetch-Mode: navigate`, lien ou formulaire d'un site tiers) ; **404** compte inconnu ou d'un autre utilisateur ; **413** plus de 50 000 lignes (réduire la période) ; **429** limite de débit ; **503** déjà 2 exports en cours sur l'instance (`Retry-After: 5`).
- Corps d'erreur JSON `{ code, message }`, message en français affichable tel quel.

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

## Widget de bureau

`GET /api/widget/budget`, en-tête `Authorization: Bearer <jeton>`. Réponse : `{ leftToSpend, planned, currency }`, montants en chaînes de centimes. `leftToSpend` et `planned` sont le reste à dépenser et le budget disponible des postes variables du mois en cours (`summary.leftToSpend` et `summary.variablePlanned` de `budget.get`) ; `null` si aucun budget n'existe ce mois-ci. Aucune écriture sur les données financières.

| Statut | Corps                           | Cas                                                                             |
| ------ | ------------------------------- | ------------------------------------------------------------------------------- |
| 200    | montants                        | jeton valide                                                                    |
| 401    | `{ code: "UNAUTHORIZED" }`      | jeton absent, faux ou révoqué ; un jeton dans l'URL ou une session sont ignorés |
| 401    | `{ code: "TOKEN_EXPIRED" }`     | jeton expiré : en créer un autre                                                |
| 429    | `{ code: "TOO_MANY_REQUESTS" }` | plus de 30 lectures par minute, par adresse puis par jeton (`Retry-After`)      |

Toutes les réponses portent `Cache-Control: no-store`. Le jeton (`kfw_` et 32 octets aléatoires) n'ouvre aucune autre route.

Gestion depuis une session (page Sécurité) : `widgetToken.create` renvoie le jeton en clair une seule fois ; `widgetToken.list` montre les jetons actifs (création, expiration, dernière utilisation à 5 minutes près) ; `widgetToken.revoke({ id })` prend effet aussitôt. 5 jetons actifs au plus, 180 jours de validité.

## Données personnelles (RGPD)

**Export (portabilité, art. 20)** : `account.exportData` (query, connecté) renvoie toutes les données de l'utilisateur, y compris les lignes supprimées logiquement, lues dans un instantané cohérent : `{ format: "krab-finance-export", version: 1, exportedAt, amountUnit: "cents", profile, sessions, credentials, institutions, accounts, paymentMethods, categories, projects, projectCategories, recurringRules, savingsGoals, transactions, transactionSplits, budgetGroups, budgetPeriods, budgetLines, auditLog, widgetTokens }`. **Montants : chaînes de centimes** (`"-1234"` = -12,34 €), dates en ISO 8601 : le résultat est du JSON pur, prêt à être enregistré tel quel. Exclus (secrets) : jetons de session, empreintes des jetons de widget, empreinte du mot de passe, jetons OAuth.

**Suppression du compte (art. 17)** : `POST /api/auth/delete-user` (Better Auth, `authClient.deleteUser({ password })`), session requise, **mot de passe obligatoire** (400 sinon, 400 `INVALID_PASSWORD` s'il est faux), limité à 5 essais / 60 s. Effacement immédiat et définitif, en une seule requête SQL (`DELETE FROM "user"`) : la cascade `ON DELETE CASCADE` efface sessions, identifiants, banques, comptes, moyens de paiement, catégories, transactions et ventilations, budgets, projets, récurrences, objectifs d'épargne, jetons de widget et journal d'audit. Les cookies de session sont expirés dans la réponse. Le client doit ensuite vider ses caches locaux (React Query, SecureStore).

**Durées de conservation** :

| Donnée                                                     | Conservation                                 |
| ---------------------------------------------------------- | -------------------------------------------- |
| Données financières et profil                              | jusqu'à la suppression du compte             |
| Sessions (dont adresse IP et user-agent)                   | jusqu'à leur expiration (30 jours glissants) |
| Jetons de vérification Better Auth                         | jusqu'à leur expiration                      |
| Transactions et lignes de budget supprimées logiquement    | 30 jours après la suppression                |
| Journal d'audit (`audit_log`)                              | 12 mois                                      |
| Jetons de widget expirés ou révoqués (empreinte seulement) | 30 jours après                               |
| Compteurs de limitation de débit                           | mémoire du processus, 31 min au plus         |

**Purge** : `pnpm --filter @krab/api purge` (fonction `purgeExpiredData`, `apps/api/src/services/account-data.ts`) supprime, en une transaction SQL, les sessions et jetons de vérification expirés, le journal d'audit de plus de 12 mois, et les transactions (avec leurs ventilations) et lignes de budget supprimées logiquement depuis plus de 30 jours, ainsi que les jetons de widget expirés ou révoqués depuis plus de 30 jours — sauf les échéances récurrentes ignorées encore à venir d'une règle existante (voir « Transactions récurrentes », Limites). Sans effet sur les soldes et statistiques, qui excluent déjà ces lignes. Affiche le nombre de lignes supprimées en JSON. **Aucune tâche planifiée n'est fournie** : à lancer au moins une fois par jour (cron de l'hébergeur), avec `DATABASE_URL`.
