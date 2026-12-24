CREATE TABLE "college_accounts" (
	"organization_id" uuid PRIMARY KEY NOT NULL,
	"university_id" varchar(96) NOT NULL,
	"programs" text[] NOT NULL,
	"status" varchar(12) DEFAULT 'pending' NOT NULL,
	"staff_page_url" text,
	"role_title" varchar(80),
	"reviewed_by_person_id" uuid,
	"reviewed_at" timestamp with time zone,
	"review_note" varchar(300),
	"shares_interest" boolean DEFAULT true NOT NULL,
	"created_by_person_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "college_account_status_valid" CHECK ("college_accounts"."status" IN ('pending', 'verified', 'declined')),
	CONSTRAINT "college_account_programs_valid" CHECK (cardinality("college_accounts"."programs") >= 1 AND "college_accounts"."programs" <@ ARRAY['womens-indoor', 'mens-indoor', 'womens-beach']::text[]),
	CONSTRAINT "college_account_reviewed" CHECK (("college_accounts"."status" = 'pending') = ("college_accounts"."reviewed_at" IS NULL))
);
--> statement-breakpoint
CREATE TABLE "college_join_requests" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" uuid NOT NULL,
	"person_id" uuid NOT NULL,
	"message" varchar(300),
	"status" varchar(12) DEFAULT 'pending' NOT NULL,
	"answered_by_person_id" uuid,
	"answered_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "college_join_request_status_valid" CHECK ("college_join_requests"."status" IN ('pending', 'accepted', 'declined', 'withdrawn')),
	CONSTRAINT "college_join_request_answered" CHECK (("college_join_requests"."status" = 'pending') = ("college_join_requests"."answered_at" IS NULL))
);
--> statement-breakpoint
CREATE TABLE "recruiting_club_contacts" (
	"organization_id" uuid PRIMARY KEY NOT NULL,
	"name" varchar(120) NOT NULL,
	"title" varchar(80),
	"email" varchar(254) NOT NULL,
	"phone" varchar(24),
	"updated_by_person_id" uuid,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "recruiting_family_contacts" (
	"person_id" uuid NOT NULL,
	"whose" varchar(8) NOT NULL,
	"name" varchar(120),
	"email" varchar(254),
	"phone" varchar(20),
	"email_to_colleges" boolean DEFAULT false NOT NULL,
	"email_to_club" boolean DEFAULT false NOT NULL,
	"phone_to_colleges" boolean DEFAULT false NOT NULL,
	"phone_to_club" boolean DEFAULT false NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "recruiting_family_contacts_person_id_whose_pk" PRIMARY KEY("person_id","whose"),
	CONSTRAINT "recruiting_family_contact_whose_valid" CHECK ("recruiting_family_contacts"."whose" IN ('parent', 'player')),
	CONSTRAINT "recruiting_family_contact_shares_something" CHECK (("recruiting_family_contacts"."email" IS NOT NULL OR NOT ("recruiting_family_contacts"."email_to_colleges" OR "recruiting_family_contacts"."email_to_club")) AND ("recruiting_family_contacts"."phone" IS NOT NULL OR NOT ("recruiting_family_contacts"."phone_to_colleges" OR "recruiting_family_contacts"."phone_to_club")))
);
--> statement-breakpoint
CREATE TABLE "recruiting_favorites" (
	"organization_id" uuid NOT NULL,
	"person_id" uuid NOT NULL,
	"interest" varchar(12) DEFAULT 'watching' NOT NULL,
	"shared" boolean DEFAULT true NOT NULL,
	"note" varchar(2000),
	"created_by_person_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "recruiting_favorites_organization_id_person_id_pk" PRIMARY KEY("organization_id","person_id"),
	CONSTRAINT "recruiting_favorite_interest_valid" CHECK ("recruiting_favorites"."interest" IN ('watching', 'interested', 'priority', 'offer'))
);
--> statement-breakpoint
CREATE TABLE "recruiting_list_players" (
	"list_id" uuid NOT NULL,
	"person_id" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "recruiting_list_players_list_id_person_id_pk" PRIMARY KEY("list_id","person_id")
);
--> statement-breakpoint
CREATE TABLE "recruiting_lists" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" uuid NOT NULL,
	"name" varchar(60) NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "recruiting_profile_colleges" (
	"person_id" uuid NOT NULL,
	"university_id" varchar(96) NOT NULL,
	"rank" integer NOT NULL,
	"stage" varchar(12) DEFAULT 'interested' NOT NULL,
	"note" varchar(500),
	"visible_to_college" boolean DEFAULT true NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "recruiting_profile_colleges_person_id_university_id_pk" PRIMARY KEY("person_id","university_id"),
	CONSTRAINT "recruiting_profile_college_rank_valid" CHECK ("recruiting_profile_colleges"."rank" BETWEEN 1 AND 100),
	CONSTRAINT "recruiting_profile_college_stage_valid" CHECK ("recruiting_profile_colleges"."stage" IN ('interested', 'talking', 'visited', 'offer'))
);
--> statement-breakpoint
CREATE TABLE "recruiting_profiles" (
	"person_id" uuid PRIMARY KEY NOT NULL,
	"status" varchar(8) DEFAULT 'draft' NOT NULL,
	"programs" text[] DEFAULT '{}'::text[] NOT NULL,
	"positions" text[] DEFAULT '{}'::text[] NOT NULL,
	"home_country" varchar(2),
	"home_state" varchar(60),
	"gpa" numeric(3, 2),
	"standing_reach_mm" integer,
	"attack_touch_mm" integer,
	"block_touch_mm" integer,
	"academic_interests" varchar(160),
	"about" varchar(1000),
	"films" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"shares_schedule" boolean DEFAULT true NOT NULL,
	"shares_with_club" boolean DEFAULT true NOT NULL,
	"listed_publicly" boolean DEFAULT false NOT NULL,
	"club_organization_id" uuid,
	"contact_route" varchar(8) DEFAULT 'club' NOT NULL,
	"allowed_by_person_id" uuid,
	"allowed_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "recruiting_profile_status_valid" CHECK ("recruiting_profiles"."status" IN ('draft', 'live', 'paused')),
	CONSTRAINT "recruiting_profile_programs_valid" CHECK ("recruiting_profiles"."programs" <@ ARRAY['womens-indoor', 'mens-indoor', 'womens-beach']::text[]),
	CONSTRAINT "recruiting_profile_live_allowed" CHECK ("recruiting_profiles"."status" <> 'live' OR ("recruiting_profiles"."allowed_at" IS NOT NULL AND cardinality("recruiting_profiles"."programs") >= 1)),
	CONSTRAINT "recruiting_profile_gpa_valid" CHECK ("recruiting_profiles"."gpa" IS NULL OR "recruiting_profiles"."gpa" BETWEEN 0 AND 5),
	CONSTRAINT "recruiting_profile_contact_valid" CHECK ("recruiting_profiles"."contact_route" IN ('club', 'parent', 'player')),
	CONSTRAINT "recruiting_profile_country_shape" CHECK ("recruiting_profiles"."home_country" IS NULL OR "recruiting_profiles"."home_country" ~ '^[A-Z]{2}$'),
	CONSTRAINT "recruiting_profile_measures_valid" CHECK (coalesce("recruiting_profiles"."standing_reach_mm", 2000) BETWEEN 1000 AND 4500 AND coalesce("recruiting_profiles"."attack_touch_mm", 2000) BETWEEN 1000 AND 4500 AND coalesce("recruiting_profiles"."block_touch_mm", 2000) BETWEEN 1000 AND 4500)
);
--> statement-breakpoint
CREATE TABLE "recruiting_rule_checks" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"key" varchar(40) NOT NULL,
	"result" varchar(12) NOT NULL,
	"summary" varchar(2000) NOT NULL,
	"document_hashes" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"proposed_rulebook_id" uuid,
	"checked_at" timestamp with time zone NOT NULL,
	CONSTRAINT "recruiting_rule_check_result_valid" CHECK ("recruiting_rule_checks"."result" IN ('no-change', 'change-found', 'failed'))
);
--> statement-breakpoint
CREATE TABLE "recruiting_rulebooks" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"key" varchar(40) NOT NULL,
	"season_start" date NOT NULL,
	"content" jsonb NOT NULL,
	"status" varchar(12) DEFAULT 'proposed' NOT NULL,
	"summary" varchar(2000) NOT NULL,
	"sources" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"reviewed_by_person_id" uuid,
	"reviewed_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "recruiting_rulebook_status_valid" CHECK ("recruiting_rulebooks"."status" IN ('proposed', 'in-force', 'superseded', 'dismissed')),
	CONSTRAINT "recruiting_rulebook_person_approved" CHECK ("recruiting_rulebooks"."status" <> 'in-force' OR "recruiting_rulebooks"."reviewed_at" IS NOT NULL)
);
--> statement-breakpoint
CREATE TABLE "universities" (
	"id" varchar(96) PRIMARY KEY NOT NULL,
	"name" varchar(200) NOT NULL,
	"country_code" varchar(2) DEFAULT 'US' NOT NULL,
	"city" varchar(120),
	"state" varchar(60),
	"domains" text[] DEFAULT '{}'::text[] NOT NULL,
	"checked_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "university_country_shape" CHECK ("universities"."country_code" ~ '^[A-Z]{2}$')
);
--> statement-breakpoint
CREATE TABLE "university_programs" (
	"university_id" varchar(96) NOT NULL,
	"program" varchar(16) NOT NULL,
	"offered" boolean DEFAULT true NOT NULL,
	"governing_body" varchar(8),
	"division" varchar(3),
	"standing" varchar(12) DEFAULT 'listed' NOT NULL,
	"sources" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"checked_at" timestamp with time zone,
	"confirmed_by_person_id" uuid,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "university_programs_university_id_program_pk" PRIMARY KEY("university_id","program"),
	CONSTRAINT "university_program_valid" CHECK ("university_programs"."program" IN ('womens-indoor', 'mens-indoor', 'womens-beach')),
	CONSTRAINT "university_program_body_valid" CHECK ("university_programs"."governing_body" IS NULL OR "university_programs"."governing_body" IN ('ncaa', 'naia', 'njcaa', 'other')),
	CONSTRAINT "university_program_division_valid" CHECK ("university_programs"."division" IS NULL OR ("university_programs"."governing_body" IN ('ncaa', 'njcaa') AND "university_programs"."division" IN ('I', 'II', 'III'))),
	CONSTRAINT "university_program_standing_valid" CHECK ("university_programs"."standing" IN ('listed', 'checked', 'confirmed'))
);
--> statement-breakpoint
ALTER TABLE "college_accounts" ADD CONSTRAINT "college_accounts_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "college_accounts" ADD CONSTRAINT "college_accounts_university_id_universities_id_fk" FOREIGN KEY ("university_id") REFERENCES "public"."universities"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "college_accounts" ADD CONSTRAINT "college_accounts_reviewed_by_person_id_people_id_fk" FOREIGN KEY ("reviewed_by_person_id") REFERENCES "public"."people"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "college_accounts" ADD CONSTRAINT "college_accounts_created_by_person_id_people_id_fk" FOREIGN KEY ("created_by_person_id") REFERENCES "public"."people"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "college_join_requests" ADD CONSTRAINT "college_join_requests_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "college_join_requests" ADD CONSTRAINT "college_join_requests_person_id_people_id_fk" FOREIGN KEY ("person_id") REFERENCES "public"."people"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "college_join_requests" ADD CONSTRAINT "college_join_requests_answered_by_person_id_people_id_fk" FOREIGN KEY ("answered_by_person_id") REFERENCES "public"."people"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "recruiting_club_contacts" ADD CONSTRAINT "recruiting_club_contacts_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "recruiting_club_contacts" ADD CONSTRAINT "recruiting_club_contacts_updated_by_person_id_people_id_fk" FOREIGN KEY ("updated_by_person_id") REFERENCES "public"."people"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "recruiting_family_contacts" ADD CONSTRAINT "recruiting_family_contacts_person_id_people_id_fk" FOREIGN KEY ("person_id") REFERENCES "public"."people"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "recruiting_favorites" ADD CONSTRAINT "recruiting_favorites_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "recruiting_favorites" ADD CONSTRAINT "recruiting_favorites_person_id_people_id_fk" FOREIGN KEY ("person_id") REFERENCES "public"."people"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "recruiting_favorites" ADD CONSTRAINT "recruiting_favorites_created_by_person_id_people_id_fk" FOREIGN KEY ("created_by_person_id") REFERENCES "public"."people"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "recruiting_list_players" ADD CONSTRAINT "recruiting_list_players_list_id_recruiting_lists_id_fk" FOREIGN KEY ("list_id") REFERENCES "public"."recruiting_lists"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "recruiting_list_players" ADD CONSTRAINT "recruiting_list_players_person_id_people_id_fk" FOREIGN KEY ("person_id") REFERENCES "public"."people"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "recruiting_lists" ADD CONSTRAINT "recruiting_lists_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "recruiting_profile_colleges" ADD CONSTRAINT "recruiting_profile_colleges_person_id_people_id_fk" FOREIGN KEY ("person_id") REFERENCES "public"."people"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "recruiting_profile_colleges" ADD CONSTRAINT "recruiting_profile_colleges_university_id_universities_id_fk" FOREIGN KEY ("university_id") REFERENCES "public"."universities"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "recruiting_profiles" ADD CONSTRAINT "recruiting_profiles_person_id_people_id_fk" FOREIGN KEY ("person_id") REFERENCES "public"."people"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "recruiting_profiles" ADD CONSTRAINT "recruiting_profiles_club_organization_id_organizations_id_fk" FOREIGN KEY ("club_organization_id") REFERENCES "public"."organizations"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "recruiting_profiles" ADD CONSTRAINT "recruiting_profiles_allowed_by_person_id_people_id_fk" FOREIGN KEY ("allowed_by_person_id") REFERENCES "public"."people"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "recruiting_rule_checks" ADD CONSTRAINT "recruiting_rule_checks_proposed_rulebook_id_recruiting_rulebooks_id_fk" FOREIGN KEY ("proposed_rulebook_id") REFERENCES "public"."recruiting_rulebooks"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "recruiting_rulebooks" ADD CONSTRAINT "recruiting_rulebooks_reviewed_by_person_id_people_id_fk" FOREIGN KEY ("reviewed_by_person_id") REFERENCES "public"."people"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "university_programs" ADD CONSTRAINT "university_programs_university_id_universities_id_fk" FOREIGN KEY ("university_id") REFERENCES "public"."universities"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "university_programs" ADD CONSTRAINT "university_programs_confirmed_by_person_id_people_id_fk" FOREIGN KEY ("confirmed_by_person_id") REFERENCES "public"."people"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "college_account_university_idx" ON "college_accounts" USING btree ("university_id");--> statement-breakpoint
CREATE INDEX "college_account_status_idx" ON "college_accounts" USING btree ("status","created_at");--> statement-breakpoint
CREATE UNIQUE INDEX "college_join_request_open_unique" ON "college_join_requests" USING btree ("organization_id","person_id") WHERE "college_join_requests"."status" = 'pending';--> statement-breakpoint
CREATE INDEX "college_join_request_person_idx" ON "college_join_requests" USING btree ("person_id");--> statement-breakpoint
CREATE INDEX "recruiting_favorite_person_idx" ON "recruiting_favorites" USING btree ("person_id");--> statement-breakpoint
CREATE INDEX "recruiting_list_player_person_idx" ON "recruiting_list_players" USING btree ("person_id");--> statement-breakpoint
CREATE UNIQUE INDEX "recruiting_list_name_unique" ON "recruiting_lists" USING btree ("organization_id",lower("name"));--> statement-breakpoint
CREATE INDEX "recruiting_profile_college_university_idx" ON "recruiting_profile_colleges" USING btree ("university_id");--> statement-breakpoint
CREATE INDEX "recruiting_profile_live_idx" ON "recruiting_profiles" USING btree ("updated_at") WHERE "recruiting_profiles"."status" = 'live';--> statement-breakpoint
CREATE INDEX "recruiting_profile_club_idx" ON "recruiting_profiles" USING btree ("club_organization_id");--> statement-breakpoint
CREATE INDEX "recruiting_rule_check_key_idx" ON "recruiting_rule_checks" USING btree ("key","checked_at");--> statement-breakpoint
CREATE UNIQUE INDEX "recruiting_rulebook_in_force_unique" ON "recruiting_rulebooks" USING btree ("key","season_start") WHERE "recruiting_rulebooks"."status" = 'in-force';--> statement-breakpoint
CREATE INDEX "recruiting_rulebook_key_idx" ON "recruiting_rulebooks" USING btree ("key","created_at");