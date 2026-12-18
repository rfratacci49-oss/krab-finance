# 0009 — Export Excel / CSV sans dépendance

**Statut** : Accepté (validé par Le Krab le 18/12/2026) · **Date** : 2026-12-18

## Contexte

L'export des opérations (phase 6) doit produire un classeur Excel et un CSV. Les bibliothèques courantes (exceljs, SheetJS) couvrent la lecture, les formules, les graphiques et le streaming, dont nous n'avons pas besoin, au prix de nombreuses dépendances transitives (exceljs) ou d'une distribution hors du registre npm (SheetJS), avec un historique de vulnérabilités.

## Décision

- Le XLSX (Office Open XML) et son archive ZIP sont écrits à la main dans `apps/api/src/export/` (environ 260 lignes), avec `node:zlib` (`deflateRaw` asynchrone, `crc32`, Node ≥ 22.2).
- Montants écrits en décimal exact depuis les centimes, jamais via un flottant ; textes en chaînes inline, jamais interprétés comme formules.
- Route Hono `GET /export/operations` (ADR 0002), authentifiée par la session, limitée en débit (10 exports par minute et par utilisateur) et en concurrence (2 par instance).

## Limites assumées

50 000 lignes par export, pas de streaming ni de ZIP64, pas de formules ni de graphiques, écriture seulement.

## À réévaluer si

Besoin de formules, de graphiques, d'import XLSX, d'exports nettement plus gros (streaming) ou de mise en forme riche.
