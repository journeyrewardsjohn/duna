CREATE TABLE "check_in_settings" (
	"organization_id" uuid PRIMARY KEY NOT NULL,
	"opens_minutes_before" integer DEFAULT 60 NOT NULL,
	"closes_minutes_after_end" integer DEFAULT 0 NOT NULL,
	"auto_confirm" boolean DEFAULT false NOT NULL,
	"auto_confirm_seconds" integer DEFAULT 3 NOT NULL,
	"self_check_in" boolean DEFAULT false NOT NULL,
	"updated_by_person_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "check_in_settings_window_valid" CHECK ("check_in_settings"."opens_minutes_before" BETWEEN 0 AND 240 AND "check_in_settings"."closes_minutes_after_end" BETWEEN 0 AND 240),
	CONSTRAINT "check_in_settings_countdown_valid" CHECK ("check_in_settings"."auto_confirm_seconds" BETWEEN 2 AND 10)
);
--> statement-breakpoint
CREATE TABLE "check_ins" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" uuid NOT NULL,
	"person_id" uuid NOT NULL,
	"target_kind" varchar(24) NOT NULL,
	"target_id" uuid NOT NULL,
	"target_title" text NOT NULL,
	"participation_id" uuid,
	"place_id" uuid,
	"surface" varchar(8) NOT NULL,
	"method" varchar(16) NOT NULL,
	"recorded_by_person_id" uuid NOT NULL,
	"overridden_blockers" text[] DEFAULT '{}'::text[] NOT NULL,
	"override_reason" text,
	"checked_in_at" timestamp with time zone NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "check_in_target_kind_valid" CHECK ("check_ins"."target_kind" IN ('catalog-session', 'session', 'court-booking', 'match', 'member-entry')),
	CONSTRAINT "check_in_surface_valid" CHECK ("check_ins"."surface" IN ('desk', 'pro', 'self')),
	CONSTRAINT "check_in_method_valid" CHECK ("check_ins"."method" IN ('scanner', 'camera', 'search', 'typed-code', 'app')),
	CONSTRAINT "check_in_override_reason_required" CHECK (cardinality("check_ins"."overridden_blockers") = 0 OR length(btrim(coalesce("check_ins"."override_reason", ''))) >= 3)
);
--> statement-breakpoint
CREATE TABLE "member_passes" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"person_id" uuid NOT NULL,
	"pass_key" varchar(26) NOT NULL,
	"signing_secret" varchar(64) NOT NULL,
	"status" varchar(16) DEFAULT 'active' NOT NULL,
	"issued_at" timestamp with time zone DEFAULT now() NOT NULL,
	"revoked_at" timestamp with time zone,
	"revoked_by_person_id" uuid,
	"revoke_reason" varchar(24),
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "member_pass_status_valid" CHECK ("member_passes"."status" IN ('active', 'revoked')),
	CONSTRAINT "member_pass_key_shape" CHECK ("member_passes"."pass_key" ~ '^[0-9A-HJKMNP-TV-Z]{26}$'),
	CONSTRAINT "member_pass_revocation_valid" CHECK (("member_passes"."status" = 'revoked') = ("member_passes"."revoked_at" IS NOT NULL)),
	CONSTRAINT "member_pass_revoke_reason_valid" CHECK ("member_passes"."revoke_reason" IS NULL OR "member_passes"."revoke_reason" IN ('lost', 'stolen', 'replaced', 'left-club'))
);
--> statement-breakpoint
CREATE TABLE "staff_arrivals" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" uuid NOT NULL,
	"person_id" uuid NOT NULL,
	"local_date" date NOT NULL,
	"arrived_at" timestamp with time zone NOT NULL,
	"place_id" uuid,
	"surface" varchar(8) NOT NULL,
	"method" varchar(16) NOT NULL,
	"recorded_by_person_id" uuid NOT NULL,
	"sessions" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "staff_arrival_surface_valid" CHECK ("staff_arrivals"."surface" IN ('desk', 'pro', 'self')),
	CONSTRAINT "staff_arrival_method_valid" CHECK ("staff_arrivals"."method" IN ('scanner', 'camera', 'search', 'typed-code', 'app'))
);
--> statement-breakpoint
ALTER TABLE "check_in_settings" ADD CONSTRAINT "check_in_settings_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "check_in_settings" ADD CONSTRAINT "check_in_settings_updated_by_person_id_people_id_fk" FOREIGN KEY ("updated_by_person_id") REFERENCES "public"."people"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "check_ins" ADD CONSTRAINT "check_ins_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "check_ins" ADD CONSTRAINT "check_ins_person_id_people_id_fk" FOREIGN KEY ("person_id") REFERENCES "public"."people"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "check_ins" ADD CONSTRAINT "check_ins_place_id_venues_id_fk" FOREIGN KEY ("place_id") REFERENCES "public"."venues"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "check_ins" ADD CONSTRAINT "check_ins_recorded_by_person_id_people_id_fk" FOREIGN KEY ("recorded_by_person_id") REFERENCES "public"."people"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "member_passes" ADD CONSTRAINT "member_passes_person_id_people_id_fk" FOREIGN KEY ("person_id") REFERENCES "public"."people"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "member_passes" ADD CONSTRAINT "member_passes_revoked_by_person_id_people_id_fk" FOREIGN KEY ("revoked_by_person_id") REFERENCES "public"."people"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "staff_arrivals" ADD CONSTRAINT "staff_arrivals_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "staff_arrivals" ADD CONSTRAINT "staff_arrivals_person_id_people_id_fk" FOREIGN KEY ("person_id") REFERENCES "public"."people"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "staff_arrivals" ADD CONSTRAINT "staff_arrivals_place_id_venues_id_fk" FOREIGN KEY ("place_id") REFERENCES "public"."venues"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "staff_arrivals" ADD CONSTRAINT "staff_arrivals_recorded_by_person_id_people_id_fk" FOREIGN KEY ("recorded_by_person_id") REFERENCES "public"."people"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "check_in_person_target_unique" ON "check_ins" USING btree ("organization_id","person_id","target_kind","target_id");--> statement-breakpoint
CREATE INDEX "check_in_org_time_idx" ON "check_ins" USING btree ("organization_id","checked_in_at");--> statement-breakpoint
CREATE UNIQUE INDEX "member_pass_key_unique" ON "member_passes" USING btree ("pass_key");--> statement-breakpoint
CREATE UNIQUE INDEX "member_pass_person_active_unique" ON "member_passes" USING btree ("person_id") WHERE "member_passes"."status" = 'active';--> statement-breakpoint
CREATE UNIQUE INDEX "staff_arrival_person_day_unique" ON "staff_arrivals" USING btree ("organization_id","person_id","local_date");--> statement-breakpoint
CREATE INDEX "staff_arrival_org_day_idx" ON "staff_arrivals" USING btree ("organization_id","local_date");