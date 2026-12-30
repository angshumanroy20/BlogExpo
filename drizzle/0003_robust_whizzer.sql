CREATE TABLE "categories" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"site_id" uuid NOT NULL,
	"parent_id" uuid,
	"name" text NOT NULL,
	"slug" text NOT NULL,
	"description" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "categories_site_id_id_uidx" UNIQUE("site_id","id")
);
--> statement-breakpoint
CREATE TABLE "comments" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"site_id" uuid NOT NULL,
	"post_id" uuid NOT NULL,
	"parent_id" uuid,
	"author_user_id" uuid,
	"author_name" text NOT NULL,
	"author_email" text,
	"body" text NOT NULL,
	"status" text DEFAULT 'pending' NOT NULL,
	"deleted_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "comments_status_check" CHECK ("comments"."status" IN ('pending', 'approved', 'spam'))
);
--> statement-breakpoint
CREATE TABLE "media" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"site_id" uuid NOT NULL,
	"uploaded_by_user_id" uuid,
	"storage_key" text NOT NULL,
	"mime_type" text NOT NULL,
	"size_bytes" bigint NOT NULL,
	"width" integer,
	"height" integer,
	"alt_text" text DEFAULT '' NOT NULL,
	"status" text DEFAULT 'pending' NOT NULL,
	"deleted_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "media_site_id_id_uidx" UNIQUE("site_id","id"),
	CONSTRAINT "media_status_check" CHECK ("media"."status" IN ('pending', 'ready', 'failed')),
	CONSTRAINT "media_size_positive_check" CHECK ("media"."size_bytes" > 0),
	CONSTRAINT "media_mime_check" CHECK ("media"."mime_type" IN ('image/jpeg', 'image/png', 'image/webp', 'image/avif'))
);
--> statement-breakpoint
CREATE TABLE "pages" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"site_id" uuid NOT NULL,
	"author_id" uuid,
	"title" text NOT NULL,
	"slug" text NOT NULL,
	"content_json" jsonb NOT NULL,
	"status" text DEFAULT 'draft' NOT NULL,
	"cover_media_id" uuid,
	"show_in_nav" boolean DEFAULT false NOT NULL,
	"nav_order" integer DEFAULT 0 NOT NULL,
	"seo_title" text,
	"seo_description" text,
	"canonical_url" text,
	"no_index" boolean DEFAULT false NOT NULL,
	"published_at" timestamp with time zone,
	"deleted_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "pages_site_id_id_uidx" UNIQUE("site_id","id"),
	CONSTRAINT "pages_status_check" CHECK ("pages"."status" IN ('draft', 'published', 'archived'))
);
--> statement-breakpoint
CREATE TABLE "post_categories" (
	"site_id" uuid NOT NULL,
	"post_id" uuid NOT NULL,
	"category_id" uuid NOT NULL,
	CONSTRAINT "post_categories_site_id_post_id_category_id_pk" PRIMARY KEY("site_id","post_id","category_id")
);
--> statement-breakpoint
CREATE TABLE "post_tags" (
	"site_id" uuid NOT NULL,
	"post_id" uuid NOT NULL,
	"tag_id" uuid NOT NULL,
	CONSTRAINT "post_tags_site_id_post_id_tag_id_pk" PRIMARY KEY("site_id","post_id","tag_id")
);
--> statement-breakpoint
CREATE TABLE "redirects" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"site_id" uuid NOT NULL,
	"from_path" text NOT NULL,
	"to_path" text NOT NULL,
	"status_code" integer DEFAULT 301 NOT NULL,
	"hit_count" bigint DEFAULT 0 NOT NULL,
	"is_active" boolean DEFAULT true NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "redirects_status_code_check" CHECK ("redirects"."status_code" IN (301, 302, 307, 308)),
	CONSTRAINT "redirects_from_path_slash_check" CHECK ("redirects"."from_path" LIKE '/%')
);
--> statement-breakpoint
CREATE TABLE "revisions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"site_id" uuid NOT NULL,
	"post_id" uuid,
	"page_id" uuid,
	"version" integer NOT NULL,
	"editor_user_id" uuid,
	"title" text NOT NULL,
	"slug" text NOT NULL,
	"excerpt" text,
	"content_json" jsonb NOT NULL,
	"change_summary" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "revisions_exactly_one_target_check" CHECK ((CASE WHEN "revisions"."post_id" IS NOT NULL THEN 1 ELSE 0 END) + (CASE WHEN "revisions"."page_id" IS NOT NULL THEN 1 ELSE 0 END) = 1),
	CONSTRAINT "revisions_version_positive_check" CHECK ("revisions"."version" >= 1)
);
--> statement-breakpoint
CREATE TABLE "subscribers" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"site_id" uuid NOT NULL,
	"email" text NOT NULL,
	"name" text,
	"status" text DEFAULT 'pending' NOT NULL,
	"verification_token_hash" text,
	"unsubscribe_token_hash" text NOT NULL,
	"confirmed_at" timestamp with time zone,
	"unsubscribed_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "subscribers_status_check" CHECK ("subscribers"."status" IN ('pending', 'active', 'unsubscribed', 'bounced'))
);
--> statement-breakpoint
CREATE TABLE "tags" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"site_id" uuid NOT NULL,
	"name" text NOT NULL,
	"slug" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "tags_site_id_id_uidx" UNIQUE("site_id","id")
);
--> statement-breakpoint
ALTER TABLE "posts" DROP CONSTRAINT "posts_status_check";--> statement-breakpoint
ALTER TABLE "posts" DROP CONSTRAINT "posts_author_id_user_id_fk";
--> statement-breakpoint
DROP INDEX "posts_site_slug_uidx";--> statement-breakpoint
DROP INDEX "posts_site_status_published_idx";--> statement-breakpoint
ALTER TABLE "posts" ALTER COLUMN "author_id" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "posts" ADD COLUMN "cover_media_id" uuid;--> statement-breakpoint
ALTER TABLE "posts" ADD COLUMN "canonical_url" text;--> statement-breakpoint
ALTER TABLE "posts" ADD COLUMN "og_image_media_id" uuid;--> statement-breakpoint
ALTER TABLE "posts" ADD COLUMN "no_index" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "posts" ADD COLUMN "scheduled_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "posts" ADD COLUMN "deleted_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "sites" ADD COLUMN "deleted_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "posts" ADD CONSTRAINT "posts_site_id_id_uidx" UNIQUE("site_id","id");--> statement-breakpoint
ALTER TABLE "categories" ADD CONSTRAINT "categories_site_id_sites_id_fk" FOREIGN KEY ("site_id") REFERENCES "public"."sites"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "categories" ADD CONSTRAINT "categories_parent_id_categories_id_fk" FOREIGN KEY ("parent_id") REFERENCES "public"."categories"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "comments" ADD CONSTRAINT "comments_site_id_sites_id_fk" FOREIGN KEY ("site_id") REFERENCES "public"."sites"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "comments" ADD CONSTRAINT "comments_parent_id_comments_id_fk" FOREIGN KEY ("parent_id") REFERENCES "public"."comments"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "comments" ADD CONSTRAINT "comments_author_user_id_user_id_fk" FOREIGN KEY ("author_user_id") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "comments" ADD CONSTRAINT "comments_site_post_fk" FOREIGN KEY ("site_id","post_id") REFERENCES "public"."posts"("site_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "media" ADD CONSTRAINT "media_site_id_sites_id_fk" FOREIGN KEY ("site_id") REFERENCES "public"."sites"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "media" ADD CONSTRAINT "media_uploaded_by_user_id_user_id_fk" FOREIGN KEY ("uploaded_by_user_id") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "pages" ADD CONSTRAINT "pages_site_id_sites_id_fk" FOREIGN KEY ("site_id") REFERENCES "public"."sites"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "pages" ADD CONSTRAINT "pages_author_id_user_id_fk" FOREIGN KEY ("author_id") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "pages" ADD CONSTRAINT "pages_site_cover_media_fk" FOREIGN KEY ("site_id","cover_media_id") REFERENCES "public"."media"("site_id","id") ON DELETE set null ("cover_media_id") ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "post_categories" ADD CONSTRAINT "post_categories_site_id_sites_id_fk" FOREIGN KEY ("site_id") REFERENCES "public"."sites"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "post_categories" ADD CONSTRAINT "post_categories_site_post_fk" FOREIGN KEY ("site_id","post_id") REFERENCES "public"."posts"("site_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "post_categories" ADD CONSTRAINT "post_categories_site_category_fk" FOREIGN KEY ("site_id","category_id") REFERENCES "public"."categories"("site_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "post_tags" ADD CONSTRAINT "post_tags_site_id_sites_id_fk" FOREIGN KEY ("site_id") REFERENCES "public"."sites"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "post_tags" ADD CONSTRAINT "post_tags_site_post_fk" FOREIGN KEY ("site_id","post_id") REFERENCES "public"."posts"("site_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "post_tags" ADD CONSTRAINT "post_tags_site_tag_fk" FOREIGN KEY ("site_id","tag_id") REFERENCES "public"."tags"("site_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "redirects" ADD CONSTRAINT "redirects_site_id_sites_id_fk" FOREIGN KEY ("site_id") REFERENCES "public"."sites"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "revisions" ADD CONSTRAINT "revisions_site_id_sites_id_fk" FOREIGN KEY ("site_id") REFERENCES "public"."sites"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "revisions" ADD CONSTRAINT "revisions_editor_user_id_user_id_fk" FOREIGN KEY ("editor_user_id") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "revisions" ADD CONSTRAINT "revisions_site_post_fk" FOREIGN KEY ("site_id","post_id") REFERENCES "public"."posts"("site_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "revisions" ADD CONSTRAINT "revisions_site_page_fk" FOREIGN KEY ("site_id","page_id") REFERENCES "public"."pages"("site_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "subscribers" ADD CONSTRAINT "subscribers_site_id_sites_id_fk" FOREIGN KEY ("site_id") REFERENCES "public"."sites"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "tags" ADD CONSTRAINT "tags_site_id_sites_id_fk" FOREIGN KEY ("site_id") REFERENCES "public"."sites"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "categories_site_slug_uidx" ON "categories" USING btree ("site_id","slug");--> statement-breakpoint
CREATE INDEX "categories_site_parent_idx" ON "categories" USING btree ("site_id","parent_id");--> statement-breakpoint
CREATE INDEX "comments_site_post_status_created_idx" ON "comments" USING btree ("site_id","post_id","status","created_at") WHERE "comments"."deleted_at" IS NULL;--> statement-breakpoint
CREATE INDEX "comments_site_status_created_idx" ON "comments" USING btree ("site_id","status","created_at");--> statement-breakpoint
CREATE UNIQUE INDEX "media_storage_key_uidx" ON "media" USING btree ("storage_key");--> statement-breakpoint
CREATE INDEX "media_site_status_created_idx" ON "media" USING btree ("site_id","status","created_at");--> statement-breakpoint
CREATE UNIQUE INDEX "pages_site_slug_active_uidx" ON "pages" USING btree ("site_id","slug") WHERE "pages"."deleted_at" IS NULL;--> statement-breakpoint
CREATE INDEX "pages_site_nav_idx" ON "pages" USING btree ("site_id","show_in_nav","nav_order");--> statement-breakpoint
CREATE INDEX "pages_site_status_idx" ON "pages" USING btree ("site_id","status");--> statement-breakpoint
CREATE INDEX "post_categories_site_category_idx" ON "post_categories" USING btree ("site_id","category_id");--> statement-breakpoint
CREATE INDEX "post_tags_site_tag_idx" ON "post_tags" USING btree ("site_id","tag_id");--> statement-breakpoint
CREATE UNIQUE INDEX "redirects_site_from_path_uidx" ON "redirects" USING btree ("site_id","from_path");--> statement-breakpoint
CREATE INDEX "redirects_site_active_idx" ON "redirects" USING btree ("site_id","is_active");--> statement-breakpoint
CREATE UNIQUE INDEX "revisions_site_post_version_uidx" ON "revisions" USING btree ("site_id","post_id","version") WHERE "revisions"."post_id" IS NOT NULL;--> statement-breakpoint
CREATE UNIQUE INDEX "revisions_site_page_version_uidx" ON "revisions" USING btree ("site_id","page_id","version") WHERE "revisions"."page_id" IS NOT NULL;--> statement-breakpoint
CREATE INDEX "revisions_site_post_created_idx" ON "revisions" USING btree ("site_id","post_id","created_at");--> statement-breakpoint
CREATE INDEX "revisions_site_page_created_idx" ON "revisions" USING btree ("site_id","page_id","created_at");--> statement-breakpoint
CREATE UNIQUE INDEX "subscribers_site_email_uidx" ON "subscribers" USING btree ("site_id","email");--> statement-breakpoint
CREATE INDEX "subscribers_site_status_idx" ON "subscribers" USING btree ("site_id","status");--> statement-breakpoint
CREATE UNIQUE INDEX "tags_site_slug_uidx" ON "tags" USING btree ("site_id","slug");--> statement-breakpoint
ALTER TABLE "posts" ADD CONSTRAINT "posts_site_cover_media_fk" FOREIGN KEY ("site_id","cover_media_id") REFERENCES "public"."media"("site_id","id") ON DELETE set null ("cover_media_id") ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "posts" ADD CONSTRAINT "posts_site_og_media_fk" FOREIGN KEY ("site_id","og_image_media_id") REFERENCES "public"."media"("site_id","id") ON DELETE set null ("og_image_media_id") ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "posts" ADD CONSTRAINT "posts_author_id_user_id_fk" FOREIGN KEY ("author_id") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "posts_site_slug_active_uidx" ON "posts" USING btree ("site_id","slug") WHERE "posts"."deleted_at" IS NULL;--> statement-breakpoint
CREATE INDEX "posts_site_scheduled_idx" ON "posts" USING btree ("status","scheduled_at") WHERE "posts"."status" = 'scheduled' AND "posts"."deleted_at" IS NULL;--> statement-breakpoint
CREATE INDEX "posts_site_status_published_idx" ON "posts" USING btree ("site_id","status","published_at") WHERE "posts"."deleted_at" IS NULL;--> statement-breakpoint
ALTER TABLE "posts" ADD CONSTRAINT "posts_scheduled_at_check" CHECK ("posts"."status" <> 'scheduled' OR "posts"."scheduled_at" IS NOT NULL);--> statement-breakpoint
ALTER TABLE "posts" ADD CONSTRAINT "posts_published_at_check" CHECK ("posts"."status" <> 'published' OR "posts"."published_at" IS NOT NULL);--> statement-breakpoint
ALTER TABLE "posts" ADD CONSTRAINT "posts_status_check" CHECK ("posts"."status" IN ('draft', 'in_review', 'scheduled', 'published', 'archived'));--> statement-breakpoint
ALTER TABLE "site_members" ADD CONSTRAINT "site_members_role_check" CHECK ("site_members"."role" IN ('owner', 'admin', 'editor', 'author'));