-- Projets : le budget fixe (`project.target`) laisse place aux dépenses prévues.
-- 1. Les montants prévus absents ou négatifs valent 0 (NOT NULL et CHECK >= 0 dans la migration suivante).
UPDATE "project_category" SET "planned" = 0 WHERE "planned" IS NULL OR "planned" < 0;
--> statement-breakpoint
-- 2. Le budget d'un projet devient la somme de ses dépenses prévues. Pour qu'il ne baisse pas, la part
--    de l'ancien budget cible non couverte par des dépenses prévues devient une dépense prévue
--    « Budget global ».
INSERT INTO "project_category" ("id", "project_id", "name", "planned", "sort_order")
SELECT gen_random_uuid(), p."id", 'Budget global', p."target" - coalesce(s."total", 0), -1
FROM "project" p
LEFT JOIN (
  SELECT "project_id", sum("planned") AS "total"
  FROM "project_category"
  WHERE "deleted_at" IS NULL
  GROUP BY "project_id"
) s ON s."project_id" = p."id"
WHERE p."target" > coalesce(s."total", 0);
