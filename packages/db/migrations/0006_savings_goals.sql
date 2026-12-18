CREATE TABLE "savings_goal" (
	"id" uuid PRIMARY KEY NOT NULL,
	"user_id" text NOT NULL,
	"name" text NOT NULL,
	"target_amount" bigint NOT NULL,
	"currency" char(3) DEFAULT 'EUR' NOT NULL,
	"target_date" date,
	"account_id" uuid,
	"manual_amount" bigint,
	"project_id" uuid,
	"priority" integer DEFAULT 0 NOT NULL,
	"color" text,
	"icon" text,
	"archived_at" timestamp with time zone,
	"completed_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"deleted_at" timestamp with time zone,
	CONSTRAINT "savings_goal_target_positive" CHECK ("savings_goal"."target_amount" > 0),
	CONSTRAINT "savings_goal_manual_check" CHECK ("savings_goal"."manual_amount" IS NULL OR ("savings_goal"."manual_amount" >= 0 AND "savings_goal"."account_id" IS NULL))
);
--> statement-breakpoint
ALTER TABLE "savings_goal" ADD CONSTRAINT "savings_goal_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "savings_goal" ADD CONSTRAINT "savings_goal_account_id_account_id_fk" FOREIGN KEY ("account_id") REFERENCES "public"."account"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "savings_goal" ADD CONSTRAINT "savings_goal_project_id_project_id_fk" FOREIGN KEY ("project_id") REFERENCES "public"."project"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "savings_goal_user_id_priority_index" ON "savings_goal" USING btree ("user_id","priority");--> statement-breakpoint
CREATE INDEX "savings_goal_account_id_index" ON "savings_goal" USING btree ("account_id");