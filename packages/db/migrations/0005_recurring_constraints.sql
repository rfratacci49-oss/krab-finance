ALTER TABLE "recurring_rule" ALTER COLUMN "start_date" DROP DEFAULT;--> statement-breakpoint
-- Ajout manuel (relu) : lignes antérieures à la phase 6 rattachées à une règle sans échéance.
UPDATE "transaction" SET "occurrence_date" = "date" WHERE "recurring_rule_id" IS NOT NULL AND "occurrence_date" IS NULL;--> statement-breakpoint
ALTER TABLE "transaction" ADD CONSTRAINT "transaction_recurring_occurrence_check" CHECK ("transaction"."recurring_rule_id" IS NULL OR "transaction"."occurrence_date" IS NOT NULL);