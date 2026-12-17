# 0006 — Authentification Better Auth

**Statut** : Accepté (validé par Le Krab le 17/12/2026) · **Date** : 2026-12-17

## Contexte

Authentification sécurisée pour Web et Mobile, évolutive vers plusieurs utilisateurs, sans dépendance payante, données hébergées chez nous.

## Décision

**Better Auth** intégré à `apps/api`, adaptateur Drizzle, plugin Expo. Email + mot de passe au départ, **2FA TOTP** et **passkeys** proposés ; connexion Google/Apple possible plus tard.

## Conséquences

- ✅ Open source, auto-hébergé, typé, tables dans notre base.
- ⚠️ Mises à jour de sécurité à suivre (Dependabot + revue security-auditor).
