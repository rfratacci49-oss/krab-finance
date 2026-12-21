ALTER TABLE "budget_line" ADD COLUMN "project_id" uuid;--> statement-breakpoint
ALTER TABLE "budget_line" ADD CONSTRAINT "budget_line_project_id_project_id_fk" FOREIGN KEY ("project_id") REFERENCES "public"."project"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "budget_line_project_id_index" ON "budget_line" USING btree ("project_id");--> statement-breakpoint
ALTER TABLE "budget_line" ADD CONSTRAINT "budget_line_envelope_no_category" CHECK ("budget_line"."project_id" IS NULL OR "budget_line"."category_id" IS NULL);