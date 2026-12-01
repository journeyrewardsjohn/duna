CREATE TABLE "live_entry_access" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" uuid NOT NULL,
	"session_id" uuid NOT NULL,
	"division_id" uuid,
	"access" varchar(16) DEFAULT 'everyone' NOT NULL,
	"tier_ids" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"team_rule" varchar(16) DEFAULT 'every_player' NOT NULL,
	"updated_by_person_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "live_entry_access_valid" CHECK ("live_entry_access"."access" IN ('everyone', 'members_only')),
	CONSTRAINT "live_entry_access_team_rule_valid" CHECK ("live_entry_access"."team_rule" IN ('every_player', 'captain_only'))
);
--> statement-breakpoint
CREATE TABLE "live_entry_exceptions" (
	"session_id" uuid NOT NULL,
	"person_id" uuid NOT NULL,
	"organization_id" uuid NOT NULL,
	"reason" text NOT NULL,
	"added_by_person_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "live_entry_exceptions_session_id_person_id_pk" PRIMARY KEY("session_id","person_id")
);
--> statement-breakpoint
CREATE TABLE "live_final_results" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" uuid NOT NULL,
	"session_id" uuid NOT NULL,
	"division_id" uuid NOT NULL,
	"version" integer NOT NULL,
	"team_id" uuid NOT NULL,
	"place" integer NOT NULL,
	"tied" boolean DEFAULT false NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "live_final_result_place_positive" CHECK ("live_final_results"."place" > 0)
);
--> statement-breakpoint
CREATE TABLE "live_match_state" (
	"match_id" uuid PRIMARY KEY NOT NULL,
	"organization_id" uuid NOT NULL,
	"session_id" uuid NOT NULL,
	"scoring_locked_to_staff" boolean DEFAULT false NOT NULL,
	"officiating_team_id" uuid,
	"activity_kind" varchar(24),
	"activity_capacity" varchar(24),
	"activity_at" timestamp with time zone,
	"corrected_at" timestamp with time zone,
	"corrected_after_play" boolean DEFAULT false NOT NULL,
	"replay_of_match_id" uuid,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "live_match_state_activity_valid" CHECK ("live_match_state"."activity_kind" IS NULL OR "live_match_state"."activity_kind" IN ('scorekeeper-started', 'scorekeeper-changed', 'scoring-taken-over', 'scorekeeper-removed', 'score-overridden', 'result-corrected'))
);
--> statement-breakpoint
CREATE TABLE "live_prize_awards" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" uuid NOT NULL,
	"session_id" uuid NOT NULL,
	"division_id" uuid NOT NULL,
	"results_version" integer NOT NULL,
	"team_id" uuid NOT NULL,
	"place" integer NOT NULL,
	"amount_minor" integer NOT NULL,
	"currency" varchar(3) NOT NULL,
	"split" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"split_edited" boolean DEFAULT false NOT NULL,
	"status" varchar(16) DEFAULT 'owed' NOT NULL,
	"marked_paid_by_person_id" uuid,
	"marked_paid_at" timestamp with time zone,
	"paid_how" text,
	"paid_before_correction" boolean DEFAULT false NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "live_prize_award_status_valid" CHECK ("live_prize_awards"."status" IN ('owed', 'marked_paid', 'void')),
	CONSTRAINT "live_prize_award_amount_valid" CHECK ("live_prize_awards"."amount_minor" >= 0),
	CONSTRAINT "live_prize_award_currency_valid" CHECK ("live_prize_awards"."currency" ~ '^[A-Z]{3}$')
);
--> statement-breakpoint
CREATE TABLE "live_prize_configs" (
	"division_id" uuid PRIMARY KEY NOT NULL,
	"organization_id" uuid NOT NULL,
	"session_id" uuid NOT NULL,
	"mode" varchar(16) DEFAULT 'none' NOT NULL,
	"currency" varchar(3) NOT NULL,
	"pool_share_bps" integer,
	"places" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"fixed_pool_minor" integer,
	"fixed_entries" integer,
	"fixed_at" timestamp with time zone,
	"version" integer DEFAULT 1 NOT NULL,
	"updated_by_person_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "live_prize_config_mode_valid" CHECK ("live_prize_configs"."mode" IN ('none', 'fixed', 'percent_of_fees')),
	CONSTRAINT "live_prize_config_currency_valid" CHECK ("live_prize_configs"."currency" ~ '^[A-Z]{3}$'),
	CONSTRAINT "live_prize_config_share_valid" CHECK ("live_prize_configs"."pool_share_bps" IS NULL OR "live_prize_configs"."pool_share_bps" BETWEEN 1 AND 10000)
);
--> statement-breakpoint
CREATE TABLE "live_result_corrections" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" uuid NOT NULL,
	"session_id" uuid NOT NULL,
	"division_id" uuid NOT NULL,
	"match_id" uuid NOT NULL,
	"from_revision" integer NOT NULL,
	"to_revision" integer NOT NULL,
	"reason" text NOT NULL,
	"before" jsonb NOT NULL,
	"after" jsonb NOT NULL,
	"choices" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"effects" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"rating_recomputed" boolean DEFAULT false NOT NULL,
	"predictions_resettled" integer DEFAULT 0 NOT NULL,
	"created_by_person_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "live_scorekeepers" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" uuid NOT NULL,
	"session_id" uuid NOT NULL,
	"match_id" uuid NOT NULL,
	"person_id" uuid NOT NULL,
	"capacity" varchar(24) NOT NULL,
	"surface" varchar(16) NOT NULL,
	"device_id" varchar(128) NOT NULL,
	"claimed_at" timestamp with time zone NOT NULL,
	"last_seen_at" timestamp with time zone NOT NULL,
	"ended_at" timestamp with time zone,
	"ended_reason" varchar(24),
	"ended_by_person_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "live_scorekeeper_capacity_valid" CHECK ("live_scorekeepers"."capacity" IN ('staff', 'officiating_team', 'entrant', 'member')),
	CONSTRAINT "live_scorekeeper_surface_valid" CHECK ("live_scorekeepers"."surface" IN ('player', 'pro', 'hq', 'web')),
	CONSTRAINT "live_scorekeeper_end_valid" CHECK (("live_scorekeepers"."ended_at" IS NULL AND "live_scorekeepers"."ended_reason" IS NULL) OR ("live_scorekeepers"."ended_at" IS NOT NULL AND "live_scorekeepers"."ended_reason" IN ('released', 'taken_over', 'removed', 'replaced_stale', 'locked_to_staff', 'match_ended', 'event_finished')))
);
--> statement-breakpoint
ALTER TABLE "live_match_results" DROP CONSTRAINT "live_match_result_kind_valid";--> statement-breakpoint
ALTER TABLE "live_notifications" DROP CONSTRAINT "live_notification_trigger_valid";--> statement-breakpoint
ALTER TABLE "live_match_results" ALTER COLUMN "winner_team_id" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "live_event_state" ADD COLUMN "score_access" varchar(24) DEFAULT 'anyone_signed_in' NOT NULL;--> statement-breakpoint
ALTER TABLE "live_event_state" ADD COLUMN "finished_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "live_event_state" ADD COLUMN "finished_by_person_id" uuid;--> statement-breakpoint
ALTER TABLE "live_event_state" ADD COLUMN "results_confirmed_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "live_event_state" ADD COLUMN "results_confirmed_by_person_id" uuid;--> statement-breakpoint
ALTER TABLE "live_event_state" ADD COLUMN "results_version" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "live_entry_access" ADD CONSTRAINT "live_entry_access_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "live_entry_access" ADD CONSTRAINT "live_entry_access_session_id_sessions_id_fk" FOREIGN KEY ("session_id") REFERENCES "public"."sessions"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "live_entry_access" ADD CONSTRAINT "live_entry_access_division_id_divisions_id_fk" FOREIGN KEY ("division_id") REFERENCES "public"."divisions"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "live_entry_access" ADD CONSTRAINT "live_entry_access_updated_by_person_id_people_id_fk" FOREIGN KEY ("updated_by_person_id") REFERENCES "public"."people"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "live_entry_exceptions" ADD CONSTRAINT "live_entry_exceptions_session_id_sessions_id_fk" FOREIGN KEY ("session_id") REFERENCES "public"."sessions"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "live_entry_exceptions" ADD CONSTRAINT "live_entry_exceptions_person_id_people_id_fk" FOREIGN KEY ("person_id") REFERENCES "public"."people"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "live_entry_exceptions" ADD CONSTRAINT "live_entry_exceptions_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "live_entry_exceptions" ADD CONSTRAINT "live_entry_exceptions_added_by_person_id_people_id_fk" FOREIGN KEY ("added_by_person_id") REFERENCES "public"."people"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "live_final_results" ADD CONSTRAINT "live_final_results_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "live_final_results" ADD CONSTRAINT "live_final_results_session_id_sessions_id_fk" FOREIGN KEY ("session_id") REFERENCES "public"."sessions"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "live_final_results" ADD CONSTRAINT "live_final_results_division_id_divisions_id_fk" FOREIGN KEY ("division_id") REFERENCES "public"."divisions"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "live_final_results" ADD CONSTRAINT "live_final_results_team_id_teams_id_fk" FOREIGN KEY ("team_id") REFERENCES "public"."teams"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "live_match_state" ADD CONSTRAINT "live_match_state_match_id_matches_id_fk" FOREIGN KEY ("match_id") REFERENCES "public"."matches"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "live_match_state" ADD CONSTRAINT "live_match_state_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "live_match_state" ADD CONSTRAINT "live_match_state_session_id_sessions_id_fk" FOREIGN KEY ("session_id") REFERENCES "public"."sessions"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "live_match_state" ADD CONSTRAINT "live_match_state_officiating_team_id_teams_id_fk" FOREIGN KEY ("officiating_team_id") REFERENCES "public"."teams"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "live_match_state" ADD CONSTRAINT "live_match_state_replay_of_match_id_matches_id_fk" FOREIGN KEY ("replay_of_match_id") REFERENCES "public"."matches"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "live_prize_awards" ADD CONSTRAINT "live_prize_awards_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "live_prize_awards" ADD CONSTRAINT "live_prize_awards_session_id_sessions_id_fk" FOREIGN KEY ("session_id") REFERENCES "public"."sessions"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "live_prize_awards" ADD CONSTRAINT "live_prize_awards_division_id_divisions_id_fk" FOREIGN KEY ("division_id") REFERENCES "public"."divisions"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "live_prize_awards" ADD CONSTRAINT "live_prize_awards_team_id_teams_id_fk" FOREIGN KEY ("team_id") REFERENCES "public"."teams"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "live_prize_awards" ADD CONSTRAINT "live_prize_awards_marked_paid_by_person_id_people_id_fk" FOREIGN KEY ("marked_paid_by_person_id") REFERENCES "public"."people"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "live_prize_configs" ADD CONSTRAINT "live_prize_configs_division_id_divisions_id_fk" FOREIGN KEY ("division_id") REFERENCES "public"."divisions"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "live_prize_configs" ADD CONSTRAINT "live_prize_configs_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "live_prize_configs" ADD CONSTRAINT "live_prize_configs_session_id_sessions_id_fk" FOREIGN KEY ("session_id") REFERENCES "public"."sessions"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "live_prize_configs" ADD CONSTRAINT "live_prize_configs_updated_by_person_id_people_id_fk" FOREIGN KEY ("updated_by_person_id") REFERENCES "public"."people"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "live_result_corrections" ADD CONSTRAINT "live_result_corrections_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "live_result_corrections" ADD CONSTRAINT "live_result_corrections_session_id_sessions_id_fk" FOREIGN KEY ("session_id") REFERENCES "public"."sessions"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "live_result_corrections" ADD CONSTRAINT "live_result_corrections_division_id_divisions_id_fk" FOREIGN KEY ("division_id") REFERENCES "public"."divisions"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "live_result_corrections" ADD CONSTRAINT "live_result_corrections_match_id_matches_id_fk" FOREIGN KEY ("match_id") REFERENCES "public"."matches"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "live_result_corrections" ADD CONSTRAINT "live_result_corrections_created_by_person_id_people_id_fk" FOREIGN KEY ("created_by_person_id") REFERENCES "public"."people"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "live_scorekeepers" ADD CONSTRAINT "live_scorekeepers_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "live_scorekeepers" ADD CONSTRAINT "live_scorekeepers_session_id_sessions_id_fk" FOREIGN KEY ("session_id") REFERENCES "public"."sessions"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "live_scorekeepers" ADD CONSTRAINT "live_scorekeepers_match_id_matches_id_fk" FOREIGN KEY ("match_id") REFERENCES "public"."matches"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "live_scorekeepers" ADD CONSTRAINT "live_scorekeepers_person_id_people_id_fk" FOREIGN KEY ("person_id") REFERENCES "public"."people"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "live_scorekeepers" ADD CONSTRAINT "live_scorekeepers_ended_by_person_id_people_id_fk" FOREIGN KEY ("ended_by_person_id") REFERENCES "public"."people"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "live_entry_access_event_unique" ON "live_entry_access" USING btree ("session_id") WHERE "live_entry_access"."division_id" IS NULL;--> statement-breakpoint
CREATE UNIQUE INDEX "live_entry_access_division_unique" ON "live_entry_access" USING btree ("division_id") WHERE "live_entry_access"."division_id" IS NOT NULL;--> statement-breakpoint
CREATE UNIQUE INDEX "live_final_result_team_unique" ON "live_final_results" USING btree ("division_id","version","team_id");--> statement-breakpoint
CREATE INDEX "live_final_result_session_idx" ON "live_final_results" USING btree ("session_id","version");--> statement-breakpoint
CREATE INDEX "live_match_state_session_idx" ON "live_match_state" USING btree ("session_id");--> statement-breakpoint
CREATE UNIQUE INDEX "live_prize_award_team_unique" ON "live_prize_awards" USING btree ("division_id","results_version","team_id");--> statement-breakpoint
CREATE INDEX "live_prize_award_session_idx" ON "live_prize_awards" USING btree ("session_id","status");--> statement-breakpoint
CREATE INDEX "live_prize_config_session_idx" ON "live_prize_configs" USING btree ("session_id");--> statement-breakpoint
CREATE INDEX "live_result_correction_session_idx" ON "live_result_corrections" USING btree ("session_id","created_at");--> statement-breakpoint
CREATE INDEX "live_result_correction_match_idx" ON "live_result_corrections" USING btree ("match_id");--> statement-breakpoint
CREATE UNIQUE INDEX "live_scorekeeper_active_unique" ON "live_scorekeepers" USING btree ("match_id") WHERE "live_scorekeepers"."ended_at" IS NULL;--> statement-breakpoint
CREATE INDEX "live_scorekeeper_match_idx" ON "live_scorekeepers" USING btree ("match_id","claimed_at");--> statement-breakpoint
CREATE INDEX "live_scorekeeper_person_idx" ON "live_scorekeepers" USING btree ("person_id","ended_at");--> statement-breakpoint
ALTER TABLE "live_event_state" ADD CONSTRAINT "live_event_state_finished_by_person_id_people_id_fk" FOREIGN KEY ("finished_by_person_id") REFERENCES "public"."people"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "live_event_state" ADD CONSTRAINT "live_event_state_results_confirmed_by_person_id_people_id_fk" FOREIGN KEY ("results_confirmed_by_person_id") REFERENCES "public"."people"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "live_event_state" ADD CONSTRAINT "live_event_state_score_access_valid" CHECK ("live_event_state"."score_access" IN ('staff_only', 'entrants_and_officials', 'anyone_signed_in'));--> statement-breakpoint
ALTER TABLE "live_match_results" ADD CONSTRAINT "live_match_result_winner_present" CHECK ("live_match_results"."kind" = 'void' OR "live_match_results"."winner_team_id" IS NOT NULL);--> statement-breakpoint
ALTER TABLE "live_match_results" ADD CONSTRAINT "live_match_result_kind_valid" CHECK ("live_match_results"."kind" IN ('score', 'forfeit', 'scorer', 'void'));--> statement-breakpoint
ALTER TABLE "live_notifications" ADD CONSTRAINT "live_notification_trigger_valid" CHECK ("live_notifications"."trigger" IN ('event-live', 'up-soon', 'court-changed', 'time-changed', 'called-to-court', 'result-next', 'result-corrected', 'final-placing', 'scorekeeper-displaced'));