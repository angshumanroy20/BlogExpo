CREATE TABLE "ai_usage_logs" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"site_id" uuid NOT NULL,
	"user_id" uuid NOT NULL,
	"feature" text NOT NULL,
	"provider" text NOT NULL,
	"model" text NOT NULL,
	"status" text DEFAULT 'succeeded' NOT NULL,
	"prompt_tokens" integer DEFAULT 0 NOT NULL,
	"completion_tokens" integer DEFAULT 0 NOT NULL,
	"estimated_cost_microusd" integer DEFAULT 0 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "ai_usage_logs_feature_check" CHECK ("ai_usage_logs"."feature" IN ('title_ideas', 'outline', 'grammar_fixes', 'meta_description', 'alt_text')),
	CONSTRAINT "ai_usage_logs_status_check" CHECK ("ai_usage_logs"."status" IN ('succeeded', 'failed')),
	CONSTRAINT "ai_usage_logs_prompt_tokens_nonneg_check" CHECK ("ai_usage_logs"."prompt_tokens" >= 0),
	CONSTRAINT "ai_usage_logs_completion_tokens_nonneg_check" CHECK ("ai_usage_logs"."completion_tokens" >= 0),
	CONSTRAINT "ai_usage_logs_cost_nonneg_check" CHECK ("ai_usage_logs"."estimated_cost_microusd" >= 0)
);
--> statement-breakpoint
ALTER TABLE "ai_usage_logs" ADD CONSTRAINT "ai_usage_logs_site_id_sites_id_fk" FOREIGN KEY ("site_id") REFERENCES "public"."sites"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ai_usage_logs" ADD CONSTRAINT "ai_usage_logs_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "ai_usage_logs_site_user_created_idx" ON "ai_usage_logs" USING btree ("site_id","user_id","created_at");--> statement-breakpoint
CREATE INDEX "ai_usage_logs_user_created_idx" ON "ai_usage_logs" USING btree ("user_id","created_at");--> statement-breakpoint
CREATE INDEX "ai_usage_logs_site_created_idx" ON "ai_usage_logs" USING btree ("site_id","created_at");