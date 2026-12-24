CREATE TABLE "club_team_members" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" uuid NOT NULL,
	"team_id" uuid NOT NULL,
	"person_id" uuid NOT NULL,
	"role" varchar(16) DEFAULT 'player' NOT NULL,
	"jersey_number" integer,
	"position" varchar(40),
	"is_captain" boolean DEFAULT false NOT NULL,
	"started_on" date NOT NULL,
	"ended_on" date,
	"end_reason" varchar(20),
	"source" varchar(16) DEFAULT 'staff' NOT NULL,
	"added_by_person_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "club_team_member_role_valid" CHECK ("club_team_members"."role" IN ('player', 'head-coach', 'assistant-coach', 'manager')),
	CONSTRAINT "club_team_member_source_valid" CHECK ("club_team_members"."source" IN ('staff', 'import', 'program', 'invitation')),
	CONSTRAINT "club_team_member_jersey_valid" CHECK ("club_team_members"."jersey_number" IS NULL OR ("club_team_members"."role" = 'player' AND "club_team_members"."jersey_number" BETWEEN 0 AND 99)),
	CONSTRAINT "club_team_member_captain_plays" CHECK (NOT "club_team_members"."is_captain" OR "club_team_members"."role" = 'player'),
	CONSTRAINT "club_team_member_dates_valid" CHECK ("club_team_members"."ended_on" IS NULL OR "club_team_members"."ended_on" >= "club_team_members"."started_on"),
	CONSTRAINT "club_team_member_end_reason_valid" CHECK (("club_team_members"."end_reason" IS NULL OR "club_team_members"."ended_on" IS NOT NULL) AND ("club_team_members"."end_reason" IS NULL OR "club_team_members"."end_reason" IN ('season-over', 'moved-team', 'left-club', 'graduated', 'added-by-mistake')))
);
--> statement-breakpoint
CREATE TABLE "club_teams" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" uuid NOT NULL,
	"name" varchar(80) NOT NULL,
	"kind" varchar(16) DEFAULT 'junior' NOT NULL,
	"discipline" varchar(12) NOT NULL,
	"gender" varchar(8),
	"age_limit" integer,
	"level" varchar(40),
	"colour_key" varchar(12),
	"external_code" varchar(32),
	"program_id" uuid,
	"training_team_id" uuid,
	"status" varchar(12) DEFAULT 'active' NOT NULL,
	"archived_at" timestamp with time zone,
	"created_by_person_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "club_team_name_filled" CHECK (length(trim("club_teams"."name")) > 0),
	CONSTRAINT "club_team_kind_valid" CHECK ("club_teams"."kind" IN ('junior', 'adult', 'school', 'college', 'professional')),
	CONSTRAINT "club_team_discipline_valid" CHECK ("club_teams"."discipline" IN ('indoor', 'beach-2s', 'beach-4s', 'beach-6s', 'grass')),
	CONSTRAINT "club_team_gender_valid" CHECK ("club_teams"."gender" IS NULL OR "club_teams"."gender" IN ('girls', 'boys', 'women', 'men', 'coed')),
	CONSTRAINT "club_team_age_limit_valid" CHECK ("club_teams"."age_limit" IS NULL OR "club_teams"."age_limit" BETWEEN 6 AND 23),
	CONSTRAINT "club_team_colour_valid" CHECK ("club_teams"."colour_key" IS NULL OR "club_teams"."colour_key" IN ('night', 'tide', 'reef', 'kelp', 'dune', 'hardwood', 'dusk', 'slate')),
	CONSTRAINT "club_team_status_valid" CHECK ("club_teams"."status" IN ('active', 'archived')),
	CONSTRAINT "club_team_archived_shape" CHECK (("club_teams"."status" = 'archived') = ("club_teams"."archived_at" IS NOT NULL))
);
--> statement-breakpoint
CREATE TABLE "player_athletics" (
	"person_id" uuid PRIMARY KEY NOT NULL,
	"hs_graduation_year" integer,
	"high_school_name" varchar(160),
	"commitment_status" varchar(16),
	"committed_college_name" varchar(160),
	"committed_college_id" varchar(96),
	"committed_on" date,
	"source" varchar(12) NOT NULL,
	"source_organization_id" uuid,
	"updated_by_person_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "player_athletics_graduation_valid" CHECK ("player_athletics"."hs_graduation_year" IS NULL OR "player_athletics"."hs_graduation_year" BETWEEN 1950 AND 2100),
	CONSTRAINT "player_athletics_commitment_valid" CHECK ("player_athletics"."commitment_status" IS NULL OR "player_athletics"."commitment_status" IN ('uncommitted', 'committed', 'signed')),
	CONSTRAINT "player_athletics_commitment_shape" CHECK ((coalesce("player_athletics"."commitment_status", 'uncommitted') <> 'uncommitted') = ("player_athletics"."committed_college_name" IS NOT NULL)),
	CONSTRAINT "player_athletics_college_id_named" CHECK ("player_athletics"."committed_college_id" IS NULL OR "player_athletics"."committed_college_name" IS NOT NULL),
	CONSTRAINT "player_athletics_source_valid" CHECK ("player_athletics"."source" IN ('club', 'player', 'guardian'))
);
--> statement-breakpoint
CREATE TABLE "club_entries" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"session_id" uuid NOT NULL,
	"host_organization_id" uuid NOT NULL,
	"organization_id" uuid,
	"club_name" varchar(120) NOT NULL,
	"club_website" text,
	"submitted_by_person_id" uuid NOT NULL,
	"order_id" uuid,
	"total_minor" integer NOT NULL,
	"currency" varchar(3) DEFAULT 'USD' NOT NULL,
	"idempotency_key" varchar(128) NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "club_entries_idempotency_key_unique" UNIQUE("idempotency_key"),
	CONSTRAINT "club_entry_total_valid" CHECK ("club_entries"."total_minor" >= 0),
	CONSTRAINT "club_entry_currency_valid" CHECK ("club_entries"."currency" ~ '^[A-Z]{3}$')
);
--> statement-breakpoint
CREATE TABLE "club_entry_players" (
	"entry_team_id" uuid NOT NULL,
	"person_id" uuid NOT NULL,
	"jersey_number" integer,
	"position" varchar(40),
	"is_captain" boolean DEFAULT false NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "club_entry_players_entry_team_id_person_id_pk" PRIMARY KEY("entry_team_id","person_id"),
	CONSTRAINT "club_entry_player_jersey_valid" CHECK ("club_entry_players"."jersey_number" IS NULL OR "club_entry_players"."jersey_number" BETWEEN 0 AND 99)
);
--> statement-breakpoint
CREATE TABLE "club_entry_teams" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"club_entry_id" uuid NOT NULL,
	"division_id" uuid NOT NULL,
	"registration_id" uuid NOT NULL,
	"club_team_id" uuid,
	"name" varchar(80) NOT NULL,
	"amount_minor" integer NOT NULL,
	"roster_submitted_at" timestamp with time zone,
	"withdrawn_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "club_entry_team_name_filled" CHECK (length(trim("club_entry_teams"."name")) > 0),
	CONSTRAINT "club_entry_team_amount_valid" CHECK ("club_entry_teams"."amount_minor" >= 0)
);
--> statement-breakpoint
CREATE TABLE "club_player_invitations" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" uuid NOT NULL,
	"club_entry_id" uuid,
	"club_team_id" uuid,
	"person_id" uuid NOT NULL,
	"recipient" varchar(12) NOT NULL,
	"email" text NOT NULL,
	"recipient_name" varchar(120),
	"matched_person_id" uuid,
	"token" varchar(64) NOT NULL,
	"status" varchar(12) DEFAULT 'queued' NOT NULL,
	"invited_by_person_id" uuid NOT NULL,
	"send_count" integer DEFAULT 0 NOT NULL,
	"last_sent_at" timestamp with time zone,
	"provider_message_id" varchar(160),
	"failure_reason" text,
	"claimed_by_person_id" uuid,
	"claimed_at" timestamp with time zone,
	"expires_at" timestamp with time zone NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "club_player_invitations_token_unique" UNIQUE("token"),
	CONSTRAINT "club_player_invitation_recipient_valid" CHECK ("club_player_invitations"."recipient" IN ('player', 'guardian')),
	CONSTRAINT "club_player_invitation_status_valid" CHECK ("club_player_invitations"."status" IN ('queued', 'sent', 'failed', 'claimed', 'cancelled')),
	CONSTRAINT "club_player_invitation_claimed_shape" CHECK (("club_player_invitations"."status" = 'claimed') = ("club_player_invitations"."claimed_at" IS NOT NULL)),
	CONSTRAINT "club_player_invitation_send_count_valid" CHECK ("club_player_invitations"."send_count" BETWEEN 0 AND 5)
);
--> statement-breakpoint
CREATE TABLE "club_roster_imports" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" uuid NOT NULL,
	"club_entry_id" uuid,
	"started_by_person_id" uuid NOT NULL,
	"status" varchar(12) NOT NULL,
	"sources" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"draft" jsonb,
	"version" integer DEFAULT 1 NOT NULL,
	"failure_reason" varchar(32),
	"result" jsonb,
	"applied_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "club_roster_import_status_valid" CHECK ("club_roster_imports"."status" IN ('reading', 'review', 'applied', 'failed', 'cancelled')),
	CONSTRAINT "club_roster_import_version_valid" CHECK ("club_roster_imports"."version" > 0),
	CONSTRAINT "club_roster_import_draft_cleared" CHECK ("club_roster_imports"."status" IN ('reading', 'review') OR "club_roster_imports"."draft" IS NULL)
);
--> statement-breakpoint
DROP INDEX "registration_session_person_unique";--> statement-breakpoint
DROP INDEX "registration_order_unique";--> statement-breakpoint
ALTER TABLE "registrations" ADD COLUMN "entered_by_club" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "setup_runs" ADD COLUMN "reading_allowed_by_person_id" uuid;--> statement-breakpoint
ALTER TABLE "setup_runs" ADD COLUMN "reading_allowed_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "club_team_members" ADD CONSTRAINT "club_team_members_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "club_team_members" ADD CONSTRAINT "club_team_members_team_id_club_teams_id_fk" FOREIGN KEY ("team_id") REFERENCES "public"."club_teams"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "club_team_members" ADD CONSTRAINT "club_team_members_person_id_people_id_fk" FOREIGN KEY ("person_id") REFERENCES "public"."people"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "club_team_members" ADD CONSTRAINT "club_team_members_added_by_person_id_people_id_fk" FOREIGN KEY ("added_by_person_id") REFERENCES "public"."people"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "club_teams" ADD CONSTRAINT "club_teams_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "club_teams" ADD CONSTRAINT "club_teams_program_id_training_programs_id_fk" FOREIGN KEY ("program_id") REFERENCES "public"."training_programs"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "club_teams" ADD CONSTRAINT "club_teams_training_team_id_training_teams_id_fk" FOREIGN KEY ("training_team_id") REFERENCES "public"."training_teams"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "club_teams" ADD CONSTRAINT "club_teams_created_by_person_id_people_id_fk" FOREIGN KEY ("created_by_person_id") REFERENCES "public"."people"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "player_athletics" ADD CONSTRAINT "player_athletics_person_id_people_id_fk" FOREIGN KEY ("person_id") REFERENCES "public"."people"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "player_athletics" ADD CONSTRAINT "player_athletics_source_organization_id_organizations_id_fk" FOREIGN KEY ("source_organization_id") REFERENCES "public"."organizations"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "player_athletics" ADD CONSTRAINT "player_athletics_updated_by_person_id_people_id_fk" FOREIGN KEY ("updated_by_person_id") REFERENCES "public"."people"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "club_entries" ADD CONSTRAINT "club_entries_session_id_sessions_id_fk" FOREIGN KEY ("session_id") REFERENCES "public"."sessions"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "club_entries" ADD CONSTRAINT "club_entries_host_organization_id_organizations_id_fk" FOREIGN KEY ("host_organization_id") REFERENCES "public"."organizations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "club_entries" ADD CONSTRAINT "club_entries_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "club_entries" ADD CONSTRAINT "club_entries_submitted_by_person_id_people_id_fk" FOREIGN KEY ("submitted_by_person_id") REFERENCES "public"."people"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "club_entries" ADD CONSTRAINT "club_entries_order_id_orders_id_fk" FOREIGN KEY ("order_id") REFERENCES "public"."orders"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "club_entry_players" ADD CONSTRAINT "club_entry_players_entry_team_id_club_entry_teams_id_fk" FOREIGN KEY ("entry_team_id") REFERENCES "public"."club_entry_teams"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "club_entry_players" ADD CONSTRAINT "club_entry_players_person_id_people_id_fk" FOREIGN KEY ("person_id") REFERENCES "public"."people"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "club_entry_teams" ADD CONSTRAINT "club_entry_teams_club_entry_id_club_entries_id_fk" FOREIGN KEY ("club_entry_id") REFERENCES "public"."club_entries"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "club_entry_teams" ADD CONSTRAINT "club_entry_teams_division_id_divisions_id_fk" FOREIGN KEY ("division_id") REFERENCES "public"."divisions"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "club_entry_teams" ADD CONSTRAINT "club_entry_teams_registration_id_registrations_id_fk" FOREIGN KEY ("registration_id") REFERENCES "public"."registrations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "club_entry_teams" ADD CONSTRAINT "club_entry_teams_club_team_id_club_teams_id_fk" FOREIGN KEY ("club_team_id") REFERENCES "public"."club_teams"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "club_player_invitations" ADD CONSTRAINT "club_player_invitations_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "club_player_invitations" ADD CONSTRAINT "club_player_invitations_club_entry_id_club_entries_id_fk" FOREIGN KEY ("club_entry_id") REFERENCES "public"."club_entries"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "club_player_invitations" ADD CONSTRAINT "club_player_invitations_club_team_id_club_teams_id_fk" FOREIGN KEY ("club_team_id") REFERENCES "public"."club_teams"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "club_player_invitations" ADD CONSTRAINT "club_player_invitations_person_id_people_id_fk" FOREIGN KEY ("person_id") REFERENCES "public"."people"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "club_player_invitations" ADD CONSTRAINT "club_player_invitations_matched_person_id_people_id_fk" FOREIGN KEY ("matched_person_id") REFERENCES "public"."people"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "club_player_invitations" ADD CONSTRAINT "club_player_invitations_invited_by_person_id_people_id_fk" FOREIGN KEY ("invited_by_person_id") REFERENCES "public"."people"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "club_player_invitations" ADD CONSTRAINT "club_player_invitations_claimed_by_person_id_people_id_fk" FOREIGN KEY ("claimed_by_person_id") REFERENCES "public"."people"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "club_roster_imports" ADD CONSTRAINT "club_roster_imports_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "club_roster_imports" ADD CONSTRAINT "club_roster_imports_club_entry_id_club_entries_id_fk" FOREIGN KEY ("club_entry_id") REFERENCES "public"."club_entries"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "club_roster_imports" ADD CONSTRAINT "club_roster_imports_started_by_person_id_people_id_fk" FOREIGN KEY ("started_by_person_id") REFERENCES "public"."people"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "club_team_member_team_idx" ON "club_team_members" USING btree ("team_id","started_on");--> statement-breakpoint
CREATE INDEX "club_team_member_person_idx" ON "club_team_members" USING btree ("person_id","started_on");--> statement-breakpoint
CREATE INDEX "club_team_member_org_idx" ON "club_team_members" USING btree ("organization_id");--> statement-breakpoint
CREATE UNIQUE INDEX "club_team_name_unique" ON "club_teams" USING btree ("organization_id",lower("name")) WHERE "club_teams"."status" = 'active';--> statement-breakpoint
CREATE UNIQUE INDEX "club_team_training_team_unique" ON "club_teams" USING btree ("training_team_id") WHERE "club_teams"."training_team_id" IS NOT NULL;--> statement-breakpoint
CREATE INDEX "club_team_program_idx" ON "club_teams" USING btree ("program_id");--> statement-breakpoint
CREATE INDEX "player_athletics_graduation_idx" ON "player_athletics" USING btree ("hs_graduation_year");--> statement-breakpoint
CREATE INDEX "club_entry_session_idx" ON "club_entries" USING btree ("session_id");--> statement-breakpoint
CREATE INDEX "club_entry_organization_idx" ON "club_entries" USING btree ("organization_id");--> statement-breakpoint
CREATE INDEX "club_entry_submitter_idx" ON "club_entries" USING btree ("submitted_by_person_id");--> statement-breakpoint
CREATE UNIQUE INDEX "club_entry_order_unique" ON "club_entries" USING btree ("order_id") WHERE "club_entries"."order_id" IS NOT NULL;--> statement-breakpoint
CREATE INDEX "club_entry_player_person_idx" ON "club_entry_players" USING btree ("person_id");--> statement-breakpoint
CREATE UNIQUE INDEX "club_entry_player_jersey_unique" ON "club_entry_players" USING btree ("entry_team_id","jersey_number") WHERE "club_entry_players"."jersey_number" IS NOT NULL;--> statement-breakpoint
CREATE UNIQUE INDEX "club_entry_team_registration_unique" ON "club_entry_teams" USING btree ("registration_id");--> statement-breakpoint
CREATE UNIQUE INDEX "club_entry_team_name_unique" ON "club_entry_teams" USING btree ("club_entry_id","division_id",lower("name"));--> statement-breakpoint
CREATE INDEX "club_entry_team_division_idx" ON "club_entry_teams" USING btree ("division_id");--> statement-breakpoint
CREATE INDEX "club_entry_team_club_team_idx" ON "club_entry_teams" USING btree ("club_team_id");--> statement-breakpoint
CREATE UNIQUE INDEX "club_player_invitation_address_unique" ON "club_player_invitations" USING btree ("organization_id","person_id",lower("email")) WHERE "club_player_invitations"."status" <> 'cancelled';--> statement-breakpoint
CREATE INDEX "club_player_invitation_due_idx" ON "club_player_invitations" USING btree ("created_at") WHERE "club_player_invitations"."status" = 'queued';--> statement-breakpoint
CREATE INDEX "club_player_invitation_entry_idx" ON "club_player_invitations" USING btree ("club_entry_id");--> statement-breakpoint
CREATE INDEX "club_player_invitation_person_idx" ON "club_player_invitations" USING btree ("person_id");--> statement-breakpoint
CREATE INDEX "club_roster_import_org_idx" ON "club_roster_imports" USING btree ("organization_id","created_at");--> statement-breakpoint
ALTER TABLE "setup_runs" ADD CONSTRAINT "setup_runs_reading_allowed_by_person_id_people_id_fk" FOREIGN KEY ("reading_allowed_by_person_id") REFERENCES "public"."people"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "registration_order_idx" ON "registrations" USING btree ("order_id");--> statement-breakpoint
CREATE UNIQUE INDEX "registration_session_person_unique" ON "registrations" USING btree ("session_id","person_id") WHERE NOT "registrations"."entered_by_club";--> statement-breakpoint
CREATE UNIQUE INDEX "registration_order_unique" ON "registrations" USING btree ("order_id") WHERE "registrations"."order_id" IS NOT NULL AND NOT "registrations"."entered_by_club";--> statement-breakpoint
-- One spell per person, team and role at a time; a jersey belongs to one
-- player on a team at a time. A spell that ends the day it starts is empty.
ALTER TABLE "club_team_members"
  ADD CONSTRAINT "club_team_member_no_overlap"
  EXCLUDE USING gist (
    "team_id" WITH =,
    "person_id" WITH =,
    "role" WITH =,
    daterange("started_on", "ended_on", '[)') WITH &&
  );--> statement-breakpoint
ALTER TABLE "club_team_members"
  ADD CONSTRAINT "club_team_member_jersey_free"
  EXCLUDE USING gist (
    "team_id" WITH =,
    "jersey_number" WITH =,
    daterange("started_on", "ended_on", '[)') WITH &&
  ) WHERE ("jersey_number" IS NOT NULL);--> statement-breakpoint
-- A director who entered teams can still register as a player: a club's
-- place is not that person's own registration.
CREATE OR REPLACE FUNCTION "duna_hold_session_registration"(
  p_session_id uuid,
  p_division_id uuid,
  p_subject_person_id uuid,
  p_actor_person_id uuid,
  p_order_id uuid,
  p_hold_expires_at timestamptz,
  p_eligibility_decision jsonb,
  p_eligibility_rule_version integer,
  p_trace_id text,
  p_ip_address text
)
RETURNS TABLE (
  registration_id uuid,
  result_status text,
  spots_remaining integer
)
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public, pg_temp
AS $function$
DECLARE
  v_session sessions%ROWTYPE;
  v_existing registrations%ROWTYPE;
  v_occupied integer;
  v_organization_id uuid;
BEGIN
  SELECT s.*
    INTO v_session
    FROM sessions AS s
   WHERE s.id = p_session_id
   FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION USING ERRCODE = 'P0001', MESSAGE = 'session_not_found';
  END IF;

  IF p_division_id IS NOT NULL
     AND NOT EXISTS (
       SELECT 1
         FROM divisions AS d
        WHERE d.id = p_division_id
          AND d.session_id = p_session_id
     ) THEN
    RAISE EXCEPTION USING ERRCODE = 'P0001', MESSAGE = 'division_not_found';
  END IF;

  IF v_session.status NOT IN ('published', 'registration-open') THEN
    RAISE EXCEPTION USING ERRCODE = 'P0001', MESSAGE = 'session_not_open';
  END IF;

  IF v_session.ends_at <= now() THEN
    RAISE EXCEPTION USING ERRCODE = 'P0001', MESSAGE = 'session_has_ended';
  END IF;

  IF COALESCE(p_eligibility_decision->>'status', '') <> 'eligible' THEN
    RAISE EXCEPTION USING ERRCODE = 'P0001', MESSAGE = 'registration_ineligible';
  END IF;

  UPDATE registrations
     SET status = 'cancelled',
         updated_at = now()
   WHERE session_id = p_session_id
     AND status = 'pending'
     AND hold_expires_at <= now();

  UPDATE orders
     SET status = 'cancelled',
         updated_at = now()
   WHERE id IN (
     SELECT r.order_id
       FROM registrations AS r
      WHERE r.session_id = p_session_id
        AND r.status = 'cancelled'
        AND r.hold_expires_at <= now()
        AND r.order_id IS NOT NULL
   )
     AND status IN ('draft', 'pending');

  SELECT r.*
    INTO v_existing
    FROM registrations AS r
   WHERE r.session_id = p_session_id
     AND r.person_id = p_subject_person_id
     AND NOT r.entered_by_club;

  SELECT count(*)::integer
    INTO v_occupied
    FROM registrations AS r
   WHERE r.session_id = p_session_id
     AND (
       r.status IN ('confirmed', 'checked-in')
       OR (r.status = 'pending' AND r.hold_expires_at > now())
     );

  IF v_existing.id IS NOT NULL
     AND v_existing.status IN ('confirmed', 'checked-in') THEN
    RETURN QUERY
      SELECT
        v_existing.id,
        'confirmed'::text,
        GREATEST(v_session.capacity - v_occupied, 0);
    RETURN;
  END IF;

  IF v_existing.id IS NOT NULL
     AND v_existing.status = 'pending'
     AND v_existing.hold_expires_at > now() THEN
    RETURN QUERY
      SELECT
        v_existing.id,
        'pending'::text,
        GREATEST(v_session.capacity - v_occupied, 0);
    RETURN;
  END IF;

  IF v_occupied >= v_session.capacity THEN
    IF v_existing.id IS NULL THEN
      INSERT INTO registrations (
        session_id,
        division_id,
        person_id,
        status,
        eligibility_decision,
        eligibility_rule_version
      )
      VALUES (
        p_session_id,
        p_division_id,
        p_subject_person_id,
        'waitlisted',
        p_eligibility_decision,
        p_eligibility_rule_version
      )
      RETURNING * INTO v_existing;
    ELSE
      UPDATE registrations
         SET division_id = p_division_id,
             status = 'waitlisted',
             eligibility_decision = p_eligibility_decision,
             eligibility_rule_version = p_eligibility_rule_version,
             order_id = NULL,
             hold_expires_at = NULL,
             checked_in_at = NULL,
             updated_at = now()
       WHERE id = v_existing.id
      RETURNING * INTO v_existing;
    END IF;

    INSERT INTO waitlist_entries (
      session_id,
      person_id,
      position,
      status
    )
    SELECT
      p_session_id,
      p_subject_person_id,
      COALESCE(max(w.position), 0) + 1,
      'waiting'
    FROM waitlist_entries AS w
    WHERE w.session_id = p_session_id
    ON CONFLICT (session_id, person_id) DO UPDATE
      SET status = 'waiting',
          updated_at = now();

    RETURN QUERY
      SELECT
        v_existing.id,
        'waitlisted'::text,
        0::integer;
    RETURN;
  END IF;

  IF v_existing.id IS NULL THEN
    INSERT INTO registrations (
      session_id,
      division_id,
      person_id,
      status,
      eligibility_decision,
      eligibility_rule_version,
      order_id,
      hold_expires_at
    )
    VALUES (
      p_session_id,
      p_division_id,
      p_subject_person_id,
      'pending',
      p_eligibility_decision,
      p_eligibility_rule_version,
      p_order_id,
      p_hold_expires_at
    )
    RETURNING * INTO v_existing;
  ELSE
    UPDATE registrations
       SET division_id = p_division_id,
           status = 'pending',
           eligibility_decision = p_eligibility_decision,
           eligibility_rule_version = p_eligibility_rule_version,
           order_id = p_order_id,
           hold_expires_at = p_hold_expires_at,
           checked_in_at = NULL,
           updated_at = now()
     WHERE id = v_existing.id
    RETURNING * INTO v_existing;

    DELETE FROM waitlist_entries
     WHERE session_id = p_session_id
       AND person_id = p_subject_person_id;
  END IF;

  SELECT COALESCE(p.organization_id, et.organization_id, v.organization_id)
    INTO v_organization_id
    FROM sessions AS s
    LEFT JOIN programs AS p ON p.id = s.program_id
    LEFT JOIN event_types AS et ON et.id = s.event_type_id
    LEFT JOIN venues AS v ON v.id = s.venue_id
   WHERE s.id = p_session_id;

  INSERT INTO audit_log (
    organization_id,
    actor_person_id,
    actor_type,
    action,
    entity_type,
    entity_id,
    reason,
    trace_id,
    ip_address
  )
  VALUES (
    v_organization_id,
    p_actor_person_id,
    'person',
    'registration.held',
    'registration',
    v_existing.id::text,
    'Capacity held while Stripe checkout is active.',
    p_trace_id,
    p_ip_address
  );

  RETURN QUERY
    SELECT
      v_existing.id,
      'pending'::text,
      GREATEST(v_session.capacity - v_occupied - 1, 0);
END;
$function$;--> statement-breakpoint
-- One order may now pay for several team places.
CREATE OR REPLACE FUNCTION "duna_project_order_payment"(
  p_order_id uuid,
  p_payment_intent_id text,
  p_charge_id text,
  p_paid_at timestamptz,
  p_trace_id text
)
RETURNS text
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public, pg_temp
AS $function$
DECLARE
  v_order orders%ROWTYPE;
  v_registration_count integer := 0;
  v_pickup_participant_count integer := 0;
  v_court_booking court_bookings%ROWTYPE;
  v_booking_participant court_booking_participants%ROWTYPE;
  v_ticket_count integer := 0;
  v_pending_ticket_count integer := 0;
  v_funded_amount integer := 0;
  v_paid_participants integer := 0;
  v_terms shared_booking_terms%ROWTYPE;
  v_owner_share boolean := false;
  v_invited_share boolean := false;
BEGIN
  SELECT o.*
    INTO v_order
    FROM orders AS o
   WHERE o.id = p_order_id
   FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION USING ERRCODE = 'P0001', MESSAGE = 'order_not_found';
  END IF;

  IF v_order.status = 'paid' THEN
    RETURN 'paid';
  END IF;

  IF v_order.status NOT IN ('draft', 'pending') THEN
    RAISE EXCEPTION USING ERRCODE = 'P0001', MESSAGE = 'order_not_payable';
  END IF;

  SELECT cb.*
    INTO v_court_booking
    FROM court_bookings AS cb
   WHERE cb.order_id = p_order_id
   FOR UPDATE;

  IF v_court_booking.id IS NULL THEN
    SELECT cbp.*
      INTO v_booking_participant
      FROM court_booking_participants AS cbp
     WHERE cbp.order_id = p_order_id
     FOR UPDATE;

    IF v_booking_participant.id IS NOT NULL THEN
      SELECT cb.*
        INTO v_court_booking
        FROM court_bookings AS cb
       WHERE cb.id = v_booking_participant.booking_id
       FOR UPDATE;
    END IF;
  END IF;

  -- Shared bookings under the owner guarantee (shared_booking_terms): the
  -- owner's own share confirms the court at once; an invited player's share
  -- is accepted while the booking is confirmed, until the late window ends.
  -- A split booking without terms keeps the rule it was made under.
  IF v_court_booking.id IS NOT NULL AND v_booking_participant.id IS NOT NULL THEN
    SELECT t.*
      INTO v_terms
      FROM shared_booking_terms AS t
     WHERE t.booking_id = v_court_booking.id;
    v_owner_share := v_terms.booking_id IS NOT NULL
      AND v_booking_participant.role = 'organizer';
    v_invited_share := v_terms.booking_id IS NOT NULL
      AND v_booking_participant.role <> 'organizer';
  END IF;

  IF v_invited_share THEN
    IF v_court_booking.status <> 'confirmed'
       OR p_paid_at > v_terms.late_pay_until THEN
      RAISE EXCEPTION USING ERRCODE = 'P0001', MESSAGE = 'court_booking_hold_expired';
    END IF;
  ELSIF v_court_booking.id IS NOT NULL
     AND (
       v_court_booking.status <> 'held'
       OR v_court_booking.hold_expires_at IS NULL
       OR v_court_booking.hold_expires_at < p_paid_at
     ) THEN
    RAISE EXCEPTION USING ERRCODE = 'P0001', MESSAGE = 'court_booking_hold_expired';
  END IF;

  UPDATE orders
     SET status = 'paid',
         stripe_payment_intent_id = p_payment_intent_id,
         updated_at = p_paid_at
   WHERE id = p_order_id;

  INSERT INTO payments (
    order_id,
    method,
    amount_minor,
    currency,
    stripe_charge_id,
    status,
    created_at,
    updated_at
  )
  VALUES (
    p_order_id,
    'stripe-checkout',
    v_order.total_minor,
    v_order.currency,
    p_charge_id,
    'succeeded',
    p_paid_at,
    p_paid_at
  )
  ON CONFLICT ("stripe_charge_id") DO NOTHING;

  UPDATE registrations
     SET status = 'confirmed',
         hold_expires_at = NULL,
         updated_at = p_paid_at
   WHERE order_id = p_order_id
     AND status = 'pending';
  GET DIAGNOSTICS v_registration_count = ROW_COUNT;

  UPDATE pickup_participants
     SET status = 'confirmed',
         hold_expires_at = NULL,
         updated_at = p_paid_at
   WHERE order_id = p_order_id
     AND status = 'pending';
  GET DIAGNOSTICS v_pickup_participant_count = ROW_COUNT;

  IF v_booking_participant.id IS NOT NULL THEN
    UPDATE court_booking_participants
       SET status = 'paid',
           paid_at = p_paid_at,
           accepted_at = COALESCE(accepted_at, p_paid_at),
           updated_at = p_paid_at
     WHERE id = v_booking_participant.id;

    SELECT
      COALESCE(sum(cbp.share_amount_minor), 0)::integer,
      count(*)::integer
      INTO v_funded_amount, v_paid_participants
      FROM court_booking_participants AS cbp
     WHERE cbp.booking_id = v_court_booking.id
       AND cbp.status = 'paid';

    UPDATE court_bookings
       SET funded_amount_minor = CASE
             -- After the deadline the owner may already have covered the
             -- unpaid shares; a late share never lowers what is funded.
             WHEN v_terms.booking_id IS NOT NULL
               THEN GREATEST(funded_amount_minor, LEAST(total_amount_minor, v_funded_amount))
             ELSE LEAST(total_amount_minor, v_funded_amount)
           END,
           status = CASE
             WHEN v_owner_share THEN 'confirmed'::booking_status
             WHEN v_invited_share THEN status
             WHEN v_funded_amount >= total_amount_minor
              AND v_paid_participants >= participant_target
               THEN 'confirmed'::booking_status
             ELSE status
           END,
           hold_expires_at = CASE
             WHEN v_owner_share THEN NULL
             WHEN v_invited_share THEN hold_expires_at
             WHEN v_funded_amount >= total_amount_minor
              AND v_paid_participants >= participant_target
               THEN NULL
             ELSE hold_expires_at
           END,
           updated_at = p_paid_at
     WHERE id = v_court_booking.id
     RETURNING * INTO v_court_booking;
  ELSE
    UPDATE court_bookings
       SET status = 'confirmed',
           funded_amount_minor = total_amount_minor,
           hold_expires_at = NULL,
           updated_at = p_paid_at
     WHERE order_id = p_order_id
       AND status = 'held'
    RETURNING * INTO v_court_booking;

    IF v_court_booking.id IS NOT NULL THEN
      UPDATE court_booking_participants
         SET status = CASE
               WHEN role = 'organizer' THEN 'paid'
               WHEN NOT v_court_booking.create_match
                AND status IN ('invited', 'accepted') THEN 'accepted'
               ELSE status
             END,
             paid_at = CASE
               WHEN role = 'organizer' THEN p_paid_at
               ELSE paid_at
             END,
             updated_at = p_paid_at
       WHERE booking_id = v_court_booking.id;
    END IF;
  END IF;

  UPDATE tickets AS t
     SET status = 'issued',
         updated_at = p_paid_at
    FROM ticket_types AS tt
   WHERE t.order_id = p_order_id
     AND t.status = 'held'
     AND t.ticket_type_id = tt.id
     AND NOT tt.approval_required;
  GET DIAGNOSTICS v_ticket_count = ROW_COUNT;

  SELECT count(*)::integer
    INTO v_pending_ticket_count
    FROM tickets AS t
    JOIN ticket_types AS tt ON tt.id = t.ticket_type_id
   WHERE t.order_id = p_order_id
     AND t.status = 'held'
     AND tt.approval_required;

  INSERT INTO audit_log (
    organization_id,
    actor_type,
    action,
    entity_type,
    entity_id,
    reason,
    trace_id,
    created_at
  )
  VALUES (
    v_order.organization_id,
    'system',
    'order.payment_succeeded',
    'order',
    v_order.id::text,
    CASE
      WHEN v_registration_count > 1
        THEN 'Stripe payment projected and the held team places were confirmed.'
      WHEN v_registration_count = 1
        THEN 'Stripe payment projected and the held registration was confirmed.'
      WHEN v_pickup_participant_count > 0
        THEN 'Stripe payment projected and the held pickup places were confirmed.'
      WHEN v_owner_share
        THEN 'Stripe payment projected; the owner''s share confirmed the shared court booking under the owner guarantee.'
      WHEN v_invited_share
        THEN 'Stripe payment projected to an invited player''s share of a shared court booking.'
      WHEN v_booking_participant.id IS NOT NULL
       AND v_court_booking.status = 'confirmed'
        THEN 'Stripe payment projected and the final participant share confirmed the court booking.'
      WHEN v_booking_participant.id IS NOT NULL
        THEN 'Stripe payment projected to a participant share while the court remains held.'
      WHEN v_court_booking.id IS NOT NULL
        THEN 'Stripe payment projected and the held court booking was confirmed.'
      WHEN v_pending_ticket_count > 0
        THEN 'Stripe payment projected and the held event tickets await operator approval.'
      WHEN v_ticket_count > 0
        THEN 'Stripe payment projected and the held event tickets were issued.'
      ELSE 'Stripe payment projected to the order ledger.'
    END,
    p_trace_id,
    p_paid_at
  );

  RETURN 'paid';
END;
$function$;
