CREATE TABLE "live_match_streams" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" uuid NOT NULL,
	"session_id" uuid NOT NULL,
	"match_id" uuid NOT NULL,
	"added_by_person_id" uuid NOT NULL,
	"relation" varchar(24) NOT NULL,
	"source_kind" varchar(16) NOT NULL,
	"link_url" text,
	"link_host" varchar(253),
	"capture_ref" varchar(192),
	"capture_live_input_ref" varchar(128),
	"invited_by_person_id" uuid,
	"invited_relation" varchar(24),
	"join_token_id" uuid,
	"device_label" varchar(40),
	"label" varchar(40),
	"status" varchar(12) DEFAULT 'live' NOT NULL,
	"hidden_at" timestamp with time zone,
	"ended_at" timestamp with time zone,
	"removed_at" timestamp with time zone,
	"removed_by_person_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "live_match_stream_relation_valid" CHECK ("live_match_streams"."relation" IN ('club', 'participant', 'guardian_of_participant', 'fan')),
	CONSTRAINT "live_match_stream_source_valid" CHECK ("live_match_streams"."source_kind" IN ('link', 'duna_capture')),
	CONSTRAINT "live_match_stream_invited_valid" CHECK (("live_match_streams"."invited_by_person_id" IS NULL AND "live_match_streams"."invited_relation" IS NULL) OR ("live_match_streams"."invited_by_person_id" IS NOT NULL AND "live_match_streams"."source_kind" = 'duna_capture' AND "live_match_streams"."invited_relation" IN ('club', 'participant', 'guardian_of_participant'))),
	CONSTRAINT "live_match_stream_status_valid" CHECK ("live_match_streams"."status" IN ('live', 'ended', 'removed')),
	CONSTRAINT "live_match_stream_source_fields" CHECK (("live_match_streams"."source_kind" = 'link' AND "live_match_streams"."link_url" IS NOT NULL AND "live_match_streams"."link_host" IS NOT NULL AND "live_match_streams"."capture_ref" IS NULL) OR ("live_match_streams"."source_kind" = 'duna_capture' AND "live_match_streams"."capture_ref" IS NOT NULL AND "live_match_streams"."link_url" IS NULL))
);
--> statement-breakpoint
CREATE TABLE "live_stream_join_tokens" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" uuid NOT NULL,
	"session_id" uuid NOT NULL,
	"match_id" uuid NOT NULL,
	"minted_by_person_id" uuid NOT NULL,
	"relation" varchar(24) NOT NULL,
	"token_hash" varchar(64) NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"revoked_at" timestamp with time zone,
	"revoked_by_person_id" uuid,
	"uses" integer DEFAULT 0 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "live_stream_join_token_relation_valid" CHECK ("live_stream_join_tokens"."relation" IN ('club', 'participant', 'guardian_of_participant'))
);
--> statement-breakpoint
CREATE TABLE "live_stream_reports" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"stream_id" uuid NOT NULL,
	"organization_id" uuid NOT NULL,
	"session_id" uuid NOT NULL,
	"reporter_person_id" uuid NOT NULL,
	"reason" varchar(16) NOT NULL,
	"resolution" varchar(8),
	"resolved_at" timestamp with time zone,
	"resolved_by_person_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "live_stream_report_reason_valid" CHECK ("live_stream_reports"."reason" IN ('not_this_match', 'inappropriate', 'not_working', 'other')),
	CONSTRAINT "live_stream_report_resolution_valid" CHECK (("live_stream_reports"."resolution" IS NULL AND "live_stream_reports"."resolved_at" IS NULL) OR ("live_stream_reports"."resolved_at" IS NOT NULL AND "live_stream_reports"."resolution" IN ('kept', 'removed')))
);
--> statement-breakpoint
ALTER TABLE "live_event_state" ADD COLUMN "community_streams" varchar(12) DEFAULT 'on' NOT NULL;--> statement-breakpoint
ALTER TABLE "live_match_streams" ADD CONSTRAINT "live_match_streams_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "live_match_streams" ADD CONSTRAINT "live_match_streams_session_id_sessions_id_fk" FOREIGN KEY ("session_id") REFERENCES "public"."sessions"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "live_match_streams" ADD CONSTRAINT "live_match_streams_match_id_matches_id_fk" FOREIGN KEY ("match_id") REFERENCES "public"."matches"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "live_match_streams" ADD CONSTRAINT "live_match_streams_added_by_person_id_people_id_fk" FOREIGN KEY ("added_by_person_id") REFERENCES "public"."people"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "live_match_streams" ADD CONSTRAINT "live_match_streams_invited_by_person_id_people_id_fk" FOREIGN KEY ("invited_by_person_id") REFERENCES "public"."people"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "live_match_streams" ADD CONSTRAINT "live_match_streams_removed_by_person_id_people_id_fk" FOREIGN KEY ("removed_by_person_id") REFERENCES "public"."people"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "live_stream_join_tokens" ADD CONSTRAINT "live_stream_join_tokens_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "live_stream_join_tokens" ADD CONSTRAINT "live_stream_join_tokens_session_id_sessions_id_fk" FOREIGN KEY ("session_id") REFERENCES "public"."sessions"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "live_stream_join_tokens" ADD CONSTRAINT "live_stream_join_tokens_match_id_matches_id_fk" FOREIGN KEY ("match_id") REFERENCES "public"."matches"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "live_stream_join_tokens" ADD CONSTRAINT "live_stream_join_tokens_minted_by_person_id_people_id_fk" FOREIGN KEY ("minted_by_person_id") REFERENCES "public"."people"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "live_stream_join_tokens" ADD CONSTRAINT "live_stream_join_tokens_revoked_by_person_id_people_id_fk" FOREIGN KEY ("revoked_by_person_id") REFERENCES "public"."people"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "live_stream_reports" ADD CONSTRAINT "live_stream_reports_stream_id_live_match_streams_id_fk" FOREIGN KEY ("stream_id") REFERENCES "public"."live_match_streams"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "live_stream_reports" ADD CONSTRAINT "live_stream_reports_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "live_stream_reports" ADD CONSTRAINT "live_stream_reports_session_id_sessions_id_fk" FOREIGN KEY ("session_id") REFERENCES "public"."sessions"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "live_stream_reports" ADD CONSTRAINT "live_stream_reports_reporter_person_id_people_id_fk" FOREIGN KEY ("reporter_person_id") REFERENCES "public"."people"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "live_stream_reports" ADD CONSTRAINT "live_stream_reports_resolved_by_person_id_people_id_fk" FOREIGN KEY ("resolved_by_person_id") REFERENCES "public"."people"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "live_match_stream_match_idx" ON "live_match_streams" USING btree ("match_id","status");--> statement-breakpoint
CREATE INDEX "live_match_stream_session_idx" ON "live_match_streams" USING btree ("session_id","status");--> statement-breakpoint
CREATE INDEX "live_match_stream_person_idx" ON "live_match_streams" USING btree ("added_by_person_id");--> statement-breakpoint
CREATE UNIQUE INDEX "live_match_stream_capture_unique" ON "live_match_streams" USING btree ("match_id","capture_ref") WHERE "live_match_streams"."capture_ref" IS NOT NULL;--> statement-breakpoint
CREATE UNIQUE INDEX "live_stream_join_token_hash_unique" ON "live_stream_join_tokens" USING btree ("token_hash");--> statement-breakpoint
CREATE INDEX "live_stream_join_token_match_idx" ON "live_stream_join_tokens" USING btree ("match_id","minted_by_person_id");--> statement-breakpoint
CREATE UNIQUE INDEX "live_stream_report_person_unique" ON "live_stream_reports" USING btree ("stream_id","reporter_person_id");--> statement-breakpoint
CREATE INDEX "live_stream_report_session_idx" ON "live_stream_reports" USING btree ("session_id","resolved_at");--> statement-breakpoint
ALTER TABLE "live_event_state" ADD CONSTRAINT "live_event_state_community_streams_valid" CHECK ("live_event_state"."community_streams" IN ('on', 'club_only', 'off'));