# 0003 — PostgreSQL + Drizzle ORM

**Statut** : Accepté (validé par Le Krab le 17/12/2026) · **Date** : 2026-12-17

## Contexte

Données comptables : besoin de transactions ACID, de contraintes fortes, de requêtes analytiques (agrégations par mois/catégorie), de migrations contrôlées, et à terme d'un stockage local sur mobile.

## Décision

**PostgreSQL** comme base unique ; **Drizzle ORM** pour le schéma et les requêtes ; **drizzle-kit** pour générer des migrations SQL versionnées et relues.

## Conséquences

- ✅ SQL lisible, migrations revues comme du code, pas de moteur binaire.
- ✅ Le même ORM fonctionne avec SQLite (expo-sqlite) pour le mode hors ligne futur.
- ⚠️ Moins « magique » que Prisma : les requêtes complexes sont écrites explicitement (c'est voulu).
