CREATE TABLE "club_player_profile_values" (
	"profile_id" uuid NOT NULL,
	"field_id" uuid NOT NULL,
	"value" varchar(1000) NOT NULL,
	"updated_by_person_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "club_player_profile_values_profile_id_field_id_pk" PRIMARY KEY("profile_id","field_id"),
	CONSTRAINT "club_player_profile_value_filled" CHECK (char_length("club_player_profile_values"."value") >= 1)
);
--> statement-breakpoint
CREATE TABLE "club_player_profiles" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" uuid NOT NULL,
	"person_id" uuid NOT NULL,
	"jersey_number" integer,
	"position" varchar(40),
	"headline" varchar(120),
	"photo_url" text,
	"film_url" text,
	"asked" jsonb,
	"asked_at" timestamp with time zone,
	"shared" jsonb,
	"shared_at" timestamp with time zone,
	"declined_at" timestamp with time zone,
	"answered_by_person_id" uuid,
	"left_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "club_player_profile_jersey_valid" CHECK ("club_player_profiles"."jersey_number" IS NULL OR "club_player_profiles"."jersey_number" BETWEEN 0 AND 99),
	CONSTRAINT "club_player_profile_asked_shape" CHECK (("club_player_profiles"."asked" IS NULL) = ("club_player_profiles"."asked_at" IS NULL)),
	CONSTRAINT "club_player_profile_shared_shape" CHECK (("club_player_profiles"."shared" IS NULL) = ("club_player_profiles"."shared_at" IS NULL)),
	CONSTRAINT "club_player_profile_left_is_private" CHECK ("club_player_profiles"."left_at" IS NULL OR ("club_player_profiles"."asked" IS NULL AND "club_player_profiles"."shared" IS NULL))
);
--> statement-breakpoint
CREATE TABLE "club_profile_fields" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" uuid NOT NULL,
	"label" varchar(60) NOT NULL,
	"help" varchar(160),
	"kind" varchar(12) NOT NULL,
	"options" text[] DEFAULT '{}'::text[] NOT NULL,
	"unit" varchar(12),
	"filled_by" varchar(8) NOT NULL,
	"audience" varchar(8) NOT NULL,
	"position" integer DEFAULT 0 NOT NULL,
	"retired_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "club_profile_field_label_shape" CHECK (char_length("club_profile_fields"."label") BETWEEN 1 AND 60),
	CONSTRAINT "club_profile_field_kind_valid" CHECK ("club_profile_fields"."kind" IN ('short-text', 'long-text', 'number', 'choice', 'link')),
	CONSTRAINT "club_profile_field_filled_by_valid" CHECK ("club_profile_fields"."filled_by" IN ('player', 'staff')),
	CONSTRAINT "club_profile_field_audience_valid" CHECK ("club_profile_fields"."audience" IN ('staff', 'family', 'public')),
	CONSTRAINT "club_profile_field_player_sees_own" CHECK ("club_profile_fields"."filled_by" = 'staff' OR "club_profile_fields"."audience" <> 'staff'),
	CONSTRAINT "club_profile_field_options_valid" CHECK (("club_profile_fields"."kind" = 'choice') = (cardinality("club_profile_fields"."options") BETWEEN 2 AND 20))
);
--> statement-breakpoint
ALTER TABLE "club_player_profile_values" ADD CONSTRAINT "club_player_profile_values_profile_id_club_player_profiles_id_fk" FOREIGN KEY ("profile_id") REFERENCES "public"."club_player_profiles"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "club_player_profile_values" ADD CONSTRAINT "club_player_profile_values_field_id_club_profile_fields_id_fk" FOREIGN KEY ("field_id") REFERENCES "public"."club_profile_fields"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "club_player_profile_values" ADD CONSTRAINT "club_player_profile_values_updated_by_person_id_people_id_fk" FOREIGN KEY ("updated_by_person_id") REFERENCES "public"."people"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "club_player_profiles" ADD CONSTRAINT "club_player_profiles_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "club_player_profiles" ADD CONSTRAINT "club_player_profiles_person_id_people_id_fk" FOREIGN KEY ("person_id") REFERENCES "public"."people"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "club_player_profiles" ADD CONSTRAINT "club_player_profiles_answered_by_person_id_people_id_fk" FOREIGN KEY ("answered_by_person_id") REFERENCES "public"."people"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "club_profile_fields" ADD CONSTRAINT "club_profile_fields_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "club_player_profile_value_field_idx" ON "club_player_profile_values" USING btree ("field_id");--> statement-breakpoint
CREATE UNIQUE INDEX "club_player_profile_unique" ON "club_player_profiles" USING btree ("organization_id","person_id");--> statement-breakpoint
CREATE INDEX "club_player_profile_person_idx" ON "club_player_profiles" USING btree ("person_id");--> statement-breakpoint
CREATE INDEX "club_profile_field_org_idx" ON "club_profile_fields" USING btree ("organization_id","position");