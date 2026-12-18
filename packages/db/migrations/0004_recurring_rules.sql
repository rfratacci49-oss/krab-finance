ALTER TABLE "recurring_rule" ADD COLUMN "start_date" date DEFAULT CURRENT_DATE NOT NULL;--> statement-breakpoint
ALTER TABLE "transaction" ADD COLUMN "occurrence_date" date;--> statement-breakpoint
CREATE INDEX "recurring_rule_user_id_index" ON "recurring_rule" USING btree ("user_id");--> statement-breakpoint
CREATE UNIQUE INDEX "transaction_recurring_occurrence_unique" ON "transaction" USING btree ("recurring_rule_id","occurrence_date") WHERE "transaction"."recurring_rule_id" IS NOT NULL AND ("transaction"."type" <> 'transfer' OR "transaction"."amount" < 0);--> statement-breakpoint
ALTER TABLE "recurring_rule" ADD CONSTRAINT "recurring_rule_dates_check" CHECK ("recurring_rule"."end_date" IS NULL OR "recurring_rule"."end_date" >= "recurring_rule"."start_date");