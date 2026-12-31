# Sécurité — modèle de menaces et mesures (phase 2)

## Actifs à protéger

Données financières personnelles (soldes, transactions, habitudes), identifiants de connexion, sessions.

## Mesures en place

| Menace                                   | Mesure                                                                                                                                                                                                                                  |
| ---------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Accès aux données d'un autre utilisateur | `protectedProcedure` injecte `ctx.userId` ; chaque requête filtre par `user_id` ; test d'isolation dans `apps/api/src/app.test.ts`                                                                                                      |
| Vol de session                           | Cookies `HttpOnly`, `SameSite=Lax`, `Secure` en production ; jeton mobile dans SecureStore (trousseau iOS / Keystore Android)                                                                                                           |
| Mots de passe faibles                    | 12 caractères minimum, hachage Better Auth (scrypt)                                                                                                                                                                                     |
| Force brute                              | Limitation de débit Better Auth en production (100 requêtes / minute)                                                                                                                                                                   |
| CSRF                                     | Origines de confiance (`TRUSTED_ORIGINS`) vérifiées par Better Auth ; CORS restreint aux origines déclarées                                                                                                                             |
| Injection                                | Requêtes paramétrées (Drizzle) ; entrées validées par Zod                                                                                                                                                                               |
| Données incohérentes                     | Contraintes SQL + trigger différé (ventilations), transactions SQL                                                                                                                                                                      |
| Clickjacking / sniffing                  | En-têtes `X-Frame-Options: DENY`, `nosniff`, `Referrer-Policy`, `secureHeaders()` côté API                                                                                                                                              |
| Secrets exposés                          | `.env` ignoré par git, seul `.env.example` versionné ; secret d'auth ≥ 32 caractères vérifié au démarrage                                                                                                                               |
| Dépendances vulnérables                  | `pnpm audit` en CI, Dependabot hebdomadaire                                                                                                                                                                                             |
| Données inutiles                         | Aucun numéro de carte complet ni IBAN : `last4` limité à 4 chiffres par contrainte SQL                                                                                                                                                  |
| Téléphone laissé déverrouillé            | Verrou biométrique facultatif (repli sur le code de l'appareil), relancé après 5 minutes en arrière-plan ; il reste fermé en cas d'erreur et couvre aussi les fenêtres ouvertes                                                         |
| Aperçu dans le sélecteur d'applications  | Écran de confidentialité opaque dès que l'app passe en arrière-plan                                                                                                                                                                     |
| Session mobile oubliée                   | Déconnexion côté serveur d'abord, puis purge du cache, du dernier compte utilisé et du réglage de verrou ; session expirée → retour à la connexion                                                                                      |
| Journaux trop bavards                    | Erreurs internes journalisées sans paramètres SQL (procédure, code, type d'erreur, horodatage)                                                                                                                                          |
| Essais de mots de passe                  | Adresse du client prise sur la connexion TCP (X-Forwarded-For seulement depuis `TRUSTED_PROXIES`) ; limite par IP et par email (10 essais / 15 min). Limite : un tiers qui connaît l'email peut bloquer sa connexion 15 minutes au plus |
| Saturation de l'API                      | Corps limité à 100 Ko, lots tRPC ≤ 20 appels, chaînes bornées, montants ≤ 999 999 999,99 €, pagination bornée, limitation de débit sur `/trpc` (300 lectures, 60 écritures / min), `statement_timeout` 10 s                             |
| Injection de script (web)                | CSP bloquante avec nonce par requête, sans `unsafe-inline` pour les scripts                                                                                                                                                             |
| Session volée sur un autre appareil      | Écran Sécurité : liste des sessions, déconnexion d'une session ou de tous les autres appareils                                                                                                                                          |
| Jeton de widget volé                     | Deux montants lisibles, aucune autre route ; empreinte SHA-256 seule en base ; en-tête `Authorization`, jamais l'URL ; expiration (180 jours), révocation immédiate, 30 lectures / min, `no-store`                                      |
| RGPD                                     | Export JSON de toutes ses données ; suppression définitive du compte (mot de passe exigé) ; purge (`pnpm --filter @krab/api purge`) des sessions expirées, du journal > 12 mois et des suppressions logiques > 30 jours                 |
| Modifications concurrentes               | `expectedUpdatedAt` envoyé par le Web et le mobile : une version périmée est refusée (conflit)                                                                                                                                          |

## À faire (phases suivantes)

Voir aussi `docs/reports/audit-securite-2026-12-18.md` (audit complet de la phase 5) et `docs/reports/revue-phase2-2026-12-17.md`.

- **Avant ouverture à d'autres personnes** : vérification de l'email à l'inscription (aujourd'hui l'API révèle si un email a déjà un compte) ; demande un service d'envoi d'emails.
- Actions GitHub épinglées par SHA (accès en lecture aux dépôts des actions nécessaire).
- Compteurs de limitation en mémoire : à passer sur un stockage partagé (Redis ou PostgreSQL) si l'API tourne sur plusieurs instances.
- Planifier la purge (tâche quotidienne chez l'hébergeur).

- 2FA TOTP et passkeys (US-1.2).
- Mobile : protection contre les captures d'écran sur Android (nouvelle dépendance `expo-screen-capture`, ADR à prévoir) ; purge du trousseau iOS après réinstallation ; tests du verrou sur appareil réel.
- Row Level Security PostgreSQL en défense en profondeur.
- Sauvegardes chiffrées et test de restauration (hébergement cloud UE).
- Journal d'audit alimenté par les services (table `audit_log` prête).
