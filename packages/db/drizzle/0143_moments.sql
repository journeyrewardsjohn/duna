CREATE TABLE "moment_views" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"person_id" uuid NOT NULL,
	"moment_key" varchar(160) NOT NULL,
	"surface" varchar(12) NOT NULL,
	"seen_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "moment_views_surface_valid" CHECK ("moment_views"."surface" IN ('player', 'pro', 'hq', 'web'))
);
--> statement-breakpoint
CREATE TABLE "outcome_shares" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"token" varchar(64) NOT NULL,
	"owner_person_id" uuid NOT NULL,
	"created_by_person_id" uuid NOT NULL,
	"moment_key" varchar(160) NOT NULL,
	"kind" varchar(32) NOT NULL,
	"organization_id" uuid,
	"card" jsonb NOT NULL,
	"options" jsonb DEFAULT '{"showRating":false,"hideOpponents":false}'::jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"revoked_at" timestamp with time zone,
	"revoked_by_person_id" uuid,
	CONSTRAINT "outcome_shares_token_shape" CHECK ("outcome_shares"."token" ~ '^[A-Za-z0-9_-]{22,64}$'),
	CONSTRAINT "outcome_shares_revocation_valid" CHECK ("outcome_shares"."revoked_by_person_id" IS NULL OR "outcome_shares"."revoked_at" IS NOT NULL)
);
--> statement-breakpoint
ALTER TABLE "moment_views" ADD CONSTRAINT "moment_views_person_id_people_id_fk" FOREIGN KEY ("person_id") REFERENCES "public"."people"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "outcome_shares" ADD CONSTRAINT "outcome_shares_owner_person_id_people_id_fk" FOREIGN KEY ("owner_person_id") REFERENCES "public"."people"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "outcome_shares" ADD CONSTRAINT "outcome_shares_created_by_person_id_people_id_fk" FOREIGN KEY ("created_by_person_id") REFERENCES "public"."people"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "outcome_shares" ADD CONSTRAINT "outcome_shares_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "outcome_shares" ADD CONSTRAINT "outcome_shares_revoked_by_person_id_people_id_fk" FOREIGN KEY ("revoked_by_person_id") REFERENCES "public"."people"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "moment_views_person_key_unique" ON "moment_views" USING btree ("person_id","moment_key");--> statement-breakpoint
CREATE UNIQUE INDEX "outcome_shares_token_unique" ON "outcome_shares" USING btree ("token");--> statement-breakpoint
CREATE UNIQUE INDEX "outcome_shares_owner_key_active_unique" ON "outcome_shares" USING btree ("owner_person_id","moment_key") WHERE "outcome_shares"."revoked_at" IS NULL;--> statement-breakpoint
CREATE INDEX "outcome_shares_owner_idx" ON "outcome_shares" USING btree ("owner_person_id","created_at");