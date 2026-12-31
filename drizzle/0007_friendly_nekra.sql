CREATE TABLE "site_domains" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"site_id" uuid NOT NULL,
	"hostname" text NOT NULL,
	"is_primary" boolean DEFAULT false NOT NULL,
	"verification_token" text NOT NULL,
	"status" text DEFAULT 'pending_verification' NOT NULL,
	"ssl_status" text DEFAULT 'pending' NOT NULL,
	"ssl_provider" text DEFAULT 'manual' NOT NULL,
	"provider_domain_id" text,
	"last_error" text,
	"verified_at" timestamp with time zone,
	"last_checked_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "site_domains_hostname_unique" UNIQUE("hostname"),
	CONSTRAINT "site_domains_status_check" CHECK ("site_domains"."status" IN ('pending_verification', 'verified', 'active', 'failed')),
	CONSTRAINT "site_domains_ssl_status_check" CHECK ("site_domains"."ssl_status" IN ('pending', 'provisioning', 'active', 'error', 'manual')),
	CONSTRAINT "site_domains_ssl_provider_check" CHECK ("site_domains"."ssl_provider" IN ('vercel', 'cloudflare', 'manual'))
);
--> statement-breakpoint
ALTER TABLE "sites" ADD COLUMN "theme_config" jsonb;--> statement-breakpoint
ALTER TABLE "site_domains" ADD CONSTRAINT "site_domains_site_id_sites_id_fk" FOREIGN KEY ("site_id") REFERENCES "public"."sites"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "site_domains_site_status_idx" ON "site_domains" USING btree ("site_id","status");