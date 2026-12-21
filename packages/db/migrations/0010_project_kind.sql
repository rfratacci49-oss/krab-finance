CREATE TYPE "public"."project_kind" AS ENUM('project', 'envelope');--> statement-breakpoint
ALTER TABLE "project" ADD COLUMN "kind" "project_kind" DEFAULT 'project' NOT NULL;--> statement-breakpoint
ALTER TABLE "project" ADD CONSTRAINT "project_envelope_no_end" CHECK ("project"."kind" = 'project' OR "project"."end_date" IS NULL);