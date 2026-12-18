# 0009 — Hébergement gratuit : Vercel (site + API embarquée) et Neon

**Statut** : Proposé · **Date** : 2026-12-18

## Contexte

Le propriétaire veut mettre Krab Finance en ligne gratuitement, pour un usage personnel (non commercial). L'architecture (ADR 0002) prévoit une API Hono séparée du site. Offres gratuites vérifiées le 18/12/2026 :

- **Vercel Hobby** : gratuit, usage non commercial, 1 M d'appels de fonctions, 4 h de CPU actif et 100 Go de transfert par mois ; au-delà, la fonction est coupée jusqu'à 30 jours ([source](https://vercel.com/docs/plans/hobby)).
- **Neon Free** : 1 Go de stockage par projet, 100 h de calcul (CU-heures) par mois, mise en veille après 5 min sans requête, restauration sur 6 h, pas de sauvegarde planifiée ([source](https://neon.com/docs/introduction/free-plan)).
- **Render Free** : le service s'endort après 15 min sans visite et met environ une minute à se réveiller ; la base PostgreSQL gratuite est supprimée après 30 jours ([source](https://render.com/docs/free)).

Contrainte décisive : les domaines gratuits (`*.vercel.app`, `*.onrender.com`) sont sur la _Public Suffix List_. Un site sur l'un et une API sur l'autre sont « cross-site » : le cookie de session Better Auth (`SameSite=Lax`) ne serait pas envoyé par le navigateur. Un proxy de réécriture Vercel → Render réglerait les cookies mais masquerait l'adresse du client (toutes les requêtes viendraient des adresses de sortie Vercel, non fixes), ce qui casserait la limitation de débit par IP (audit C1).

## Décision

1. **Un seul projet Vercel** (racine `apps/web`) sert le site **et** l'API, sur le même domaine : les routes `app/api/auth/[...all]` et `app/trpc/[...trpc]` du site appellent l'application Hono existante (`@krab/api/vercel`). Le code de l'API n'est pas dupliqué ni modifié dans sa logique ; `apps/api/src/index.ts` (serveur Node autonome) reste utilisé en local et pour un futur hébergement dédié.
2. **Adresse du client** : dans une fonction Vercel, pas de socket. On lit `X-Real-IP`, que Vercel écrase toujours avec l'adresse publique du visiteur ([source](https://vercel.com/docs/headers/request-headers#x-forwarded-for)), et seulement si `VERCEL=1` (variable posée par Vercel). `TRUSTED_PROXIES` reste vide.
3. **Base Neon** (région Francfort, `aws-eu-central-1`), connexion **directe** (non poolée) avec `sslmode=verify-full` (postgres.js ne vérifie pas le certificat avec `require`) : l'API règle `statement_timeout` à l'ouverture de connexion, ce que le pooler PgBouncer de Neon ne garantit pas ; le nombre de connexions reste faible (usage perso).
4. **Fonctions en région `fra1`** (Francfort), proches de la base.
5. **Migrations appliquées au build de production** (`pnpm --filter @krab/db migrate && next build`). Les déploiements de prévisualisation sont désactivés (`ignoreCommand`), car ils utiliseraient la base de production.
6. **Pas de service d'emails** pour l'instant : l'application n'envoie aucun email (ni vérification, ni réinitialisation). Resend ou Brevo seront branchés si ces fonctions arrivent.

## Conséquences

- ✅ 0 € par mois, un seul compte d'hébergement (Vercel) plus Neon, un seul déploiement à suivre.
- ✅ Pas de mise en veille de 15 min comme sur Render : une fonction Vercel démarre en environ une seconde ; Neon se réveille en quelques centaines de millisecondes.
- ✅ Cookies « first-party » : connexion fiable sur tous les navigateurs, y compris Safari.
- ⚠️ Écart à l'ADR 0002 pour le déploiement seulement : `apps/web` dépend de `@krab/api` à l'exécution (et donc de `@krab/db`). La règle « les apps ne dépendent jamais de db » reste vraie pour le code de l'interface ; seules les deux routes d'API l'importent.
- ⚠️ Limiteur de débit en mémoire : chaque instance de fonction a ses propres compteurs (déjà documenté dans `rate-limit.ts`). Suffisant pour un usage perso ; un stockage partagé (Redis gratuit, ex. Upstash) sera nécessaire si l'application s'ouvre à d'autres.
- ⚠️ Pas de sauvegarde planifiée sur Neon Free : faire un export régulier (export JSON dans l'application, ou `pg_dump`).
- ⚠️ Inscription ouverte : toute personne qui connaît l'adresse peut créer un compte (ses données restent isolées). Une option pour fermer les inscriptions est un suivi possible.
- Sortie possible : passer l'API sur un service dédié derrière un domaine personnel (même site, sous-domaines `app.` et `api.`), sans changer le code.
