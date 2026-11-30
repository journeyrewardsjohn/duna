CREATE TABLE "live_court_call_recipients" (
	"call_id" uuid NOT NULL,
	"person_id" uuid NOT NULL,
	"team_id" uuid NOT NULL,
	"guardian_of_person_id" uuid,
	"opened_at" timestamp with time zone,
	CONSTRAINT "live_court_call_recipients_call_id_person_id_pk" PRIMARY KEY("call_id","person_id")
);
--> statement-breakpoint
CREATE TABLE "live_court_calls" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" uuid NOT NULL,
	"session_id" uuid NOT NULL,
	"match_id" uuid NOT NULL,
	"court_id" uuid NOT NULL,
	"called_by_person_id" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "live_event_state" (
	"session_id" uuid PRIMARY KEY NOT NULL,
	"auto_assign_courts" boolean DEFAULT false NOT NULL,
	"revision" integer DEFAULT 0 NOT NULL,
	"updated_by_person_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "live_match_results" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" uuid NOT NULL,
	"match_id" uuid NOT NULL,
	"revision" integer NOT NULL,
	"kind" varchar(16) NOT NULL,
	"winner_team_id" uuid NOT NULL,
	"forfeit_team_id" uuid,
	"sets" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"reason" text,
	"recorded_by_person_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "live_match_result_kind_valid" CHECK ("live_match_results"."kind" IN ('score', 'forfeit', 'scorer')),
	CONSTRAINT "live_match_result_revision_positive" CHECK ("live_match_results"."revision" > 0)
);
--> statement-breakpoint
CREATE TABLE "live_notifications" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" uuid NOT NULL,
	"session_id" uuid NOT NULL,
	"person_id" uuid NOT NULL,
	"guardian_of_person_id" uuid,
	"match_id" uuid,
	"trigger" varchar(24) NOT NULL,
	"dedupe_key" varchar(192) NOT NULL,
	"status" varchar(16) DEFAULT 'queued' NOT NULL,
	"skip_reason" varchar(24),
	"device_count" integer DEFAULT 0 NOT NULL,
	"attempts" integer DEFAULT 0 NOT NULL,
	"error_code" varchar(80),
	"sent_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "live_notification_trigger_valid" CHECK ("live_notifications"."trigger" IN ('event-live', 'up-soon', 'court-changed', 'time-changed', 'called-to-court', 'result-next')),
	CONSTRAINT "live_notification_status_valid" CHECK ("live_notifications"."status" IN ('queued', 'sent', 'not-configured', 'skipped', 'failed')),
	CONSTRAINT "live_notification_skip_reason_valid" CHECK ("live_notifications"."skip_reason" IS NULL OR "live_notifications"."skip_reason" IN ('no-account', 'no-device', 'blocked', 'muted', 'quiet-hours', 'no-guardian', 'switched-off', 'expired'))
);
--> statement-breakpoint
CREATE TABLE "live_person_settings" (
	"person_id" uuid PRIMARY KEY NOT NULL,
	"hide_from_event_search" boolean DEFAULT false NOT NULL,
	"updated_by_person_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "live_schedule_changes" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" uuid NOT NULL,
	"session_id" uuid NOT NULL,
	"match_id" uuid NOT NULL,
	"kind" varchar(16) NOT NULL,
	"source" varchar(16) DEFAULT 'director' NOT NULL,
	"from_court_id" uuid,
	"to_court_id" uuid,
	"from_scheduled_at" timestamp with time zone,
	"to_scheduled_at" timestamp with time zone,
	"delay_minutes" integer,
	"reason" text NOT NULL,
	"actor_person_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "live_schedule_change_kind_valid" CHECK ("live_schedule_changes"."kind" IN ('court', 'time', 'delay')),
	CONSTRAINT "live_schedule_change_source_valid" CHECK ("live_schedule_changes"."source" IN ('director', 'auto-assign')),
	CONSTRAINT "live_schedule_change_delay_valid" CHECK ("live_schedule_changes"."delay_minutes" IS NULL OR "live_schedule_changes"."delay_minutes" BETWEEN 1 AND 720)
);
--> statement-breakpoint
CREATE TABLE "live_team_follows" (
	"person_id" uuid NOT NULL,
	"team_id" uuid NOT NULL,
	"session_id" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "live_team_follows_person_id_team_id_pk" PRIMARY KEY("person_id","team_id")
);
--> statement-breakpoint
ALTER TABLE "live_court_call_recipients" ADD CONSTRAINT "live_court_call_recipients_call_id_live_court_calls_id_fk" FOREIGN KEY ("call_id") REFERENCES "public"."live_court_calls"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "live_court_call_recipients" ADD CONSTRAINT "live_court_call_recipients_person_id_people_id_fk" FOREIGN KEY ("person_id") REFERENCES "public"."people"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "live_court_call_recipients" ADD CONSTRAINT "live_court_call_recipients_team_id_teams_id_fk" FOREIGN KEY ("team_id") REFERENCES "public"."teams"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "live_court_call_recipients" ADD CONSTRAINT "live_court_call_recipients_guardian_of_person_id_people_id_fk" FOREIGN KEY ("guardian_of_person_id") REFERENCES "public"."people"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "live_court_calls" ADD CONSTRAINT "live_court_calls_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "live_court_calls" ADD CONSTRAINT "live_court_calls_session_id_sessions_id_fk" FOREIGN KEY ("session_id") REFERENCES "public"."sessions"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "live_court_calls" ADD CONSTRAINT "live_court_calls_match_id_matches_id_fk" FOREIGN KEY ("match_id") REFERENCES "public"."matches"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "live_court_calls" ADD CONSTRAINT "live_court_calls_court_id_courts_id_fk" FOREIGN KEY ("court_id") REFERENCES "public"."courts"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "live_court_calls" ADD CONSTRAINT "live_court_calls_called_by_person_id_people_id_fk" FOREIGN KEY ("called_by_person_id") REFERENCES "public"."people"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "live_event_state" ADD CONSTRAINT "live_event_state_session_id_sessions_id_fk" FOREIGN KEY ("session_id") REFERENCES "public"."sessions"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "live_event_state" ADD CONSTRAINT "live_event_state_updated_by_person_id_people_id_fk" FOREIGN KEY ("updated_by_person_id") REFERENCES "public"."people"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "live_match_results" ADD CONSTRAINT "live_match_results_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "live_match_results" ADD CONSTRAINT "live_match_results_match_id_matches_id_fk" FOREIGN KEY ("match_id") REFERENCES "public"."matches"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "live_match_results" ADD CONSTRAINT "live_match_results_winner_team_id_teams_id_fk" FOREIGN KEY ("winner_team_id") REFERENCES "public"."teams"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "live_match_results" ADD CONSTRAINT "live_match_results_forfeit_team_id_teams_id_fk" FOREIGN KEY ("forfeit_team_id") REFERENCES "public"."teams"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "live_match_results" ADD CONSTRAINT "live_match_results_recorded_by_person_id_people_id_fk" FOREIGN KEY ("recorded_by_person_id") REFERENCES "public"."people"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "live_notifications" ADD CONSTRAINT "live_notifications_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "live_notifications" ADD CONSTRAINT "live_notifications_session_id_sessions_id_fk" FOREIGN KEY ("session_id") REFERENCES "public"."sessions"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "live_notifications" ADD CONSTRAINT "live_notifications_person_id_people_id_fk" FOREIGN KEY ("person_id") REFERENCES "public"."people"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "live_notifications" ADD CONSTRAINT "live_notifications_guardian_of_person_id_people_id_fk" FOREIGN KEY ("guardian_of_person_id") REFERENCES "public"."people"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "live_notifications" ADD CONSTRAINT "live_notifications_match_id_matches_id_fk" FOREIGN KEY ("match_id") REFERENCES "public"."matches"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "live_person_settings" ADD CONSTRAINT "live_person_settings_person_id_people_id_fk" FOREIGN KEY ("person_id") REFERENCES "public"."people"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "live_person_settings" ADD CONSTRAINT "live_person_settings_updated_by_person_id_people_id_fk" FOREIGN KEY ("updated_by_person_id") REFERENCES "public"."people"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "live_schedule_changes" ADD CONSTRAINT "live_schedule_changes_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "live_schedule_changes" ADD CONSTRAINT "live_schedule_changes_session_id_sessions_id_fk" FOREIGN KEY ("session_id") REFERENCES "public"."sessions"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "live_schedule_changes" ADD CONSTRAINT "live_schedule_changes_match_id_matches_id_fk" FOREIGN KEY ("match_id") REFERENCES "public"."matches"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "live_schedule_changes" ADD CONSTRAINT "live_schedule_changes_from_court_id_courts_id_fk" FOREIGN KEY ("from_court_id") REFERENCES "public"."courts"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "live_schedule_changes" ADD CONSTRAINT "live_schedule_changes_to_court_id_courts_id_fk" FOREIGN KEY ("to_court_id") REFERENCES "public"."courts"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "live_schedule_changes" ADD CONSTRAINT "live_schedule_changes_actor_person_id_people_id_fk" FOREIGN KEY ("actor_person_id") REFERENCES "public"."people"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "live_team_follows" ADD CONSTRAINT "live_team_follows_person_id_people_id_fk" FOREIGN KEY ("person_id") REFERENCES "public"."people"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "live_team_follows" ADD CONSTRAINT "live_team_follows_team_id_teams_id_fk" FOREIGN KEY ("team_id") REFERENCES "public"."teams"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "live_team_follows" ADD CONSTRAINT "live_team_follows_session_id_sessions_id_fk" FOREIGN KEY ("session_id") REFERENCES "public"."sessions"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "live_court_call_recipient_person_idx" ON "live_court_call_recipients" USING btree ("person_id");--> statement-breakpoint
CREATE INDEX "live_court_call_match_idx" ON "live_court_calls" USING btree ("match_id");--> statement-breakpoint
CREATE UNIQUE INDEX "live_match_result_revision_unique" ON "live_match_results" USING btree ("match_id","revision");--> statement-breakpoint
CREATE UNIQUE INDEX "live_notification_person_dedupe_unique" ON "live_notifications" USING btree ("person_id","dedupe_key");--> statement-breakpoint
CREATE INDEX "live_notification_session_idx" ON "live_notifications" USING btree ("session_id","status");--> statement-breakpoint
CREATE INDEX "live_schedule_change_session_idx" ON "live_schedule_changes" USING btree ("session_id","created_at");--> statement-breakpoint
CREATE INDEX "live_schedule_change_match_idx" ON "live_schedule_changes" USING btree ("match_id","created_at");--> statement-breakpoint
CREATE INDEX "live_team_follow_team_idx" ON "live_team_follows" USING btree ("team_id");--> statement-breakpoint
CREATE INDEX "live_team_follow_session_idx" ON "live_team_follows" USING btree ("session_id","person_id");