CREATE TABLE "payment_webhook_events" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"provider" text NOT NULL,
	"event_id" text NOT NULL,
	"event_type" text NOT NULL,
	"site_id" uuid,
	"processed_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "membership_plans" ADD COLUMN "razorpay_plan_id" text;--> statement-breakpoint
ALTER TABLE "memberships" ADD COLUMN "razorpay_customer_id" text;--> statement-breakpoint
ALTER TABLE "memberships" ADD COLUMN "razorpay_subscription_id" text;--> statement-breakpoint
ALTER TABLE "payment_webhook_events" ADD CONSTRAINT "payment_webhook_events_site_id_sites_id_fk" FOREIGN KEY ("site_id") REFERENCES "public"."sites"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "payment_webhook_events_provider_event_uidx" ON "payment_webhook_events" USING btree ("provider","event_id");--> statement-breakpoint
CREATE UNIQUE INDEX "memberships_razorpay_subscription_uidx" ON "memberships" USING btree ("razorpay_subscription_id") WHERE "memberships"."razorpay_subscription_id" IS NOT NULL;