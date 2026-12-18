# Architecture technique

> Statut : **validée le 17/12/2026**. Les décisions structurantes sont détaillées dans `docs/adr/`.

## 1. Vue d'ensemble

```mermaid
flowchart LR
    subgraph Clients
      W[apps/web<br/>Next.js 16 · React]
      M[apps/mobile<br/>Expo · React Native]
    end
    subgraph Serveur
      A[apps/api<br/>Node · Hono · tRPC]
      AU[Better Auth]
      J[Jobs planifiés<br/>récurrences, notifications]
    end
    DB[(PostgreSQL)]
    W -- tRPC (HTTPS, cookie) --> A
    M -- tRPC (HTTPS, jeton) --> A
    A --- AU
    A --> DB
    J --> DB
    A -. futur .-> BK[Agrégateur bancaire DSP2]
    J -. futur .-> PN[Expo Push]
```

**Principe** : une seule API, une seule base, deux clients. Toute la logique financière vit dans un package TypeScript partagé (`packages/domain`), testé indépendamment de l'interface.

## 2. Stack proposée

| Couche        | Choix                                                                                    | Pourquoi                                                                                                                                                                  | Alternatives écartées                                                                             |
| ------------- | ---------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------- |
| Langage       | **TypeScript strict** partout                                                            | Un seul langage, types partagés de la base jusqu'à l'écran                                                                                                                | —                                                                                                 |
| Monorepo      | **pnpm workspaces + Turborepo**                                                          | Partage de code simple, builds incrémentaux, standard du marché (modèle _create-t3-turbo_)                                                                                | Nx (plus lourd), repos séparés (duplication)                                                      |
| Web           | **Next.js 16 (App Router)** + React                                                      | Rendu rapide, routing, écosystème                                                                                                                                         | Vite SPA (moins de structure), Remix                                                              |
| Mobile        | **Expo (SDK récent) + Expo Router**                                                      | Un seul code iOS/Android, mises à jour OTA, notifications, SecureStore, SQLite pour le hors ligne                                                                         | Flutter (pas de partage TS), natif                                                                |
| API           | **tRPC v11** servi par **Hono** (service Node dédié `apps/api`)                          | Typage de bout en bout sans génération de code, TanStack Query côté web et mobile ; service séparé = indépendant du déploiement web, prêt pour webhooks bancaires et jobs | Routes API Next.js (couple mobile ↔ web), REST + OpenAPI (plus de code), GraphQL (surdimensionné) |
| Validation    | **Zod** (schémas partagés)                                                               | Mêmes règles côté formulaire, API et base                                                                                                                                 | —                                                                                                 |
| Base          | **PostgreSQL 17+**                                                                       | Transactions ACID, contraintes, `bigint`, requêtes analytiques                                                                                                            | MySQL, MongoDB (inadapté aux invariants comptables)                                               |
| ORM           | **Drizzle ORM + drizzle-kit**                                                            | Proche du SQL, léger, migrations SQL lisibles, **fonctionne aussi avec SQLite sur mobile** (hors ligne futur)                                                             | Prisma (moteur plus lourd, moins adapté à Expo/SQLite)                                            |
| Auth          | **Better Auth** (auto-hébergé)                                                           | TS natif, adaptateur Drizzle, plugin Expo, 2FA, passkeys, multi-utilisateurs ; données chez nous                                                                          | Clerk/Auth0 (payant, dépendance externe), Auth.js (moins adapté au mobile)                        |
| UI Web        | **Tailwind CSS v4 + shadcn/ui (Radix)**                                                  | Composants accessibles, possédés par le projet, thèmes clair/sombre                                                                                                       | MUI, Chakra                                                                                       |
| UI Mobile     | **NativeWind** + composants maison                                                       | Même vocabulaire Tailwind que le web, tokens partagés                                                                                                                     | Tamagui (plus complexe)                                                                           |
| Design tokens | `packages/design-tokens`                                                                 | Couleurs, typos, espacements communs Web/Mobile                                                                                                                           | —                                                                                                 |
| Graphiques    | **Recharts** (via shadcn/ui charts) sur Web, **Victory Native (Skia)** sur Mobile        | Interactifs, bien intégrés au thème                                                                                                                                       | ECharts, Nivo                                                                                     |
| État serveur  | **TanStack Query**                                                                       | Cache, mises à jour optimistes, resynchronisation                                                                                                                         | Redux                                                                                             |
| Tests         | **Vitest**, **fast-check**, **Testcontainers** (PostgreSQL), **Playwright**, **Maestro** | Unitaires, propriétés, intégration réelle, E2E web & mobile                                                                                                               | Jest (sauf RN si nécessaire)                                                                      |
| Qualité       | **ESLint + Prettier** (ou Biome), `tsc --noEmit`, Husky + lint-staged, commitlint        | Standard, intégré à la CI                                                                                                                                                 | —                                                                                                 |
| CI            | **GitHub Actions**                                                                       | lint, format, types, tests, build, audit dépendances                                                                                                                      | —                                                                                                 |

Les versions exactes seront fixées à l'initialisation (phase 2) avec les dernières versions stables.

## 3. Organisation du monorepo

```
krab-finance/
├─ apps/
│  ├─ web/            Next.js — gestion détaillée, budgets, dashboards
│  ├─ mobile/         Expo — ajout rapide, soldes, budgets
│  └─ api/            Hono + tRPC + Better Auth + jobs
├─ packages/
│  ├─ domain/         Logique métier PURE : Money, soldes, budgets, ventilations, récurrences, stats
│  ├─ db/             Schéma Drizzle, migrations, seed, requêtes
│  ├─ validation/     Schémas Zod partagés (entrées API / formulaires)
│  ├─ api-client/     Client tRPC + hooks TanStack Query (web & mobile)
│  ├─ design-tokens/  Couleurs, typographie, espacements, thèmes
│  ├─ ui-web/         Composants React (shadcn/ui)
│  ├─ ui-mobile/      Composants React Native
│  └─ config/         tsconfig, eslint, prettier partagés
├─ e2e/               Playwright (web)
├─ docs/
└─ .claude/agents/    Agents spécialisés
```

**Règle de dépendance** (vérifiée par lint) : `domain` ne dépend de rien d'applicatif ; `db` dépend de `domain` ; `api` dépend de `db`, `domain`, `validation` ; les apps ne dépendent jamais de `db`.

## 4. Gestion des montants (règle d'or)

- Stockage : `bigint` en **centimes** (`amount_minor`) + `currency` (EUR par défaut, ISO 4217).
- Côté TypeScript : type `Money { amount: bigint; currency: Currency }` dans `packages/domain/money`, opérations `add`, `subtract`, `allocate` (répartition sans perte de centime), `percent`.
- Pourcentages et ratios calculés en entier puis formatés à l'affichage ; arrondi « au demi pair » (bancaire) documenté.
- Saisie utilisateur : chaîne `"12,50"` → parseur → `1250n`. Jamais de `parseFloat`.
- Sérialisation API : chaîne ou `bigint` via superjson.

## 5. Cohérence des données

- Toute écriture (création/modification/suppression de transaction, transfert) se fait dans **une transaction SQL**.
- **Solde d'un compte** = solde initial + Σ des écritures. Un solde « matérialisé » est mis à jour dans la même transaction SQL et peut être recalculé à tout moment (commande de vérification).
- **Budgets** : jamais stockés « consommés » ; le consommé est **calculé** à partir des ventilations (vue SQL / requête agrégée). Modifier ou supprimer une dépense recalcule donc automatiquement tout ce qui en dépend.
- Contraintes en base : clés étrangères, `CHECK` (montants de ventilation de même signe), trigger différé vérifiant Σ ventilations = montant.
- **Suppression logique** (`deleted_at`) pour l'historique et la synchronisation mobile ; identifiants **UUID v7** générables côté client (création hors ligne).

## 6. Sécurité (résumé, détaillé dans `docs/securite.md` en phase 2)

- Sessions Better Auth : cookie `HttpOnly`/`Secure`/`SameSite` pour le web, jeton stocké dans **SecureStore** sur mobile ; 2FA (TOTP) proposé.
- Autorisation : middleware tRPC injectant `ctx.userId` ; toutes les requêtes Drizzle filtrées par propriétaire (+ Row Level Security PostgreSQL envisagée).
- Validation Zod de toutes les entrées, limitation de débit sur l'auth, en-têtes de sécurité (CSP).
- Minimisation : pas de numéro de carte complet ni d'IBAN ; seulement les 4 derniers chiffres si l'utilisateur le souhaite.
- Secrets via variables d'environnement, `.env.example` documenté, scan de secrets en CI.
- Sauvegardes chiffrées de la base (quotidiennes) et export utilisateur.

## 7. Préparation des évolutions

| Évolution                  | Ce qui est prévu dès maintenant                                                                                             |
| -------------------------- | --------------------------------------------------------------------------------------------------------------------------- |
| Multi-utilisateurs / foyer | `user_id` sur toutes les tables ; plus tard `household` + rôles                                                             |
| Synchronisation bancaire   | Table `bank_connection`, champs `external_id` / `source` sur comptes et transactions, déduplication, import CSV/OFX d'abord |
| Notifications              | Table `notification_rule`, jobs planifiés, Expo Push                                                                        |
| Export Excel / CSV         | Requêtes de lecture déjà agrégées dans `domain`                                                                             |
| Hors ligne mobile          | UUID v7 côté client, `updated_at`/`deleted_at`, Drizzle + SQLite sur l'appareil, endpoint de synchronisation incrémentale   |
| Sauvegardes                | Export JSON complet + sauvegarde PostgreSQL                                                                                 |

## 8. Hébergement

**Décision (17/12/2026) : cloud géré, région UE** (option 1 ci-dessous). Les prestataires précis seront fixés en phase 2.

**Mise en ligne gratuite (18/12/2026, proposé)** : Vercel Hobby sert le site et l'API embarquée sur le même domaine, base Neon Free, tout à Francfort. Voir l'[ADR 0010](adr/0010-hebergement-gratuit-vercel-neon.md) et le guide [`docs/deploiement.md`](deploiement.md).

Options étudiées :

1. **Cloud géré** (ex. Vercel pour le web, Railway/Fly/Render pour l'API, Neon/Supabase pour PostgreSQL, région UE) : simple, quelques €/mois, sauvegardes incluses.
2. **Auto-hébergé** (Docker Compose sur un serveur ou NAS personnel) : maîtrise totale des données, plus de maintenance.

Dans les deux cas, le développement local se fait avec **Docker Compose** (PostgreSQL) et l'application reste portable.
