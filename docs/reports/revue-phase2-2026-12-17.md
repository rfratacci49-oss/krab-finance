# Revues croisées — Phase 2 (17/12/2026)

Revues réalisées par les agents **code-reviewer** et **security-auditor** sur le socle de la phase 2, puis corrections intégrées par le coordinateur.

## Corrigé

| Source                           | Constat                                                                                         | Correction                                                                               |
| -------------------------------- | ----------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------- |
| Revue code 🔴                    | `turbo.json` non conforme à Prettier → CI rouge                                                 | Formaté                                                                                  |
| Revue code 🔴                    | Trigger : déplacer une ventilation vers une autre transaction laissait l'ancienne déséquilibrée | Le trigger vérifie l'ancienne **et** la nouvelle transaction ; test d'intégration ajouté |
| Revue code 🟠                    | Contrôle de dérive des migrations inopérant en CI (fichiers non suivis)                         | `git status --porcelain`                                                                 |
| Revue code 🟠 + Sécurité (élevé) | `institutionId` d'un autre utilisateur accepté                                                  | Vérification d'appartenance + test d'isolation                                           |
| Revue code 🟠                    | `update` / `archive` possibles sur un compte supprimé ou archivé                                | Filtre `editable()`                                                                      |
| Revue code 🟠                    | `signedAmount` acceptait transfert / ajustement                                                 | Restreint aux types à sens fixe                                                          |
| Revue code 🟠                    | Date du jour en UTC (veille entre minuit et 1 h)                                                | Date locale                                                                              |
| Revue code 🟠                    | Note vide envoyée en `""`                                                                       | `null`                                                                                   |
| Revue code 🟢                    | `parseMoney("1 2 3")` accepté                                                                   | Groupes de milliers validés                                                              |
| Revue code 🟢                    | Cache turbo des tests d'intégration                                                             | Tests non mis en cache                                                                   |
| Revue code 🟢                    | Report négatif non testé                                                                        | Test ajouté                                                                              |
| Sécurité (élevé)                 | Protections coupées si `NODE_ENV` absent                                                        | Production par défaut ; refus des URL `http`/localhost en production                     |
| Sécurité (moyen)                 | Limitation de débit faible sur la connexion                                                     | 5 tentatives / minute sur inscription et connexion                                       |
| Sécurité (moyen)                 | Détails d'erreurs internes renvoyés au client                                                   | Message générique + journalisation serveur, pas de pile                                  |
| Sécurité (moyen)                 | Énumération des comptes à l'inscription                                                         | Message générique                                                                        |
| Sécurité (moyen)                 | Dependabot bloquait les correctifs Expo                                                         | Seules les montées majeures sont ignorées                                                |
| Sécurité (moyen)                 | PostgreSQL exposé sur toutes les interfaces                                                     | Lié à 127.0.0.1                                                                          |
| Sécurité (faible)                | Pas de HSTS                                                                                     | Ajouté                                                                                   |

## Reporté (suivi dans le backlog)

- Limitation de débit partagée entre instances (stockage base) et sur `/trpc` — avant mise en production.
- Vérification d'email obligatoire — avant ouverture à d'autres utilisateurs.
- CSP (d'abord en report-only) et `middleware.ts` Next.js vérifiant le cookie.
- Chiffrement des jetons OAuth / bancaires, durée de conservation IP et user-agent, écran de révocation des sessions.
- Actions GitHub épinglées par SHA.
- Avertissement « ne saisis pas d'IBAN » dans les champs de note.
- Affichage d'erreur si le patrimoine ne se charge pas (web et mobile).
