CREATE TABLE "import_jobs" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"site_id" uuid NOT NULL,
	"created_by_user_id" uuid,
	"source_filename" text NOT NULL,
	"status" text DEFAULT 'queued' NOT NULL,
	"total_items" integer DEFAULT 0 NOT NULL,
	"processed_items" integer DEFAULT 0 NOT NULL,
	"cursor_index" integer DEFAULT 0 NOT NULL,
	"payload_json" jsonb NOT NULL,
	"item_map_json" jsonb DEFAULT '{"categoryIds":{},"tagIds":{},"attachmentUrls":{},"postIds":{},"commentIds":{}}'::jsonb NOT NULL,
	"stats_json" jsonb DEFAULT '{"postsImported":0,"pagesImported":0,"categoriesImported":0,"tagsImported":0,"commentsImported":0,"imagesImported":0,"redirectsCreated":0,"skipped":0}'::jsonb NOT NULL,
	"report_json" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"locked_at" timestamp with time zone,
	"last_error" text,
	"completed_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "import_jobs_status_check" CHECK ("import_jobs"."status" IN ('queued', 'processing', 'paused', 'completed', 'failed'))
);
--> statement-breakpoint
ALTER TABLE "import_jobs" ADD CONSTRAINT "import_jobs_site_id_sites_id_fk" FOREIGN KEY ("site_id") REFERENCES "public"."sites"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "import_jobs" ADD CONSTRAINT "import_jobs_created_by_user_id_user_id_fk" FOREIGN KEY ("created_by_user_id") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "import_jobs_site_created_idx" ON "import_jobs" USING btree ("site_id","created_at");--> statement-breakpoint
CREATE INDEX "import_jobs_status_idx" ON "import_jobs" USING btree ("status","updated_at");