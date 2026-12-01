CREATE TABLE "apple_notifications" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"notification_id" varchar(64) NOT NULL,
	"notification_type" varchar(48) NOT NULL,
	"subtype" varchar(48),
	"environment" varchar(12) NOT NULL,
	"original_transaction_id" varchar(64),
	"outcome" varchar(12) NOT NULL,
	"signed_at" timestamp with time zone NOT NULL,
	"received_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "apple_notification_environment_valid" CHECK ("apple_notifications"."environment" IN ('sandbox', 'production')),
	CONSTRAINT "apple_notification_outcome_valid" CHECK ("apple_notifications"."outcome" IN ('applied', 'stale', 'ignored'))
);
--> statement-breakpoint
CREATE TABLE "apple_subscriptions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"person_id" uuid,
	"original_transaction_id" varchar(64) NOT NULL,
	"latest_transaction_id" varchar(64),
	"product_id" varchar(128) NOT NULL,
	"environment" varchar(12) NOT NULL,
	"status" varchar(16) NOT NULL,
	"purchased_at" timestamp with time zone,
	"expires_at" timestamp with time zone,
	"grace_period_expires_at" timestamp with time zone,
	"auto_renew" boolean DEFAULT true NOT NULL,
	"auto_renew_product_id" varchar(128),
	"price_increase_status" varchar(12),
	"revoked_at" timestamp with time zone,
	"app_account_token" uuid,
	"state_signed_at" timestamp with time zone NOT NULL,
	"last_notification_type" varchar(48),
	"last_notification_subtype" varchar(48),
	"last_notification_id" varchar(64),
	"last_notification_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "apple_subscription_environment_valid" CHECK ("apple_subscriptions"."environment" IN ('sandbox', 'production')),
	CONSTRAINT "apple_subscription_status_valid" CHECK ("apple_subscriptions"."status" IN ('active', 'grace_period', 'billing_retry', 'expired', 'refunded', 'revoked')),
	CONSTRAINT "apple_subscription_price_increase_valid" CHECK ("apple_subscriptions"."price_increase_status" IS NULL OR "apple_subscriptions"."price_increase_status" IN ('pending', 'accepted')),
	CONSTRAINT "apple_subscription_revoked_has_date" CHECK ("apple_subscriptions"."status" NOT IN ('refunded', 'revoked') OR "apple_subscriptions"."revoked_at" IS NOT NULL)
);
--> statement-breakpoint
ALTER TABLE "apple_subscriptions" ADD CONSTRAINT "apple_subscriptions_person_id_people_id_fk" FOREIGN KEY ("person_id") REFERENCES "public"."people"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "apple_notification_id_unique" ON "apple_notifications" USING btree ("notification_id");--> statement-breakpoint
CREATE INDEX "apple_notification_transaction_idx" ON "apple_notifications" USING btree ("original_transaction_id","signed_at");--> statement-breakpoint
CREATE UNIQUE INDEX "apple_subscription_original_transaction_unique" ON "apple_subscriptions" USING btree ("original_transaction_id");--> statement-breakpoint
CREATE INDEX "apple_subscription_person_idx" ON "apple_subscriptions" USING btree ("person_id","environment","status");