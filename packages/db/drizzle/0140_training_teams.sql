CREATE TABLE "training_team_changes" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"set_id" uuid NOT NULL,
	"organization_id" uuid NOT NULL,
	"kind" varchar(16) NOT NULL,
	"team_id" uuid,
	"from_team_id" uuid,
	"person_id" uuid,
	"coach_role" varchar(12),
	"note" text,
	"notice_count" integer DEFAULT 0 NOT NULL,
	"actor_person_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "training_team_change_kind_valid" CHECK ("training_team_changes"."kind" IN ('added', 'moved', 'removed', 'coach-set', 'coach-removed', 'renamed', 'recoloured')),
	CONSTRAINT "training_team_change_coach_role_valid" CHECK ("training_team_changes"."coach_role" IS NULL OR "training_team_changes"."coach_role" IN ('head', 'assistant')),
	CONSTRAINT "training_team_change_removed_has_note" CHECK ("training_team_changes"."kind" <> 'removed' OR length(trim("training_team_changes"."note")) > 0)
);
--> statement-breakpoint
CREATE TABLE "training_team_coaches" (
	"team_id" uuid NOT NULL,
	"person_id" uuid NOT NULL,
	"role" varchar(12) NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "training_team_coaches_team_id_person_id_pk" PRIMARY KEY("team_id","person_id"),
	CONSTRAINT "training_team_coach_role_valid" CHECK ("training_team_coaches"."role" IN ('head', 'assistant'))
);
--> statement-breakpoint
CREATE TABLE "training_team_notices" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" uuid NOT NULL,
	"set_id" uuid NOT NULL,
	"recipient_person_id" uuid NOT NULL,
	"about_person_id" uuid NOT NULL,
	"kind" varchar(16) NOT NULL,
	"result_id" uuid,
	"change_id" uuid,
	"team_id" uuid,
	"dedupe_key" varchar(160) NOT NULL,
	"push_status" varchar(16) DEFAULT 'queued' NOT NULL,
	"push_error_code" varchar(48),
	"sent_at" timestamp with time zone,
	"read_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "training_team_notice_kind_valid" CHECK ("training_team_notices"."kind" IN ('results', 'moved', 'coach-changed')),
	CONSTRAINT "training_team_notice_push_status_valid" CHECK ("training_team_notices"."push_status" IN ('queued', 'sending', 'sent', 'skipped', 'not-configured', 'failed', 'in-app'))
);
--> statement-breakpoint
CREATE TABLE "training_team_players" (
	"team_id" uuid NOT NULL,
	"set_id" uuid NOT NULL,
	"person_id" uuid NOT NULL,
	"added_by_person_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "training_team_players_team_id_person_id_pk" PRIMARY KEY("team_id","person_id")
);
--> statement-breakpoint
CREATE TABLE "training_team_results" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"set_id" uuid NOT NULL,
	"organization_id" uuid NOT NULL,
	"person_id" uuid NOT NULL,
	"outcome" varchar(12) NOT NULL,
	"team_id" uuid,
	"visible" boolean DEFAULT true NOT NULL,
	"notified_at" timestamp with time zone,
	"opened_at" timestamp with time zone,
	"withdrawn_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "training_team_result_outcome_valid" CHECK ("training_team_results"."outcome" IN ('made', 'not-placed')),
	CONSTRAINT "training_team_result_team_shape" CHECK (("training_team_results"."outcome" = 'made') = ("training_team_results"."team_id" IS NOT NULL))
);
--> statement-breakpoint
CREATE TABLE "training_team_sets" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" uuid NOT NULL,
	"program_id" uuid NOT NULL,
	"status" varchar(12) DEFAULT 'draft' NOT NULL,
	"version" integer DEFAULT 1 NOT NULL,
	"publish_at" timestamp with time zone,
	"scheduled_by_person_id" uuid,
	"published_at" timestamp with time zone,
	"published_by_person_id" uuid,
	"not_placed_mode" varchar(16),
	"not_placed_note" text,
	"not_placed_next_program_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "training_team_set_status_valid" CHECK ("training_team_sets"."status" IN ('draft', 'scheduled', 'published')),
	CONSTRAINT "training_team_set_version_valid" CHECK ("training_team_sets"."version" > 0),
	CONSTRAINT "training_team_set_scheduled_shape" CHECK ("training_team_sets"."status" <> 'scheduled' OR "training_team_sets"."publish_at" IS NOT NULL),
	CONSTRAINT "training_team_set_published_shape" CHECK ("training_team_sets"."status" <> 'published' OR "training_team_sets"."published_at" IS NOT NULL),
	CONSTRAINT "training_team_set_not_placed_mode_valid" CHECK ("training_team_sets"."not_placed_mode" IS NULL OR "training_team_sets"."not_placed_mode" IN ('note', 'do-not-notify')),
	CONSTRAINT "training_team_set_not_placed_note_shape" CHECK ("training_team_sets"."not_placed_mode" IS DISTINCT FROM 'note' OR length(trim("training_team_sets"."not_placed_note")) > 0)
);
--> statement-breakpoint
CREATE TABLE "training_teams" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"set_id" uuid NOT NULL,
	"organization_id" uuid NOT NULL,
	"name" varchar(60) NOT NULL,
	"colour_key" varchar(12) NOT NULL,
	"player_limit" integer,
	"sort_order" integer DEFAULT 0 NOT NULL,
	"status" varchar(8) DEFAULT 'draft' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "training_team_id_set_unique" UNIQUE("id","set_id"),
	CONSTRAINT "training_team_colour_valid" CHECK ("training_teams"."colour_key" IN ('night', 'tide', 'reef', 'kelp', 'dune', 'hardwood', 'dusk', 'slate')),
	CONSTRAINT "training_team_status_valid" CHECK ("training_teams"."status" IN ('draft', 'active')),
	CONSTRAINT "training_team_name_valid" CHECK (length(trim("training_teams"."name")) > 0),
	CONSTRAINT "training_team_limit_valid" CHECK ("training_teams"."player_limit" IS NULL OR "training_teams"."player_limit" BETWEEN 1 AND 60)
);
--> statement-breakpoint
CREATE TABLE "training_tryout_attendees" (
	"tryout_id" uuid NOT NULL,
	"organization_id" uuid NOT NULL,
	"person_id" uuid NOT NULL,
	"source" varchar(12) NOT NULL,
	"added_by_person_id" uuid,
	"attendance" varchar(12) DEFAULT 'unmarked' NOT NULL,
	"score_half_points" integer,
	"note" text,
	"scored_by_person_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "training_tryout_attendees_tryout_id_person_id_pk" PRIMARY KEY("tryout_id","person_id"),
	CONSTRAINT "training_tryout_attendee_source_valid" CHECK ("training_tryout_attendees"."source" IN ('self', 'guardian', 'staff')),
	CONSTRAINT "training_tryout_attendee_attendance_valid" CHECK ("training_tryout_attendees"."attendance" IN ('unmarked', 'attended', 'absent')),
	CONSTRAINT "training_tryout_attendee_score_valid" CHECK ("training_tryout_attendees"."score_half_points" IS NULL OR "training_tryout_attendees"."score_half_points" BETWEEN 2 AND 10)
);
--> statement-breakpoint
CREATE TABLE "training_tryouts" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" uuid NOT NULL,
	"program_id" uuid NOT NULL,
	"title" text NOT NULL,
	"starts_at" timestamp with time zone NOT NULL,
	"ends_at" timestamp with time zone NOT NULL,
	"venue_id" uuid,
	"place_note" text,
	"note" text,
	"signup_open" boolean DEFAULT true NOT NULL,
	"status" varchar(12) DEFAULT 'scheduled' NOT NULL,
	"cancelled_at" timestamp with time zone,
	"cancellation_reason" text,
	"created_by_person_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "training_tryout_status_valid" CHECK ("training_tryouts"."status" IN ('scheduled', 'cancelled')),
	CONSTRAINT "training_tryout_time_valid" CHECK ("training_tryouts"."ends_at" > "training_tryouts"."starts_at"),
	CONSTRAINT "training_tryout_cancelled_shape" CHECK (("training_tryouts"."status" = 'cancelled') = ("training_tryouts"."cancelled_at" IS NOT NULL))
);
--> statement-breakpoint
ALTER TABLE "training_team_changes" ADD CONSTRAINT "training_team_changes_set_id_training_team_sets_id_fk" FOREIGN KEY ("set_id") REFERENCES "public"."training_team_sets"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "training_team_changes" ADD CONSTRAINT "training_team_changes_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "training_team_changes" ADD CONSTRAINT "training_team_changes_team_id_training_teams_id_fk" FOREIGN KEY ("team_id") REFERENCES "public"."training_teams"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "training_team_changes" ADD CONSTRAINT "training_team_changes_from_team_id_training_teams_id_fk" FOREIGN KEY ("from_team_id") REFERENCES "public"."training_teams"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "training_team_changes" ADD CONSTRAINT "training_team_changes_person_id_people_id_fk" FOREIGN KEY ("person_id") REFERENCES "public"."people"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "training_team_changes" ADD CONSTRAINT "training_team_changes_actor_person_id_people_id_fk" FOREIGN KEY ("actor_person_id") REFERENCES "public"."people"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "training_team_coaches" ADD CONSTRAINT "training_team_coaches_team_id_training_teams_id_fk" FOREIGN KEY ("team_id") REFERENCES "public"."training_teams"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "training_team_coaches" ADD CONSTRAINT "training_team_coaches_person_id_people_id_fk" FOREIGN KEY ("person_id") REFERENCES "public"."people"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "training_team_notices" ADD CONSTRAINT "training_team_notices_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "training_team_notices" ADD CONSTRAINT "training_team_notices_set_id_training_team_sets_id_fk" FOREIGN KEY ("set_id") REFERENCES "public"."training_team_sets"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "training_team_notices" ADD CONSTRAINT "training_team_notices_recipient_person_id_people_id_fk" FOREIGN KEY ("recipient_person_id") REFERENCES "public"."people"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "training_team_notices" ADD CONSTRAINT "training_team_notices_about_person_id_people_id_fk" FOREIGN KEY ("about_person_id") REFERENCES "public"."people"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "training_team_notices" ADD CONSTRAINT "training_team_notices_result_id_training_team_results_id_fk" FOREIGN KEY ("result_id") REFERENCES "public"."training_team_results"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "training_team_notices" ADD CONSTRAINT "training_team_notices_change_id_training_team_changes_id_fk" FOREIGN KEY ("change_id") REFERENCES "public"."training_team_changes"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "training_team_notices" ADD CONSTRAINT "training_team_notices_team_id_training_teams_id_fk" FOREIGN KEY ("team_id") REFERENCES "public"."training_teams"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "training_team_players" ADD CONSTRAINT "training_team_players_set_id_training_team_sets_id_fk" FOREIGN KEY ("set_id") REFERENCES "public"."training_team_sets"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "training_team_players" ADD CONSTRAINT "training_team_players_person_id_people_id_fk" FOREIGN KEY ("person_id") REFERENCES "public"."people"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "training_team_players" ADD CONSTRAINT "training_team_players_added_by_person_id_people_id_fk" FOREIGN KEY ("added_by_person_id") REFERENCES "public"."people"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "training_team_players" ADD CONSTRAINT "training_team_player_team_set_fk" FOREIGN KEY ("team_id","set_id") REFERENCES "public"."training_teams"("id","set_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "training_team_results" ADD CONSTRAINT "training_team_results_set_id_training_team_sets_id_fk" FOREIGN KEY ("set_id") REFERENCES "public"."training_team_sets"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "training_team_results" ADD CONSTRAINT "training_team_results_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "training_team_results" ADD CONSTRAINT "training_team_results_person_id_people_id_fk" FOREIGN KEY ("person_id") REFERENCES "public"."people"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "training_team_results" ADD CONSTRAINT "training_team_results_team_id_training_teams_id_fk" FOREIGN KEY ("team_id") REFERENCES "public"."training_teams"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "training_team_sets" ADD CONSTRAINT "training_team_sets_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "training_team_sets" ADD CONSTRAINT "training_team_sets_program_id_training_programs_id_fk" FOREIGN KEY ("program_id") REFERENCES "public"."training_programs"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "training_team_sets" ADD CONSTRAINT "training_team_sets_scheduled_by_person_id_people_id_fk" FOREIGN KEY ("scheduled_by_person_id") REFERENCES "public"."people"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "training_team_sets" ADD CONSTRAINT "training_team_sets_published_by_person_id_people_id_fk" FOREIGN KEY ("published_by_person_id") REFERENCES "public"."people"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "training_team_sets" ADD CONSTRAINT "training_team_sets_not_placed_next_program_id_training_programs_id_fk" FOREIGN KEY ("not_placed_next_program_id") REFERENCES "public"."training_programs"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "training_teams" ADD CONSTRAINT "training_teams_set_id_training_team_sets_id_fk" FOREIGN KEY ("set_id") REFERENCES "public"."training_team_sets"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "training_teams" ADD CONSTRAINT "training_teams_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "training_tryout_attendees" ADD CONSTRAINT "training_tryout_attendees_tryout_id_training_tryouts_id_fk" FOREIGN KEY ("tryout_id") REFERENCES "public"."training_tryouts"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "training_tryout_attendees" ADD CONSTRAINT "training_tryout_attendees_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "training_tryout_attendees" ADD CONSTRAINT "training_tryout_attendees_person_id_people_id_fk" FOREIGN KEY ("person_id") REFERENCES "public"."people"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "training_tryout_attendees" ADD CONSTRAINT "training_tryout_attendees_added_by_person_id_people_id_fk" FOREIGN KEY ("added_by_person_id") REFERENCES "public"."people"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "training_tryout_attendees" ADD CONSTRAINT "training_tryout_attendees_scored_by_person_id_people_id_fk" FOREIGN KEY ("scored_by_person_id") REFERENCES "public"."people"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "training_tryouts" ADD CONSTRAINT "training_tryouts_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "training_tryouts" ADD CONSTRAINT "training_tryouts_program_id_training_programs_id_fk" FOREIGN KEY ("program_id") REFERENCES "public"."training_programs"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "training_tryouts" ADD CONSTRAINT "training_tryouts_venue_id_venues_id_fk" FOREIGN KEY ("venue_id") REFERENCES "public"."venues"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "training_tryouts" ADD CONSTRAINT "training_tryouts_created_by_person_id_people_id_fk" FOREIGN KEY ("created_by_person_id") REFERENCES "public"."people"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "training_team_change_set_idx" ON "training_team_changes" USING btree ("set_id","created_at");--> statement-breakpoint
CREATE INDEX "training_team_coach_person_idx" ON "training_team_coaches" USING btree ("person_id");--> statement-breakpoint
CREATE UNIQUE INDEX "training_team_one_head_coach" ON "training_team_coaches" USING btree ("team_id") WHERE "training_team_coaches"."role" = 'head';--> statement-breakpoint
CREATE UNIQUE INDEX "training_team_notice_once" ON "training_team_notices" USING btree ("recipient_person_id","dedupe_key");--> statement-breakpoint
CREATE INDEX "training_team_notice_recipient_idx" ON "training_team_notices" USING btree ("recipient_person_id","created_at");--> statement-breakpoint
CREATE INDEX "training_team_notice_queued_idx" ON "training_team_notices" USING btree ("set_id") WHERE "training_team_notices"."push_status" = 'queued';--> statement-breakpoint
CREATE UNIQUE INDEX "training_team_player_one_team_per_set" ON "training_team_players" USING btree ("set_id","person_id");--> statement-breakpoint
CREATE INDEX "training_team_player_person_idx" ON "training_team_players" USING btree ("person_id");--> statement-breakpoint
CREATE UNIQUE INDEX "training_team_result_person_unique" ON "training_team_results" USING btree ("set_id","person_id");--> statement-breakpoint
CREATE INDEX "training_team_result_person_idx" ON "training_team_results" USING btree ("person_id");--> statement-breakpoint
CREATE UNIQUE INDEX "training_team_set_program_unique" ON "training_team_sets" USING btree ("program_id");--> statement-breakpoint
CREATE INDEX "training_team_set_due_idx" ON "training_team_sets" USING btree ("publish_at") WHERE "training_team_sets"."status" = 'scheduled';--> statement-breakpoint
CREATE UNIQUE INDEX "training_team_set_name_unique" ON "training_teams" USING btree ("set_id",lower("name"));--> statement-breakpoint
CREATE INDEX "training_tryout_attendee_person_idx" ON "training_tryout_attendees" USING btree ("person_id");--> statement-breakpoint
CREATE INDEX "training_tryout_program_idx" ON "training_tryouts" USING btree ("program_id","starts_at");--> statement-breakpoint
CREATE INDEX "training_tryout_org_idx" ON "training_tryouts" USING btree ("organization_id","starts_at");