# Audit de sécurité avant mise en production — 18/12/2026

Auteur : security-auditor. Périmètre : `apps/api`, `apps/web`, `apps/mobile`, `packages/validation`, `packages/db`, configuration, CI et dépendances, branche `claude/project-thread-1m7ot6` (commit `bd1d5f9`). Audit en lecture seule (aucun fichier de code modifié, aucun test intrusif).

## En bref (pour un non-spécialiste)

L'application est **globalement bien construite** : chaque utilisateur ne voit que ses propres données (vérifié procédure par procédure), les mots de passe sont correctement protégés, les cookies de session sont bien configurés et le site web dispose d'une politique de sécurité du contenu (CSP) moderne.

Il reste **un point bloquant** et **trois points importants** à traiter avant d'ouvrir l'application au public :

1. 🔴 **La protection contre les essais de mots de passe en rafale ne fonctionne pas comme prévu.** Selon la façon dont le serveur est installé, un attaquant peut soit la contourner complètement (en changeant un en-tête à chaque essai), soit, au contraire, bloquer la connexion de **tous** les utilisateurs en quelques requêtes.
2. 🟠 **Aucune taille maximale pour les requêtes envoyées à l'API.** Un attaquant, même sans compte, peut envoyer des requêtes énormes et ralentir ou faire tomber le serveur.
3. 🟠 **On peut savoir si une adresse email a un compte**, en appelant directement l'API d'inscription (l'écran masque bien l'information, mais pas le serveur). Aucune vérification d'email n'est faite.
4. 🟠 **RGPD : un utilisateur ne peut ni supprimer son compte, ni exporter ses données**, et aucune durée de conservation n'est appliquée aux adresses IP, sessions et journaux.

Les dépendances signalées par `pnpm audit` (3 vulnérabilités modérées) **ne sont pas exploitables en production** : ce sont des outils de développement et de compilation.

Échelle utilisée : 🔴 critique · 🟠 élevé · 🟡 faible · ℹ️ info.

## Synthèse des constats

| #   | Gravité | Constat                                                                                                               | Avant production |
| --- | ------- | --------------------------------------------------------------------------------------------------------------------- | ---------------- |
| C1  | 🔴      | Limitation de débit de connexion/inscription contournable ou bloquante pour tous (IP)                                 | **oui**          |
| E1  | 🟠      | Pas de taille maximale de corps de requête sur l'API (DoS sans authentification)                                      | **oui**          |
| E2  | 🟠      | Énumération des emails par l'API d'inscription ; pas de vérification d'email                                          | **oui**          |
| E3  | 🟠      | RGPD : ni suppression de compte, ni export, ni durée de conservation                                                  | **oui** (public) |
| F1  | 🟡      | Limiteur tRPC en mémoire : croissance non bornée, balayage O(n), IPv6 non agrégé                                      | non              |
| F2  | 🟡      | Montants sans borne supérieure, texte de montant sans longueur maximale, `offset` libre                               | non (conseillé)  |
| F3  | 🟡      | `transaction.update` verrouille un compte avant d'avoir vérifié qu'il appartient à l'utilisateur                      | non              |
| F4  | 🟡      | Actions GitHub non épinglées par SHA ; `persist-credentials` par défaut                                               | non (conseillé)  |
| F5  | 🟡      | Base de données : pas de TLS imposé, pas de `statement_timeout`, compte unique propriétaire                           | oui (config)     |
| F6  | 🟡      | Aucun journal d'événements de sécurité (connexions échouées, révocations, 429)                                        | non (conseillé)  |
| F7  | 🟡      | CSP : bascule `CSP_REPORT_ONLY` sans garde-fou, pas de `report-to`, `style-src-attr 'unsafe-inline'`                  | non              |
| F8  | 🟡      | Web et mobile : URL de l'API retombe silencieusement sur `http://localhost`                                           | non (conseillé)  |
| F9  | 🟡      | Politique d'authentification : session glissante de 30 jours, pas de 2FA, pas de contrôle des mots de passe compromis | non              |
| F10 | 🟡      | Jetons bruts des autres sessions exposés au JavaScript de l'écran `/securite`                                         | non              |
| I1  | ℹ️      | Dépendances : 3 vulnérabilités modérées, non atteignables en production                                               | non              |
| I2  | ℹ️      | Limiteur tRPC mono-instance, clé IP partagée derrière un proxy inverse                                                | non              |
| I3  | ℹ️      | Verrou biométrique mobile purement visuel (jeton non protégé par la biométrie)                                        | non              |
| I4  | ℹ️      | L'API se lance en production via `tsx` (dépendance de développement)                                                  | non              |
| I5  | ℹ️      | Pas de récupération de mot de passe (aucun envoi d'email)                                                             | non              |

---

## 🔴 C1 — Limitation de débit Better Auth fondée sur une adresse IP falsifiable

**Fichiers** : `apps/api/src/auth.ts:30-42` (bloc `rateLimit`, aucun réglage `advanced.ipAddress`) ; comportement de `node_modules/@better-auth/core/dist/utils/ip.mjs:188-233` et `node_modules/better-auth/dist/api/rate-limiter/index.mjs:236-248`.

**Constat** : Better Auth 1.7.30 identifie le client **uniquement** par l'en-tête `X-Forwarded-For` (valeur par défaut `ipAddressHeaders = ["x-forwarded-for"]`). Il n'utilise jamais l'adresse de la connexion TCP. Sans `trustedProxies`, il accepte l'en-tête s'il ne contient qu'une seule adresse. S'il ne trouve aucune adresse, il range la requête dans un **compteur unique partagé** `no-trusted-ip|<chemin>` (il l'annonce par un avertissement au démarrage).

**Risque concret** (règle de 5 essais / 60 s sur `/sign-in/email` et `/sign-up/email`) :

- **API exposée directement** (cas actuel : port 3001, aucun proxy documenté) :
  - un attaquant envoie `X-Forwarded-For: 203.0.113.<n>` différent à chaque essai : **chaque essai a son propre compteur, la limite ne s'applique jamais** → bourrage d'identifiants (listes de mots de passe divulgués) et force brute sans limite, avec en plus un coût CPU scrypt par essai ;
  - les vrais utilisateurs n'envoient pas cet en-tête : **ils partagent tous un même compteur**. Cinq requêtes de connexion par minute, venant de n'importe qui, suffisent à **bloquer la connexion et l'inscription de tous les utilisateurs** (déni de service trivial).
- **Derrière un proxy qui ajoute l'adresse** (`proxy_add_x_forwarded_for` de nginx) : si un client envoie déjà un en-tête, la valeur contient deux adresses et part dans le compteur partagé. Risque moindre, mais configuration fragile.
- Effet secondaire : l'adresse IP enregistrée dans `session.ip_address` (affichée sur `/securite`) est falsifiable de la même façon.

**Correction proposée** :

1. Décider de l'architecture de production (proxy inverse ou plateforme qui fournit l'adresse du client) et l'écrire dans `docs/architecture.md`.
2. Dans `createAuth`, ajouter :
   ```ts
   advanced: {
     ipAddress: {
       ipAddressHeaders: ["x-forwarded-for"], // ou l'en-tête de la plateforme (ex. "cf-connecting-ip")
       trustedProxies: env.TRUSTED_PROXIES,   // CIDR du proxy, nouvelle variable validée dans env.ts et documentée dans .env.example
     },
     ...
   }
   ```
   Sans proxy : faire écrire par Hono un en-tête interne (par exemple `x-krab-client-ip`) à partir de `getConnInfo` **après avoir supprimé tout en-tête entrant du même nom**, et le déclarer dans `ipAddressHeaders`.
3. En complément, ajouter une limite **par email** (`customRules` sous forme de fonction, ou compteur maison) sur `sign-in/email`, pour freiner la force brute répartie sur plusieurs adresses.
4. Ajouter un test d'intégration : en production, 6 requêtes de connexion avec des `X-Forwarded-For` différents depuis une même connexion → la 6e renvoie 429 ; un second client n'est pas bloqué.

**À faire avant production : oui.**

---

## 🟠 E1 — Aucune taille maximale de corps de requête sur l'API

**Fichiers** : `apps/api/src/app.ts:34-69` (aucun middleware `bodyLimit`, pas de `maxBatchSize` tRPC) ; `apps/api/src/index.ts:12` (serveur `@hono/node-server` sans limite) ; `packages/validation/src/index.ts:13` (`moneyInput` : `z.string()` / `z.bigint()` sans borne).

**Constat** : ni Hono, ni `@hono/node-server`, ni l'adaptateur tRPC n'imposent de taille maximale par défaut. Le corps d'un appel `/trpc` est lu et analysé (JSON puis superjson) **avant** l'authentification et avant la limitation de débit, qui s'appliquent procédure par procédure. Idem pour `/api/auth/*` (le champ `name` de l'inscription n'a pas de longueur maximale).

**Risque concret** : un attaquant **sans compte** envoie des requêtes de plusieurs centaines de Mo : saturation mémoire et CPU du processus Node (mono-thread), donc indisponibilité pour tous. Exemple mesuré : la conversion d'un « montant » de 4 millions de chiffres en `BigInt` prend environ 0,35 s de CPU ; un lot tRPC sans `maxBatchSize` multiplie les appels.

**Correction proposée** :

- `import { bodyLimit } from "hono/body-limit"` : par exemple 64 Ko sur `/api/auth/*` et 256 Ko sur `/trpc/*`, avec une réponse 413 en français ;
- `trpcServer({ …, maxBatchSize: 20 })` ;
- borner `moneyInput` : `z.string().max(32)`, et une valeur absolue maximale (voir F2) ;
- doubler par une limite au proxy inverse (`client_max_body_size` côté nginx).

**À faire avant production : oui.**

---

## 🟠 E2 — Énumération des emails à l'inscription ; pas de vérification d'email

**Fichiers** : `apps/api/src/auth.ts:21-25` (`emailAndPassword` sans `requireEmailVerification` ni `autoSignIn: false`) ; `node_modules/better-auth/dist/api/routes/sign-up.mjs:155,193-210` ; masquage côté écran seulement dans `apps/web/src/app/(auth)/auth-form.tsx:24-29`.

**Constat** : la revue de phase 2 a remplacé le message d'erreur **à l'écran**. Mais l'API renvoie toujours `422 USER_ALREADY_EXISTS_USE_ANOTHER_EMAIL` quand l'adresse existe. Better Auth ne renvoie une réponse générique que si `requireEmailVerification` est activé ou si `autoSignIn` vaut `false`. La connexion, elle, est saine : même message et même temps de réponse (hachage factice) que le compte existe ou non.

**Risque concret** : n'importe qui peut savoir si une personne utilise une application de gestion de budget, ce qui est déjà une donnée personnelle. Cela permet aussi de cibler le bourrage d'identifiants (aggravé par C1). Sans vérification d'email, on peut aussi créer un compte au nom de l'adresse d'un tiers.

**Correction proposée** : brancher un envoi d'email (fournisseur hébergé dans l'UE), puis `requireEmailVerification: true` et `emailVerification.sendOnSignUp: true`. L'inscription renvoie alors une réponse identique dans tous les cas, et `onExistingUserSignUp` peut prévenir le titulaire par email. À défaut, en solution transitoire : `autoSignIn: false` (réponse générique), avec une étape de connexion après l'inscription. Ajouter un test : deux inscriptions avec la même adresse produisent un statut et un corps identiques.

**À faire avant production : oui** (avant toute ouverture à d'autres personnes que le propriétaire).

---

## 🟠 E3 — RGPD : suppression de compte, portabilité, durée de conservation

**Fichiers** : `apps/api/src/auth.ts:7-53` (`user.deleteUser` non activé, aucune procédure d'export) ; `packages/db/src/schema/auth.ts:21-36` (sessions : `ip_address`, `user_agent`) ; `packages/db/src/schema/finance.ts:324-336` (`audit_log`, avec montants dans `diff`) ; `packages/db/src/schema/columns.ts:27` (suppression logique `deletedAt`, jamais purgée) ; `packages/db/migrations/0000_init.sql:290,295` (clés étrangères `ON DELETE RESTRICT`).

**Constat** :

- **Droit à l'effacement (art. 17)** : aucun moyen de supprimer son compte, ni dans l'interface ni dans l'API (`/delete-user` de Better Auth est désactivé par défaut).
- **Effacement en base potentiellement bloqué** : `user → account / transaction` sont en `ON DELETE CASCADE`, mais `transaction.account_id → account` et `transaction_split.category_id → category` sont en `RESTRICT`. Or PostgreSQL vérifie `RESTRICT` immédiatement, pendant la cascade. Un `DELETE FROM "user"` risque donc d'échouer selon l'ordre de la cascade. **Non vérifié dynamiquement** : je n'ai pas exécuté de suppression, même annulée. À couvrir par un test d'intégration.
- **Portabilité (art. 20)** : aucun export (CSV/JSON).
- **Conservation** : adresse IP et user-agent conservés pour chaque session. Les sessions expirées ne sont jamais purgées (Better Auth ne les efface que lorsqu'il les rencontre). `audit_log` et les transactions supprimées logiquement sont conservés indéfiniment.
- Pas de politique de confidentialité ni de mentions légales dans l'application.

**Risque concret** : non-conformité RGPD dès qu'un tiers s'inscrit (sanction CNIL, réclamation), et conservation de données personnelles sans limite.

**Correction proposée** :

1. Procédure « supprimer mon compte » : re-saisie du mot de passe, puis Better Auth `user.deleteUser.enabled: true` avec un `beforeDelete` qui supprime explicitement, dans une seule transaction SQL, les ventilations, transactions, lignes de budget, moyens de paiement, comptes, catégories, projets et `audit_log`, dans cet ordre (ou passer ces clés en `NO ACTION`, ce qui demande une migration validée par software-architect). Test d'intégration obligatoire.
2. Export JSON/CSV de toutes les données de l'utilisateur.
3. Tâche planifiée : purge des sessions expirées depuis plus de 30 jours, des transactions supprimées depuis plus de 90 jours et de `audit_log` au-delà d'une durée à arbitrer (par exemple 1 an). Envisager de tronquer l'IP (/24 en IPv4, /64 en IPv6).
4. Rédiger la politique de confidentialité (données, finalités, durées, hébergeur, droits) et l'ajouter dans `docs/questions-arbitrage.md` pour arbitrage du propriétaire.

**À faire avant production : oui** si l'application est ouverte à d'autres personnes que le propriétaire ; sinon avant cette ouverture.

---

## 🟡 Points faibles

### F1 — Limiteur tRPC en mémoire : croissance et coût du balayage

`apps/api/src/rate-limit.ts:50-64,74-78` ; clé dans `apps/api/src/trpc.ts:58`.

- Au-delà de 10 000 clés, **chaque nouvelle clé** déclenche un parcours complet de la table (`sweep`), qui ne supprime rien si toutes les clés sont récentes. Un attaquant en IPv6 (2^64 adresses par /64), qui appelle l'API directement, fait grossir la table sans limite et rend chaque requête de plus en plus coûteuse.
- Les adresses IPv6 ne sont pas regroupées par /64, ce qui permet de contourner la limite anonyme (impact faible : sans session, on n'atteint que `health` et des 401).
- Correction : regrouper les IPv6 par /64, plafonner la taille (éviction LRU, ou refus des nouvelles clés anonymes au-delà d'un plafond), balayer au plus une fois par fenêtre. **Avant production : non** (oui si l'API est exposée sans proxy).

### F2 — Bornes des entrées

`packages/validation/src/index.ts:13` (`moneyInput` sans longueur ni valeur maximale), `:154` (`offset` sans maximum), `:151` (`types` sans `.max()`).

- Un montant supérieur à 2^63 centimes provoque une erreur PostgreSQL, journalisée comme « erreur interne ». Des montants proches de la limite font déborder les sommes (`sum(...)::bigint`), ce qui casse les statistiques de l'utilisateur concerné (il ne nuit qu'à lui-même).
- Correction : `z.string().max(32)`, plafond métier (par exemple |montant| ≤ 10^12 centimes), `offset.max(100_000)`, `types.max(5)`. **Avant production : non** (conseillé).

### F3 — Verrou posé avant le contrôle d'appartenance

`apps/api/src/services/ledger.ts:269` (`lockAccounts(tx, [first.accountId, input.accountId])`), contrôle d'appartenance seulement ligne 293 (`validateRefs`) ; `apps/api/src/services/common.ts:113-122` (`lockAccounts` sans filtre `user_id`).

- Un utilisateur qui connaît l'identifiant (UUID v7, non devinable) du compte d'un autre peut poser un verrou `FOR UPDATE` dessus le temps de sa transaction : il ralentit les écritures de l'autre, sans aucune fuite de données (la requête finit en 404).
- Correction : appeler `assertOwned(tx, userId, "account", [input.accountId], …)` avant `lockAccounts`, ou ajouter un filtre `user_id` dans `lockAccounts`. **Avant production : non.**

### F4 — Chaîne d'approvisionnement CI

`.github/workflows/ci.yml:20-22,45-47,61-63,94-96,119-121` (`actions/checkout@v4`, `pnpm/action-setup@v4`, `actions/setup-node@v4`).

- Une étiquette `v4` peut être déplacée vers du code malveillant (cas `tj-actions/changed-files` en 2025). Les conséquences sont limitées ici : `permissions: contents: read`, aucun secret réel, déclencheur `pull_request` et non `pull_request_target`.
- Correction : épingler par SHA complet avec un commentaire de version (Dependabot `github-actions` sait les mettre à jour) et ajouter `persist-credentials: false` aux étapes `checkout`. **Avant production : non** (conseillé, à faire avant tout déploiement automatisé avec secrets).

### F5 — Connexion à la base

`packages/db/src/index.ts:10` (`postgres(url, { max: 10 })`).

- Aucun TLS imposé vers une base distante, aucun `statement_timeout`. Le même rôle PostgreSQL (propriétaire du schéma) sert pour les migrations et pour l'application.
- Correction : en production, exiger `sslmode=verify-full` (contrôle dans `env.ts`), fixer `connection: { statement_timeout: 10000 }`, et créer un rôle applicatif sans droits DDL, distinct du rôle de migration. **Avant production : oui** (configuration d'hébergement).

### F6 — Journalisation de sécurité absente

`apps/api/src/trpc.ts:28-39` : seules les erreurs internes sont journalisées (sobrement : c'est bien).

- Aucune trace des connexions échouées, des 429, des révocations de session ni des changements de mot de passe. Une attaque en cours ne se voit pas, et il n'y a rien à analyser après un incident.
- Correction : journal structuré JSON (identifiant d'utilisateur ou empreinte de l'email, IP, route, résultat, **jamais** de montant ni de mot de passe) via les `hooks` de Better Auth et `responseMeta`, avec une conservation limitée (voir E3). **Avant production : non** (conseillé).

### F7 — CSP : réglages à durcir

`apps/web/src/proxy.ts:16,33,26-43`.

- `CSP_REPORT_ONLY=true` désactive l'application de la politique sans aucun signal : une variable oubliée en production suffit. Il n'y a pas de directive `report-to` / `report-uri`, donc aucune remontée des violations.
- `style-src-attr 'unsafe-inline'` est nécessaire à React et Recharts et présente un risque faible (pas de script). À garder en tête.
- Correction : journaliser au démarrage le mode report-only (avertissement visible), ajouter un point de collecte des violations, et envisager `require-trusted-types-for 'script'` à terme. **Avant production : non.**

### F8 — URL de l'API par défaut en HTTP local

`apps/web/src/lib/env.ts:1`, `apps/mobile/src/env.ts:1`.

- Une variable absente au build de production produit silencieusement un client pointant vers `http://localhost:3001` (application cassée, `connect-src` incohérent), contrairement à l'API qui refuse de démarrer.
- Correction : faire échouer `next build` et `expo export` en production si l'URL n'est pas en `https://`. **Avant production : non** (conseillé).

### F9 — Politique d'authentification

`apps/api/src/auth.ts:21-29`.

- Session de 30 jours prolongée à chaque jour d'usage : en pratique, elle n'expire jamais pour un utilisateur actif. Pas de 2FA (US-1.2 prévue), pas de contrôle des mots de passe compromis.
- Correction : session de 14 jours (ou 30 jours sur mobile, protégée par le verrou, et plus courte sur le web), plugin `haveIBeenPwned` de Better Auth, 2FA TOTP en priorité après la mise en production. **Avant production : non.**

### F10 — Jetons des autres sessions visibles en JavaScript

`apps/web/src/app/(app)/securite/security-view.tsx:51,169` (`authClient.listSessions()` renvoie le champ `token` de chaque session, réutilisé pour `revokeSession`).

- En cas de faille XSS, l'attaquant récupère les jetons de **toutes** les sessions de la victime, mobile compris. Le cookie `HttpOnly` ne protège plus ces jetons-là. Impact limité : sans le plugin `bearer`, un jeton brut ne suffit pas, car le cookie est signé avec `BETTER_AUTH_SECRET`. La CSP à nonce rend l'XSS difficile.
- Correction : ne jamais activer le plugin `bearer` sans revoir ce point ; à terme, révoquer par `id` via un point d'API dédié qui ne renvoie pas le jeton. **Avant production : non.**

---

## ℹ️ Informations

### I1 — Dépendances : exposition réelle des 3 vulnérabilités modérées

`pnpm audit --prod` et `pnpm audit` donnent **les mêmes 3 vulnérabilités modérées**, aucune élevée ni critique (la CI échoue à partir du niveau `high` : `ci.yml:123`).

| Avis                                     | Paquet (version)     | Chemin                                                                                                                   | Exposition réelle                                                                                                                                                                                                                                             |
| ---------------------------------------- | -------------------- | ------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| GHSA-67mh-4wv8-2f99                      | esbuild 0.18.20      | `drizzle-kit > @esbuild-kit/esm-loader > @esbuild-kit/core-utils > esbuild` (et `better-auth > drizzle-kit` en `--prod`) | **Nulle en production.** La faille ne concerne que le serveur de développement `esbuild --serve`, que drizzle-kit n'utilise pas (il charge `drizzle.config.ts`). drizzle-kit est un outil de génération de migrations, absent du chemin d'exécution de l'API. |
| GHSA-g3hv-75wg-m249, GHSA-c859-jr93-m5j4 | minimatch 7.x–11.0.7 | `@better-auth/expo > expo-constants > expo > @expo/fingerprint > minimatch`                                              | **Nulle en production.** `@expo/fingerprint` ne sert qu'aux builds Expo, avec des motifs écrits par les développeurs (pas d'entrée utilisateur). Jamais chargé par l'API.                                                                                     |

Pourquoi elles remontent en `--prod` : `better-auth` déclare `drizzle-kit`, et `@better-auth/expo` déclare `expo-constants`, comme **dépendances pair optionnelles**. Le monorepo les installe pour d'autres paquets (`node-linker=hoisted`), et pnpm les rattache alors au graphe de production de `@krab/api`.

Recommandations : construire l'image de l'API avec `pnpm deploy --filter @krab/api --prod`, puis vérifier qu'Expo et drizzle-kit n'y figurent pas. Documenter ces exceptions (`pnpm.auditConfig.ignoreGhsas`, avec justification et date de revue) plutôt que de les laisser masquer de nouvelles alertes modérées. Suivre la montée de version de drizzle-kit (abandon de `@esbuild-kit`). Licences : rien d'anormal relevé dans les dépendances directes (MIT, Apache-2.0, ISC) ; un inventaire complet (`pnpm licenses list --prod`) reste à joindre au dossier de mise en production.

### I2 — Limiteur tRPC mono-instance

Documenté dans `docs/api.md` et `apps/api/src/rate-limit.ts:11-14`. Derrière un proxy inverse, tous les appels anonymes partagent la même clé. C'est sans gravité tant que l'API ne tourne que sur une instance. À revoir en passant à plusieurs instances (Redis ou table PostgreSQL).

### I3 — Verrou biométrique mobile

`apps/mobile/src/biometric.tsx` : le verrou est un écran par-dessus l'application, en échec fermé. Le jeton reste lisible dans SecureStore sans biométrie (`requireAuthentication` n'est pas utilisé). C'est acceptable sur un appareil non compromis (rooté ou jailbreaké exclus). La déconnexion efface le jeton local **avant** l'appel au serveur (`@better-auth/expo`, `clearSessionCache`). Hors ligne, la session serveur reste donc valide jusqu'à expiration, sans jeton restant sur l'appareil.

### I4 — Lancement de l'API en production

`apps/api/package.json` : `"start": "tsx src/index.ts"`, alors que `tsx` est une dépendance de développement. Une installation `--prod` ne démarre pas. Préférer une compilation JS (ou déplacer `tsx` en dépendance) et lancer Node avec un utilisateur non privilégié.

### I5 — Pas de récupération de mot de passe

Aucun envoi d'email n'existe. Un utilisateur qui oublie son mot de passe perd l'accès à ses données. À traiter en même temps que E2.

---

## Ce qui est sain

- **Isolation des données (IDOR)** : toutes les procédures ont été relues : `account.*`, `category.*` (y compris `recent`), `transaction.*` (y compris `get`, `duplicate`, `transfer`, `adjustBalance`, `delete`/`restore` des deux jambes d'un transfert), `budget.*`, `project.*`, `stats.*`, `paymentMethod.*`. Chaque lecture filtre par `user_id`, directement ou par jointure (`budget_line → budget_period.user_id`, `project_category → project.user_id`). Chaque clé étrangère fournie par le client passe par `assertOwned` / `assertProjectCategories` avant usage. Les absences et les ressources d'autrui répondent toutes 404. Tests d'isolation présents (`app.test.ts:95,111`, `finance.test.ts:301,673,699`).
- **`expectedUpdatedAt` / R3** : contrôle de version sous verrou (comptes puis ligne `FOR UPDATE`), conflit renvoyé en 409, et une seule des deux modifications concurrentes peut aboutir. La répartition au prorata reste sous le contrôle du trigger différé (Σ ventilations = montant).
- **Injection** : uniquement des requêtes Drizzle paramétrées. La recherche `ilike` échappe `\`, `%` et `_`. Aucun `sql.raw` avec une entrée utilisateur.
- **Validation** : schémas Zod stricts (les champs inconnus sont ignorés, donc impossible d'injecter `userId` ou `isSystem`), longueurs maximales sur tous les textes, ventilations ≤ 20, `limit` ≤ 200, `months` ≤ 36. `z.config({ jitless: true })` évite `new Function` et reste compatible avec la CSP sans `'unsafe-eval'`.
- **Cookies et CSRF** : `HttpOnly`, `SameSite=Lax`, `Secure` et préfixe `__Secure-` en production. Better Auth vérifie l'origine sur `/api/auth`. CORS sur liste exacte avec `credentials`. Côté tRPC, les mutations exigent `POST`, et un formulaire inter-sites est bloqué par `SameSite=Lax` (un corps `multipart` serait de toute façon rejeté par Zod).
- **Connexion** : même message et même temps de réponse (hachage factice) que le compte existe ou non ; mots de passe de 12 à 128 caractères, hachés en scrypt.
- **Configuration** : `NODE_ENV` vaut `production` par défaut ; l'API refuse de démarrer en production avec une URL `http`/`localhost` ou un secret de moins de 32 caractères (la valeur `change-me` de `.env.example` est donc refusée) ; le seed de démonstration est interdit en production ; `.env` est ignoré par git et **jamais commité** (historique vérifié) ; `.env.example` est à jour (seul `CSP_REPORT_ONLY` y manque, à ajouter commenté) ; PostgreSQL du `docker-compose.yml` est lié à `127.0.0.1`, avec un mot de passe explicitement réservé au développement.
- **En-têtes** : API (`secureHeaders` Hono : HSTS, nosniff, X-Frame-Options, CORP…) ; web (HSTS 2 ans, `X-Frame-Options: DENY`, `frame-ancestors 'none'`, `nosniff`, `Referrer-Policy`, `Permissions-Policy`, `poweredByHeader: false`).
- **CSP web** : nonce aléatoire par requête (122 bits), `strict-dynamic`, `object-src 'none'`, `base-uri 'self'`, `form-action 'self'`, `unsafe-eval` réservé au développement, pages forcées en rendu dynamique pour que le nonce soit toujours unique. Aucun `dangerouslySetInnerHTML` dans le code.
- **Redirections** (`proxy.ts`) : uniquement vers des chemins fixes (`/connexion`, `/`), donc aucune redirection ouverte. Paramètre `?session=expiree` sans boucle. Le proxy n'est pas présenté comme un contrôle d'accès, et c'est juste : l'API reste la seule barrière.
- **Écran `/securite`** : la liste des sessions exige une session récente (`SESSION_NOT_FRESH`), la révocation passe par Better Auth (middleware de session sensible), avec confirmation avant chaque action.
- **Erreurs et journaux** : aucun détail interne renvoyé au client, journal minimal sans paramètres SQL ni montants. Better Auth journalise au niveau `warn` par défaut (l'email d'une inscription en doublon, de niveau `info`, n'est pas écrit).
- **Mobile** : jeton dans SecureStore (trousseau iOS / Keystore Android), envoyé en en-tête `Cookie` avec `credentials: "omit"`, aucun cache persistant sur disque, écran de confidentialité, verrou en échec fermé.
- **Minimisation** : `last4` limité à 4 chiffres par Zod et par une contrainte SQL ; aucun IBAN ni numéro de carte stocké.
- **CI** : `permissions: contents: read`, `--frozen-lockfile`, outils figés dans le lockfile, audit des dépendances à chaque exécution, Dependabot npm et GitHub Actions.
