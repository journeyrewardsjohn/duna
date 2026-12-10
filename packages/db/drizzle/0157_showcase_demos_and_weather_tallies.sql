CREATE TABLE "conditions_month_tallies" (
	"location_key" varchar(64) NOT NULL,
	"month" varchar(7) NOT NULL,
	"warm_days" integer NOT NULL,
	"snow_days" integer NOT NULL,
	"days_counted" integer NOT NULL,
	"through_date" date NOT NULL,
	"provider" varchar(12) NOT NULL,
	"fetched_at" timestamp with time zone NOT NULL,
	CONSTRAINT "conditions_month_tallies_location_key_month_pk" PRIMARY KEY("location_key","month"),
	CONSTRAINT "conditions_month_tallies_provider_valid" CHECK ("conditions_month_tallies"."provider" IN ('tomorrow-io', 'noaa', 'computed')),
	CONSTRAINT "conditions_month_tallies_counts_valid" CHECK ("conditions_month_tallies"."warm_days" BETWEEN 0 AND "conditions_month_tallies"."days_counted" AND "conditions_month_tallies"."snow_days" BETWEEN 0 AND "conditions_month_tallies"."days_counted" AND "conditions_month_tallies"."days_counted" BETWEEN 0 AND 31)
);
--> statement-breakpoint
ALTER TABLE "organizations" DROP CONSTRAINT "organization_demo_kind_valid";--> statement-breakpoint
ALTER TABLE "organizations" ADD COLUMN "demo_source_organization_id" uuid;--> statement-breakpoint
ALTER TABLE "organizations" ADD CONSTRAINT "organizations_demo_source_organization_id_organizations_id_fk" FOREIGN KEY ("demo_source_organization_id") REFERENCES "public"."organizations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "organization_demo_source_unique" ON "organizations" USING btree ("demo_source_organization_id") WHERE "organizations"."demo_kind" = 'showcase';--> statement-breakpoint
ALTER TABLE "organizations" ADD CONSTRAINT "organization_demo_source_matches_kind" CHECK (("organizations"."demo_kind" IS NOT DISTINCT FROM 'showcase') = ("organizations"."demo_source_organization_id" IS NOT NULL));--> statement-breakpoint
ALTER TABLE "organizations" ADD CONSTRAINT "organization_demo_kind_valid" CHECK ("organizations"."demo_kind" IS NULL OR "organizations"."demo_kind" IN ('instance', 'showcase'));