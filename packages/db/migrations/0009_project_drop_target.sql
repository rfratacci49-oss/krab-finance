ALTER TABLE "project" DROP CONSTRAINT "project_target_positive";--> statement-breakpoint
ALTER TABLE "project_category" ALTER COLUMN "planned" SET DEFAULT 0;--> statement-breakpoint
ALTER TABLE "project_category" ALTER COLUMN "planned" SET NOT NULL;--> statement-breakpoint
CREATE INDEX "project_category_project_id_index" ON "project_category" USING btree ("project_id");--> statement-breakpoint
ALTER TABLE "project" DROP COLUMN "target";--> statement-breakpoint
ALTER TABLE "project_category" ADD CONSTRAINT "project_category_planned_positive" CHECK ("project_category"."planned" >= 0);