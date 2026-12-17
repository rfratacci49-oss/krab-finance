# Sécurité — modèle de menaces et mesures (phase 2)

## Actifs à protéger

Données financières personnelles (soldes, transactions, habitudes), identifiants de connexion, sessions.

## Mesures en place

| Menace                                   | Mesure                                                                                                                             |
| ---------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------- |
| Accès aux données d'un autre utilisateur | `protectedProcedure` injecte `ctx.userId` ; chaque requête filtre par `user_id` ; test d'isolation dans `apps/api/src/app.test.ts` |
| Vol de session                           | Cookies `HttpOnly`, `SameSite=Lax`, `Secure` en production ; jeton mobile dans SecureStore (trousseau iOS / Keystore Android)      |
| Mots de passe faibles                    | 12 caractères minimum, hachage Better Auth (scrypt)                                                                                |
| Force brute                              | Limitation de débit Better Auth en production (100 requêtes / minute)                                                              |
| CSRF                                     | Origines de confiance (`TRUSTED_ORIGINS`) vérifiées par Better Auth ; CORS restreint aux origines déclarées                        |
| Injection                                | Requêtes paramétrées (Drizzle) ; entrées validées par Zod                                                                          |
| Données incohérentes                     | Contraintes SQL + trigger différé (ventilations), transactions SQL                                                                 |
| Clickjacking / sniffing                  | En-têtes `X-Frame-Options: DENY`, `nosniff`, `Referrer-Policy`, `secureHeaders()` côté API                                         |
| Secrets exposés                          | `.env` ignoré par git, seul `.env.example` versionné ; secret d'auth ≥ 32 caractères vérifié au démarrage                          |
| Dépendances vulnérables                  | `pnpm audit` en CI, Dependabot hebdomadaire                                                                                        |
| Données inutiles                         | Aucun numéro de carte complet ni IBAN : `last4` limité à 4 chiffres par contrainte SQL                                             |

## À faire (phases suivantes)

Voir aussi `docs/reports/revue-phase2-2026-12-17.md` (points reportés).

- 2FA TOTP et passkeys (US-1.2), déverrouillage biométrique mobile (US-8.1).
- Content-Security-Policy stricte sur le web.
- Row Level Security PostgreSQL en défense en profondeur.
- Sauvegardes chiffrées et test de restauration (hébergement cloud UE).
- Journal d'audit alimenté par les services (table `audit_log` prête).
