CREATE TABLE "league_divisions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"season_id" uuid NOT NULL,
	"organization_id" uuid NOT NULL,
	"name" text NOT NULL,
	"sort_order" integer DEFAULT 0 NOT NULL,
	"max_teams" integer,
	"champion_team_id" uuid,
	"runner_up_team_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "league_division_max_teams_valid" CHECK ("league_divisions"."max_teams" IS NULL OR "league_divisions"."max_teams" >= 2)
);
--> statement-breakpoint
CREATE TABLE "league_fixtures" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"season_id" uuid NOT NULL,
	"organization_id" uuid NOT NULL,
	"division_id" uuid NOT NULL,
	"week_id" uuid NOT NULL,
	"phase" varchar(8) DEFAULT 'regular' NOT NULL,
	"round" integer NOT NULL,
	"bracket_match_key" varchar(128),
	"bracket_label" varchar(48),
	"team_a_id" uuid,
	"team_b_id" uuid,
	"court_label" varchar(64),
	"court_id" uuid,
	"starts_at" timestamp with time zone,
	"status" varchar(12) DEFAULT 'scheduled' NOT NULL,
	"sets" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"winner_team_id" uuid,
	"forfeit_team_id" uuid,
	"reported_by_person_id" uuid,
	"reported_by_team_id" uuid,
	"reported_at" timestamp with time zone,
	"disputed_by_person_id" uuid,
	"dispute_reason" text,
	"disputed_at" timestamp with time zone,
	"result_source" varchar(12),
	"finalized_by_person_id" uuid,
	"finalized_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "league_fixture_phase_valid" CHECK ("league_fixtures"."phase" IN ('regular', 'playoffs')),
	CONSTRAINT "league_fixture_status_valid" CHECK ("league_fixtures"."status" IN ('scheduled', 'reported', 'disputed', 'final', 'bye', 'cancelled')),
	CONSTRAINT "league_fixture_source_valid" CHECK ("league_fixtures"."result_source" IS NULL OR "league_fixtures"."result_source" IN ('players', 'operator', 'auto-accept')),
	CONSTRAINT "league_fixture_teams_differ" CHECK ("league_fixtures"."team_a_id" IS NULL OR "league_fixtures"."team_b_id" IS NULL OR "league_fixtures"."team_a_id" <> "league_fixtures"."team_b_id")
);
--> statement-breakpoint
CREATE TABLE "league_registrations" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"season_id" uuid NOT NULL,
	"division_id" uuid NOT NULL,
	"organization_id" uuid NOT NULL,
	"person_id" uuid NOT NULL,
	"team_id" uuid,
	"role" varchar(8) DEFAULT 'player' NOT NULL,
	"status" varchar(16) DEFAULT 'confirmed' NOT NULL,
	"order_id" uuid,
	"amount_minor" bigint DEFAULT 0 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "league_registration_status_valid" CHECK ("league_registrations"."status" IN ('pending-payment', 'confirmed', 'waitlisted', 'cancelled', 'refunded')),
	CONSTRAINT "league_registration_role_valid" CHECK ("league_registrations"."role" IN ('captain', 'player', 'sub'))
);
--> statement-breakpoint
CREATE TABLE "league_season_events" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"season_id" uuid NOT NULL,
	"organization_id" uuid NOT NULL,
	"action" varchar(32) NOT NULL,
	"from_status" varchar(24) NOT NULL,
	"to_status" varchar(24) NOT NULL,
	"week" integer DEFAULT 0 NOT NULL,
	"actor_person_id" uuid,
	"reason" text,
	"request_id" varchar(128) NOT NULL,
	"occurred_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "league_seasons" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" uuid NOT NULL,
	"legacy_session_id" uuid,
	"slug" varchar(96) NOT NULL,
	"name" text NOT NULL,
	"summary" text,
	"status" varchar(24) DEFAULT 'draft' NOT NULL,
	"format" varchar(16) DEFAULT 'fixed-teams' NOT NULL,
	"team_size" integer DEFAULT 2 NOT NULL,
	"weeks" integer NOT NULL,
	"current_week" integer DEFAULT 0 NOT NULL,
	"starts_on" date NOT NULL,
	"timezone" varchar(64) NOT NULL,
	"nights" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"venue_id" uuid,
	"courts" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"match_minutes" integer DEFAULT 45 NOT NULL,
	"rounds_per_week" integer DEFAULT 1 NOT NULL,
	"match_format" jsonb DEFAULT '{"sets":1,"pointsTo":21}'::jsonb NOT NULL,
	"price_minor" bigint DEFAULT 0 NOT NULL,
	"currency" varchar(3) DEFAULT 'USD' NOT NULL,
	"price_basis" varchar(8) DEFAULT 'team' NOT NULL,
	"roster_min" integer DEFAULT 2 NOT NULL,
	"roster_max" integer DEFAULT 3 NOT NULL,
	"subs_allowed" boolean DEFAULT true NOT NULL,
	"sub_approval_required" boolean DEFAULT true NOT NULL,
	"tiebreakers" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"playoff" jsonb,
	"registration_closes_at" timestamp with time zone,
	"catalog_item_id" uuid,
	"catalog_variant_id" uuid,
	"schedule_published_at" timestamp with time zone,
	"completed_at" timestamp with time zone,
	"cancelled_at" timestamp with time zone,
	"cancel_reason" text,
	"version" integer DEFAULT 1 NOT NULL,
	"created_by_person_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "league_season_status_valid" CHECK ("league_seasons"."status" IN ('draft', 'registration-open', 'registration-closed', 'scheduled', 'in-season', 'playoffs', 'completed', 'cancelled')),
	CONSTRAINT "league_season_format_valid" CHECK ("league_seasons"."format" IN ('fixed-teams', 'individual')),
	CONSTRAINT "league_season_price_basis_valid" CHECK ("league_seasons"."price_basis" IN ('team', 'player')),
	CONSTRAINT "league_season_currency_valid" CHECK ("league_seasons"."currency" ~ '^[A-Z]{3}$'),
	CONSTRAINT "league_season_numbers_valid" CHECK ("league_seasons"."weeks" BETWEEN 1 AND 52 AND "league_seasons"."current_week" BETWEEN 0 AND "league_seasons"."weeks" AND "league_seasons"."team_size" BETWEEN 1 AND 8 AND "league_seasons"."roster_min" >= 1 AND "league_seasons"."roster_max" >= "league_seasons"."roster_min" AND "league_seasons"."price_minor" >= 0 AND "league_seasons"."match_minutes" BETWEEN 10 AND 240 AND "league_seasons"."rounds_per_week" BETWEEN 1 AND 4)
);
--> statement-breakpoint
CREATE TABLE "league_subs" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"season_id" uuid NOT NULL,
	"organization_id" uuid NOT NULL,
	"week_id" uuid NOT NULL,
	"team_id" uuid NOT NULL,
	"person_id" uuid NOT NULL,
	"replaces_person_id" uuid,
	"status" varchar(12) DEFAULT 'requested' NOT NULL,
	"requested_by_person_id" uuid,
	"decided_by_person_id" uuid,
	"decided_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "league_sub_status_valid" CHECK ("league_subs"."status" IN ('requested', 'approved', 'declined'))
);
--> statement-breakpoint
CREATE TABLE "league_teams" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"season_id" uuid NOT NULL,
	"division_id" uuid NOT NULL,
	"organization_id" uuid NOT NULL,
	"name" varchar(80) NOT NULL,
	"captain_person_id" uuid,
	"status" varchar(16) DEFAULT 'registered' NOT NULL,
	"join_code" varchar(16) NOT NULL,
	"seed" integer,
	"registered_at" timestamp with time zone DEFAULT now() NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "league_team_status_valid" CHECK ("league_teams"."status" IN ('pending-payment', 'registered', 'waitlisted', 'withdrawn'))
);
--> statement-breakpoint
CREATE TABLE "league_weeks" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"season_id" uuid NOT NULL,
	"organization_id" uuid NOT NULL,
	"phase" varchar(8) DEFAULT 'regular' NOT NULL,
	"week_number" integer NOT NULL,
	"play_on" date NOT NULL,
	"original_play_on" date,
	"note" text,
	"reminded_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "league_week_phase_valid" CHECK ("league_weeks"."phase" IN ('regular', 'playoffs'))
);
--> statement-breakpoint
ALTER TABLE "league_divisions" ADD CONSTRAINT "league_divisions_season_id_league_seasons_id_fk" FOREIGN KEY ("season_id") REFERENCES "public"."league_seasons"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "league_divisions" ADD CONSTRAINT "league_divisions_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "league_fixtures" ADD CONSTRAINT "league_fixtures_season_id_league_seasons_id_fk" FOREIGN KEY ("season_id") REFERENCES "public"."league_seasons"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "league_fixtures" ADD CONSTRAINT "league_fixtures_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "league_fixtures" ADD CONSTRAINT "league_fixtures_division_id_league_divisions_id_fk" FOREIGN KEY ("division_id") REFERENCES "public"."league_divisions"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "league_fixtures" ADD CONSTRAINT "league_fixtures_week_id_league_weeks_id_fk" FOREIGN KEY ("week_id") REFERENCES "public"."league_weeks"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "league_fixtures" ADD CONSTRAINT "league_fixtures_team_a_id_league_teams_id_fk" FOREIGN KEY ("team_a_id") REFERENCES "public"."league_teams"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "league_fixtures" ADD CONSTRAINT "league_fixtures_team_b_id_league_teams_id_fk" FOREIGN KEY ("team_b_id") REFERENCES "public"."league_teams"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "league_fixtures" ADD CONSTRAINT "league_fixtures_court_id_courts_id_fk" FOREIGN KEY ("court_id") REFERENCES "public"."courts"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "league_fixtures" ADD CONSTRAINT "league_fixtures_reported_by_person_id_people_id_fk" FOREIGN KEY ("reported_by_person_id") REFERENCES "public"."people"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "league_fixtures" ADD CONSTRAINT "league_fixtures_disputed_by_person_id_people_id_fk" FOREIGN KEY ("disputed_by_person_id") REFERENCES "public"."people"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "league_fixtures" ADD CONSTRAINT "league_fixtures_finalized_by_person_id_people_id_fk" FOREIGN KEY ("finalized_by_person_id") REFERENCES "public"."people"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "league_registrations" ADD CONSTRAINT "league_registrations_season_id_league_seasons_id_fk" FOREIGN KEY ("season_id") REFERENCES "public"."league_seasons"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "league_registrations" ADD CONSTRAINT "league_registrations_division_id_league_divisions_id_fk" FOREIGN KEY ("division_id") REFERENCES "public"."league_divisions"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "league_registrations" ADD CONSTRAINT "league_registrations_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "league_registrations" ADD CONSTRAINT "league_registrations_person_id_people_id_fk" FOREIGN KEY ("person_id") REFERENCES "public"."people"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "league_registrations" ADD CONSTRAINT "league_registrations_team_id_league_teams_id_fk" FOREIGN KEY ("team_id") REFERENCES "public"."league_teams"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "league_registrations" ADD CONSTRAINT "league_registrations_order_id_orders_id_fk" FOREIGN KEY ("order_id") REFERENCES "public"."orders"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "league_season_events" ADD CONSTRAINT "league_season_events_season_id_league_seasons_id_fk" FOREIGN KEY ("season_id") REFERENCES "public"."league_seasons"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "league_season_events" ADD CONSTRAINT "league_season_events_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "league_season_events" ADD CONSTRAINT "league_season_events_actor_person_id_people_id_fk" FOREIGN KEY ("actor_person_id") REFERENCES "public"."people"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "league_seasons" ADD CONSTRAINT "league_seasons_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "league_seasons" ADD CONSTRAINT "league_seasons_legacy_session_id_sessions_id_fk" FOREIGN KEY ("legacy_session_id") REFERENCES "public"."sessions"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "league_seasons" ADD CONSTRAINT "league_seasons_venue_id_venues_id_fk" FOREIGN KEY ("venue_id") REFERENCES "public"."venues"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "league_seasons" ADD CONSTRAINT "league_seasons_catalog_item_id_catalog_items_id_fk" FOREIGN KEY ("catalog_item_id") REFERENCES "public"."catalog_items"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "league_seasons" ADD CONSTRAINT "league_seasons_catalog_variant_id_catalog_variants_id_fk" FOREIGN KEY ("catalog_variant_id") REFERENCES "public"."catalog_variants"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "league_seasons" ADD CONSTRAINT "league_seasons_created_by_person_id_people_id_fk" FOREIGN KEY ("created_by_person_id") REFERENCES "public"."people"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "league_subs" ADD CONSTRAINT "league_subs_season_id_league_seasons_id_fk" FOREIGN KEY ("season_id") REFERENCES "public"."league_seasons"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "league_subs" ADD CONSTRAINT "league_subs_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "league_subs" ADD CONSTRAINT "league_subs_week_id_league_weeks_id_fk" FOREIGN KEY ("week_id") REFERENCES "public"."league_weeks"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "league_subs" ADD CONSTRAINT "league_subs_team_id_league_teams_id_fk" FOREIGN KEY ("team_id") REFERENCES "public"."league_teams"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "league_subs" ADD CONSTRAINT "league_subs_person_id_people_id_fk" FOREIGN KEY ("person_id") REFERENCES "public"."people"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "league_subs" ADD CONSTRAINT "league_subs_replaces_person_id_people_id_fk" FOREIGN KEY ("replaces_person_id") REFERENCES "public"."people"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "league_subs" ADD CONSTRAINT "league_subs_requested_by_person_id_people_id_fk" FOREIGN KEY ("requested_by_person_id") REFERENCES "public"."people"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "league_subs" ADD CONSTRAINT "league_subs_decided_by_person_id_people_id_fk" FOREIGN KEY ("decided_by_person_id") REFERENCES "public"."people"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "league_teams" ADD CONSTRAINT "league_teams_season_id_league_seasons_id_fk" FOREIGN KEY ("season_id") REFERENCES "public"."league_seasons"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "league_teams" ADD CONSTRAINT "league_teams_division_id_league_divisions_id_fk" FOREIGN KEY ("division_id") REFERENCES "public"."league_divisions"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "league_teams" ADD CONSTRAINT "league_teams_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "league_teams" ADD CONSTRAINT "league_teams_captain_person_id_people_id_fk" FOREIGN KEY ("captain_person_id") REFERENCES "public"."people"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "league_weeks" ADD CONSTRAINT "league_weeks_season_id_league_seasons_id_fk" FOREIGN KEY ("season_id") REFERENCES "public"."league_seasons"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "league_weeks" ADD CONSTRAINT "league_weeks_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "league_division_season_idx" ON "league_divisions" USING btree ("season_id","sort_order");--> statement-breakpoint
CREATE INDEX "league_fixture_season_week_idx" ON "league_fixtures" USING btree ("season_id","week_id");--> statement-breakpoint
CREATE INDEX "league_fixture_team_a_idx" ON "league_fixtures" USING btree ("team_a_id");--> statement-breakpoint
CREATE INDEX "league_fixture_team_b_idx" ON "league_fixtures" USING btree ("team_b_id");--> statement-breakpoint
CREATE UNIQUE INDEX "league_fixture_bracket_match_unique" ON "league_fixtures" USING btree ("season_id","bracket_match_key") WHERE "league_fixtures"."bracket_match_key" IS NOT NULL;--> statement-breakpoint
CREATE UNIQUE INDEX "league_fixture_court_slot_unique" ON "league_fixtures" USING btree ("season_id","court_label","starts_at") WHERE "league_fixtures"."court_label" IS NOT NULL AND "league_fixtures"."starts_at" IS NOT NULL AND "league_fixtures"."status" <> 'cancelled';--> statement-breakpoint
CREATE UNIQUE INDEX "league_registration_active_person_unique" ON "league_registrations" USING btree ("season_id","person_id") WHERE "league_registrations"."status" NOT IN ('cancelled', 'refunded');--> statement-breakpoint
CREATE INDEX "league_registration_team_idx" ON "league_registrations" USING btree ("team_id");--> statement-breakpoint
CREATE INDEX "league_registration_order_idx" ON "league_registrations" USING btree ("order_id");--> statement-breakpoint
CREATE INDEX "league_registration_person_idx" ON "league_registrations" USING btree ("person_id");--> statement-breakpoint
CREATE INDEX "league_season_event_season_idx" ON "league_season_events" USING btree ("season_id","occurred_at");--> statement-breakpoint
CREATE UNIQUE INDEX "league_season_event_request_unique" ON "league_season_events" USING btree ("season_id","request_id");--> statement-breakpoint
CREATE UNIQUE INDEX "league_season_org_slug_unique" ON "league_seasons" USING btree ("organization_id","slug");--> statement-breakpoint
CREATE UNIQUE INDEX "league_season_legacy_session_unique" ON "league_seasons" USING btree ("legacy_session_id") WHERE "league_seasons"."legacy_session_id" IS NOT NULL;--> statement-breakpoint
CREATE INDEX "league_season_org_status_idx" ON "league_seasons" USING btree ("organization_id","status");--> statement-breakpoint
CREATE UNIQUE INDEX "league_sub_week_team_person_unique" ON "league_subs" USING btree ("week_id","team_id","person_id");--> statement-breakpoint
CREATE UNIQUE INDEX "league_team_division_name_unique" ON "league_teams" USING btree ("division_id",lower("name"));--> statement-breakpoint
CREATE UNIQUE INDEX "league_team_join_code_unique" ON "league_teams" USING btree ("season_id","join_code");--> statement-breakpoint
CREATE INDEX "league_team_season_status_idx" ON "league_teams" USING btree ("season_id","status");--> statement-breakpoint
CREATE UNIQUE INDEX "league_week_season_number_unique" ON "league_weeks" USING btree ("season_id","phase","week_number");--> statement-breakpoint
-- Single-session leagues (a program of kind 'league' with one session) become
-- league seasons: one season, one week, the session's divisions. The season
-- keeps the session's slug so the old event page can redirect to it.
INSERT INTO "league_seasons" ("organization_id", "legacy_session_id", "slug", "name", "summary", "status", "format", "team_size", "weeks", "current_week", "starts_on", "timezone", "nights", "venue_id", "price_minor", "currency", "price_basis", "created_at", "updated_at")
SELECT
  p."organization_id",
  s."id",
  s."slug",
  s."title",
  b."short_summary",
  CASE s."status"
    WHEN 'draft' THEN 'draft'
    WHEN 'published' THEN 'registration-open'
    WHEN 'registration-open' THEN 'registration-open'
    WHEN 'live' THEN 'in-season'
    WHEN 'weather-hold' THEN 'in-season'
    WHEN 'completed' THEN 'completed'
    ELSE 'cancelled'
  END,
  'fixed-teams',
  LEAST(GREATEST(COALESCE(d."team_size", 2), 1), 8),
  1,
  CASE WHEN s."status" IN ('live', 'weather-hold', 'completed') THEN 1 ELSE 0 END,
  (s."starts_at" AT TIME ZONE s."timezone")::date,
  s."timezone",
  COALESCE(
    (
      SELECT jsonb_agg(jsonb_build_object(
        'weekday', CASE night->>'day' WHEN 'sunday' THEN 0 WHEN 'monday' THEN 1 WHEN 'tuesday' THEN 2 WHEN 'wednesday' THEN 3 WHEN 'thursday' THEN 4 WHEN 'friday' THEN 5 ELSE 6 END,
        'startsAt', night->>'startsAt',
        'endsAt', night->>'endsAt'
      ))
      FROM jsonb_array_elements(CASE WHEN jsonb_typeof(b."recurrence"->'days') = 'array' THEN b."recurrence"->'days' ELSE '[]'::jsonb END) AS night
    ),
    jsonb_build_array(jsonb_build_object(
      'weekday', extract(dow FROM s."starts_at" AT TIME ZONE s."timezone")::int,
      'startsAt', to_char(s."starts_at" AT TIME ZONE s."timezone", 'HH24:MI'),
      'endsAt', to_char(s."ends_at" AT TIME ZONE s."timezone", 'HH24:MI')
    ))
  ),
  s."venue_id",
  GREATEST(COALESCE(d."entry_fee_minor", 0), 0),
  COALESCE(d."currency", 'USD'),
  CASE WHEN d."price_basis" = 'per-player' THEN 'player' ELSE 'team' END,
  s."created_at",
  now()
FROM "sessions" s
JOIN "programs" p ON p."id" = s."program_id"
LEFT JOIN "event_blueprints" b ON b."session_id" = s."id"
LEFT JOIN LATERAL (
  SELECT * FROM "divisions" dd WHERE dd."session_id" = s."id" ORDER BY dd."created_at" LIMIT 1
) d ON true
WHERE p."kind" = 'league'
  AND NOT EXISTS (SELECT 1 FROM "league_seasons" ls WHERE ls."legacy_session_id" = s."id")
ON CONFLICT DO NOTHING;--> statement-breakpoint
INSERT INTO "league_divisions" ("season_id", "organization_id", "name", "sort_order", "max_teams")
SELECT ls."id", ls."organization_id", d."name",
  (row_number() OVER (PARTITION BY ls."id" ORDER BY d."created_at", d."id") - 1)::int,
  CASE WHEN d."maximum_teams" >= 2 THEN d."maximum_teams" END
FROM "league_seasons" ls
JOIN "divisions" d ON d."session_id" = ls."legacy_session_id"
WHERE NOT EXISTS (SELECT 1 FROM "league_divisions" x WHERE x."season_id" = ls."id");--> statement-breakpoint
INSERT INTO "league_divisions" ("season_id", "organization_id", "name")
SELECT ls."id", ls."organization_id", 'Open'
FROM "league_seasons" ls
WHERE ls."legacy_session_id" IS NOT NULL
  AND NOT EXISTS (SELECT 1 FROM "league_divisions" x WHERE x."season_id" = ls."id");--> statement-breakpoint
-- The old single-session path is retired: a legacy league with no active
-- registration is closed so it can no longer be joined as an event. (The
-- production count when this was written: one, with no registrations.)
UPDATE "sessions" SET "status" = 'cancelled', "updated_at" = now()
WHERE "id" IN (SELECT "legacy_session_id" FROM "league_seasons" WHERE "legacy_session_id" IS NOT NULL)
  AND "status" NOT IN ('completed', 'cancelled')
  AND NOT EXISTS (
    SELECT 1 FROM "registrations" r
    WHERE r."session_id" = "sessions"."id" AND r."status" NOT IN ('cancelled', 'refunded')
  );--> statement-breakpoint
UPDATE "programs" SET "status" = 'cancelled', "updated_at" = now()
WHERE "kind" = 'league'
  AND "status" NOT IN ('completed', 'cancelled')
  AND NOT EXISTS (
    SELECT 1 FROM "sessions" s WHERE s."program_id" = "programs"."id" AND s."status" <> 'cancelled'
  );
