CREATE TABLE "processor_refunds" (
	"stripe_refund_id" varchar(128) PRIMARY KEY NOT NULL,
	"stripe_payment_intent_id" varchar(128) NOT NULL,
	"amount_minor" bigint NOT NULL,
	"currency" varchar(3) NOT NULL,
	"status" varchar(24) NOT NULL,
	"stated_at" timestamp with time zone NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "processor_refund_amount_valid" CHECK ("processor_refunds"."amount_minor" >= 0)
);
--> statement-breakpoint
ALTER TABLE "refund_records" ADD COLUMN "idempotency_key" varchar(160);--> statement-breakpoint
CREATE INDEX "processor_refund_payment_intent_idx" ON "processor_refunds" USING btree ("stripe_payment_intent_id");--> statement-breakpoint
ALTER TABLE "refund_records" ADD CONSTRAINT "refund_records_idempotency_key_unique" UNIQUE("idempotency_key");