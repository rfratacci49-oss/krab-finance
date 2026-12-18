# Mettre Krab Finance en ligne gratuitement

Ce guide met en ligne le site Web et l'API de Krab Finance sur des offres gratuites, pour un usage personnel. Compte environ 30 minutes. Tu crées toi-même les comptes et les secrets : ils ne passent jamais par le dépôt.

Le choix technique est expliqué dans [l'ADR 0009](adr/0009-hebergement-gratuit-vercel-neon.md).

## Ce qu'on met en place

```mermaid
flowchart LR
    N[Navigateur<br/>ordinateur ou téléphone] -- HTTPS --> V
    subgraph V[Vercel · offre Hobby gratuite · Francfort]
      S[Site Next.js<br/>pages]
      A[API Krab Finance<br/>/api/auth et /trpc]
    end
    A -- SSL --> DB[(Neon PostgreSQL<br/>offre Free · Francfort)]
```

- **Vercel** sert le site **et** l'API à la même adresse (`https://<ton-projet>.vercel.app`). C'est ce qui permet au cookie de connexion de fonctionner sur tous les navigateurs.
- **Neon** héberge la base PostgreSQL.
- **Aucun service d'emails** n'est nécessaire : l'application n'en envoie pas pour l'instant.

## Limites des offres gratuites (vérifiées le 18/12/2026)

| Service                                                   | Ce qui est inclus chaque mois                                                                    | Si on dépasse                                                                     |
| --------------------------------------------------------- | ------------------------------------------------------------------------------------------------ | --------------------------------------------------------------------------------- |
| [Vercel Hobby](https://vercel.com/docs/plans/hobby)       | 1 million d'appels, 4 h de calcul actif, 100 Go de transfert. Usage **non commercial** seulement | Le service est suspendu jusqu'à 30 jours                                          |
| [Neon Free](https://neon.com/docs/introduction/free-plan) | 1 Go de données, 100 h de calcul. La base s'endort après 5 min sans requête                      | Stockage plein : lecture seule. Calcul épuisé : base coupée jusqu'au mois suivant |

Pour un budget personnel, on reste très loin de ces plafonds (quelques Mo de données par an). Ces offres changent souvent : en cas de doute, vérifie les pages liées.

À savoir :

- Après quelques minutes sans visite, le premier chargement prend une à deux secondes (réveil de la base).
- Neon Free ne fait **pas de sauvegarde planifiée** (il permet seulement de revenir 6 h en arrière). Fais un export de tes données de temps en temps (voir [Sauvegardes](#sauvegardes)).
- Toute personne qui connaît l'adresse peut créer un compte. Ses données restent séparées des tiennes, mais garde l'adresse pour toi.

## Étape 1 — Fusionner la configuration

La pull request « Mise en ligne gratuite » doit être fusionnée dans `main` : Vercel déploie la branche `main`.

## Étape 2 — Créer la base sur Neon

1. Va sur [neon.com](https://neon.com) et clique sur **Sign up**. Le plus simple : **Continue with GitHub**.
2. Crée un projet (**New project**) :
   - **Project name** : `krab-finance`
   - **Postgres version** : la plus récente proposée (17 ou plus)
   - **Region** : **AWS Europe Central 1 (Frankfurt)** — important, c'est la même région que le site.
3. Sur la page du projet, clique sur **Connect**.
4. Dans la fenêtre :
   - **Désactive « Connection pooling »** (l'adresse ne doit pas contenir `-pooler`).
   - Copie la chaîne de connexion. Elle ressemble à :
     `postgresql://neondb_owner:xxxxx@ep-nom-12345.eu-central-1.aws.neon.tech/neondb?sslmode=require`
5. **Dans cette chaîne, remplace `sslmode=require` par `sslmode=verify-full`** (garde le reste, y compris un éventuel `&channel_binding=require`). Avec `require`, la connexion est chiffrée mais le certificat de Neon n'est pas vérifié ; `verify-full` le vérifie.
6. Garde-la de côté (dans un gestionnaire de mots de passe idéalement) : c'est ta variable **`DATABASE_URL`**.

> Ne colle jamais cette chaîne dans un fichier du dépôt ni dans une conversation : elle donne un accès complet à la base.

## Étape 3 — Générer le secret de connexion

L'API signe les sessions avec un secret aléatoire d'au moins 32 caractères. Sous Windows, ouvre **PowerShell** et colle :

```powershell
$b = New-Object byte[] 32; [Security.Cryptography.RandomNumberGenerator]::Create().GetBytes($b); [Convert]::ToBase64String($b)
```

(Sur Mac ou Linux : `openssl rand -base64 32`.)

Garde le résultat de côté : c'est ta variable **`BETTER_AUTH_SECRET`**. Si tu le changes plus tard, tout le monde est déconnecté (rien n'est perdu).

## Étape 4 — Créer le projet sur Vercel

1. Va sur [vercel.com/signup](https://vercel.com/signup), choisis **Hobby** (« I'm working on personal projects »), puis **Continue with GitHub**.
2. Clique sur **Add New… → Project**, puis **Import** en face de `krab-finance`.
   Si le dépôt n'apparaît pas : **Adjust GitHub App Permissions** et autorise le dépôt `krab-finance`.
3. Sur l'écran de configuration :
   - **Project Name** : `krab-finance` (ton adresse sera `https://krab-finance.vercel.app` si ce nom est libre ; sinon Vercel en propose une autre, on la corrige à l'étape 5).
   - **Root Directory** : clique sur **Edit** et choisis **`apps/web`**.
   - **Framework Preset** : Next.js (détecté automatiquement). Ne touche pas aux commandes : elles sont dans `apps/web/vercel.json`.
4. Déplie **Environment Variables** et ajoute ces 5 variables (remplace `krab-finance` par ton nom de projet si besoin) :

   | Nom                   | Valeur                                           |
   | --------------------- | ------------------------------------------------ |
   | `DATABASE_URL`        | la chaîne Neon de l'étape 2                      |
   | `BETTER_AUTH_SECRET`  | le secret de l'étape 3                           |
   | `BETTER_AUTH_URL`     | `https://krab-finance.vercel.app`                |
   | `TRUSTED_ORIGINS`     | `https://krab-finance.vercel.app,krabfinance://` |
   | `NEXT_PUBLIC_API_URL` | `https://krab-finance.vercel.app`                |

   Pas de `/` à la fin des adresses. Une fois le projet créé, dans **Settings → Environment Variables**, limite `DATABASE_URL` et `BETTER_AUTH_SECRET` à l'environnement **Production** et marque-les **Sensitive** (valeur masquée, non relisible).

5. Clique sur **Deploy**. Le premier déploiement prend 2 à 4 minutes : il crée aussi les tables dans la base.

## Étape 5 — Vérifier l'adresse

1. Une fois le déploiement terminé, ouvre **Settings → Domains** du projet et regarde l'adresse en `.vercel.app`.
2. **Si elle est différente** de celle que tu as mise dans les variables :
   - **Settings → Environment Variables** : corrige `BETTER_AUTH_URL`, `TRUSTED_ORIGINS` et `NEXT_PUBLIC_API_URL`.
   - **Deployments** → sur le dernier déploiement, menu **⋯ → Redeploy**.

## Étape 6 — Tester

1. Ouvre `https://<ton-projet>.vercel.app/api/auth/ok` : la page doit afficher `{"ok":true}`.
2. Ouvre `https://<ton-projet>.vercel.app` : tu arrives sur la page de connexion.
3. Crée ton compte (**Inscription**), connecte-toi, ajoute un compte bancaire et une dépense.
4. Ferme le navigateur, rouvre l'adresse : tu dois être toujours connecté.

Sur ton téléphone : ouvre l'adresse dans le navigateur, puis **Partager → Sur l'écran d'accueil** (iPhone) ou **⋮ → Ajouter à l'écran d'accueil** (Android) pour l'avoir comme une application.

## Mises à jour

Chaque fusion dans `main` redéploie automatiquement le site et l'API. Les nouvelles migrations de base sont appliquées pendant ce déploiement, avant la mise en ligne du nouveau code.

Les branches et pull requests ne sont **pas** déployées (elles utiliseraient la base de production). C'est voulu : voir `ignoreCommand` dans `apps/web/vercel.json`.

## Sauvegardes

- **Depuis l'application** : page **Sécurité → Exporter mes données** (fichier JSON complet).
- **Depuis Neon** : la console permet de revenir jusqu'à 6 h en arrière (**Restore**) et de garder 1 instantané manuel (**Snapshots**). Pour une copie complète sur ton ordinateur : `pg_dump "<DATABASE_URL>" > krab-finance.sql` (nécessite les outils PostgreSQL).

Un export par mois est une bonne habitude.

## Dépannage

| Symptôme                                                        | Cause probable et solution                                                                                                                   |
| --------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------- |
| Le build échoue sur `DATABASE_URL manquante`                    | Variable absente ou limitée à « Preview » : dans **Settings → Environment Variables**, coche **Production**, puis **Redeploy**.              |
| Le build échoue pendant « Migrations »                          | Chaîne Neon incorrecte, ou base endormie trop longtemps : vérifie la chaîne (sans `-pooler`), puis **Redeploy**.                             |
| `/api/auth/ok` répond une erreur 500 « Configuration invalide » | Une variable est manquante ou mal écrite. Le message dans **Logs** du projet indique laquelle (ex. secret trop court, adresse en `http://`). |
| Inscription ou connexion refusée avec « Invalid origin »        | `TRUSTED_ORIGINS` ne contient pas exactement l'adresse du site (`https://…vercel.app`, sans `/` final).                                      |
| Connecté puis aussitôt renvoyé vers la connexion                | `NEXT_PUBLIC_API_URL` n'est pas l'adresse du site. Corrige-la puis **Redeploy** (cette variable est lue au build).                           |
| « Trop de tentatives »                                          | Limitation anti-force brute (5 essais par minute). Attends une minute.                                                                       |

## Pour aller plus loin (non fait)

- **Nom de domaine personnel** (environ 10 € par an) : **Settings → Domains → Add**, puis mettre à jour les 3 adresses des variables.
- **Application mobile native** : l'app Expo peut pointer sur l'adresse en ligne (`EXPO_PUBLIC_API_URL`). Sa distribution (EAS Build, stores) est une étape à part.
- **Fermer les inscriptions** une fois ton compte créé.
- **Emails** (réinitialisation du mot de passe) : Resend ou Brevo ont un quota gratuit, à brancher le jour où l'application en envoie.
