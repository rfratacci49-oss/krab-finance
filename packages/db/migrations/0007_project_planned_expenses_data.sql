-- Projets : le budget fixe (`project.target`) laisse place aux dépenses prévues.
-- 1. Les montants prévus absents valent 0 (la colonne devient NOT NULL dans la migration suivante).
UPDATE "project_category" SET "planned" = 0 WHERE "planned" IS NULL;
--> statement-breakpoint
-- 2. Un projet qui avait un budget cible sans dépense prévue chiffrée le conserve sous forme
--    d'une dépense prévue « Budget global » : son budget (somme des dépenses prévues) ne change pas.
INSERT INTO "project_category" ("id", "project_id", "name", "planned", "sort_order")
SELECT gen_random_uuid(), p."id", 'Budget global', p."target", -1
FROM "project" p
WHERE p."target" > 0
  AND NOT EXISTS (
    SELECT 1 FROM "project_category" c
    WHERE c."project_id" = p."id" AND c."deleted_at" IS NULL AND c."planned" > 0
  );
