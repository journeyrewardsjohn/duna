CREATE TABLE "arrival_activity_updates" (
	"target_kind" varchar(24) NOT NULL,
	"target_id" uuid NOT NULL,
	"here" smallint NOT NULL,
	"next_minutes" smallint,
	"sent_at" timestamp with time zone NOT NULL,
	"expires_at" timestamp with time zone NOT NULL
);
--> statement-breakpoint
CREATE TABLE "arrival_etas" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" uuid NOT NULL,
	"person_id" uuid NOT NULL,
	"target_kind" varchar(24) NOT NULL,
	"target_id" uuid NOT NULL,
	"status" varchar(12) NOT NULL,
	"eta_minutes" smallint,
	"reported_at" timestamp with time zone NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "arrival_eta_status_valid" CHECK ("arrival_etas"."status" IN ('on-the-way', 'arrived')),
	CONSTRAINT "arrival_eta_target_kind_valid" CHECK ("arrival_etas"."target_kind" IN ('catalog-session', 'session', 'court-booking', 'match')),
	CONSTRAINT "arrival_eta_minutes_valid" CHECK (("arrival_etas"."status" = 'arrived' AND "arrival_etas"."eta_minutes" IS NULL) OR ("arrival_etas"."status" = 'on-the-way' AND "arrival_etas"."eta_minutes" IN (5, 10, 15, 20, 30, 45, 60)))
);
--> statement-breakpoint
CREATE TABLE "location_preferences" (
	"person_id" uuid PRIMARY KEY NOT NULL,
	"arrival_check_in" boolean DEFAULT false NOT NULL,
	"share_eta" boolean DEFAULT false NOT NULL,
	"nearby_suggestions" boolean DEFAULT false NOT NULL,
	"updated_by_person_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "nearby_areas" (
	"person_id" uuid PRIMARY KEY NOT NULL,
	"cell" varchar(16) NOT NULL,
	"reported_at" timestamp with time zone NOT NULL,
	"notified_cell" varchar(16),
	"notified_on" date,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "nearby_area_cell_shape" CHECK ("nearby_areas"."cell" ~ '^-?[0-9]{1,3}:-?[0-9]{1,3}$')
);
--> statement-breakpoint
ALTER TABLE "check_ins" DROP CONSTRAINT "check_in_method_valid";--> statement-breakpoint
ALTER TABLE "staff_arrivals" DROP CONSTRAINT "staff_arrival_method_valid";--> statement-breakpoint
ALTER TABLE "check_in_settings" ADD COLUMN "arrival_check_in" boolean DEFAULT true NOT NULL;--> statement-breakpoint
ALTER TABLE "check_in_settings" ADD COLUMN "arrival_radius_meters" integer DEFAULT 150 NOT NULL;--> statement-breakpoint
ALTER TABLE "arrival_etas" ADD CONSTRAINT "arrival_etas_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "arrival_etas" ADD CONSTRAINT "arrival_etas_person_id_people_id_fk" FOREIGN KEY ("person_id") REFERENCES "public"."people"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "location_preferences" ADD CONSTRAINT "location_preferences_person_id_people_id_fk" FOREIGN KEY ("person_id") REFERENCES "public"."people"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "location_preferences" ADD CONSTRAINT "location_preferences_updated_by_person_id_people_id_fk" FOREIGN KEY ("updated_by_person_id") REFERENCES "public"."people"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "nearby_areas" ADD CONSTRAINT "nearby_areas_person_id_people_id_fk" FOREIGN KEY ("person_id") REFERENCES "public"."people"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "arrival_activity_update_target_unique" ON "arrival_activity_updates" USING btree ("target_kind","target_id");--> statement-breakpoint
CREATE INDEX "arrival_activity_update_expires_idx" ON "arrival_activity_updates" USING btree ("expires_at");--> statement-breakpoint
CREATE UNIQUE INDEX "arrival_eta_person_target_unique" ON "arrival_etas" USING btree ("person_id","target_kind","target_id");--> statement-breakpoint
CREATE INDEX "arrival_eta_target_idx" ON "arrival_etas" USING btree ("organization_id","target_kind","target_id");--> statement-breakpoint
CREATE INDEX "arrival_eta_expires_idx" ON "arrival_etas" USING btree ("expires_at");--> statement-breakpoint
ALTER TABLE "check_in_settings" ADD CONSTRAINT "check_in_settings_arrival_radius_valid" CHECK ("check_in_settings"."arrival_radius_meters" BETWEEN 50 AND 1000);--> statement-breakpoint
ALTER TABLE "check_ins" ADD CONSTRAINT "check_in_method_valid" CHECK ("check_ins"."method" IN ('scanner', 'camera', 'search', 'typed-code', 'app', 'arrival'));--> statement-breakpoint
ALTER TABLE "staff_arrivals" ADD CONSTRAINT "staff_arrival_method_valid" CHECK ("staff_arrivals"."method" IN ('scanner', 'camera', 'search', 'typed-code', 'app', 'arrival'));