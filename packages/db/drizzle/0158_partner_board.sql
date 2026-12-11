CREATE TABLE "event_partner_posts" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"session_id" uuid NOT NULL,
	"division_id" uuid NOT NULL,
	"person_id" uuid NOT NULL,
	"posted_by_person_id" uuid,
	"team_entry_id" uuid,
	"rating_minimum" double precision,
	"rating_maximum" double precision,
	"note" varchar(140),
	"status" varchar(16) DEFAULT 'open' NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"filled_by_person_id" uuid,
	"filled_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "event_partner_post_status_valid" CHECK ("event_partner_posts"."status" IN ('open', 'filled', 'closed', 'expired')),
	CONSTRAINT "event_partner_post_range_valid" CHECK ("event_partner_posts"."rating_minimum" IS NULL OR "event_partner_posts"."rating_maximum" IS NULL OR "event_partner_posts"."rating_minimum" <= "event_partner_posts"."rating_maximum")
);
--> statement-breakpoint
CREATE TABLE "event_partner_requests" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"post_id" uuid NOT NULL,
	"person_id" uuid NOT NULL,
	"requested_by_person_id" uuid NOT NULL,
	"needs" varchar(16)[] NOT NULL,
	"note" varchar(140),
	"status" varchar(16) DEFAULT 'pending' NOT NULL,
	"decided_by_person_id" uuid,
	"decided_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "event_partner_request_status_valid" CHECK ("event_partner_requests"."status" IN ('pending', 'approved', 'declined', 'withdrawn', 'expired'))
);
--> statement-breakpoint
ALTER TABLE "event_partner_posts" ADD CONSTRAINT "event_partner_posts_session_id_sessions_id_fk" FOREIGN KEY ("session_id") REFERENCES "public"."sessions"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "event_partner_posts" ADD CONSTRAINT "event_partner_posts_division_id_divisions_id_fk" FOREIGN KEY ("division_id") REFERENCES "public"."divisions"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "event_partner_posts" ADD CONSTRAINT "event_partner_posts_person_id_people_id_fk" FOREIGN KEY ("person_id") REFERENCES "public"."people"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "event_partner_posts" ADD CONSTRAINT "event_partner_posts_posted_by_person_id_people_id_fk" FOREIGN KEY ("posted_by_person_id") REFERENCES "public"."people"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "event_partner_posts" ADD CONSTRAINT "event_partner_posts_team_entry_id_team_entries_id_fk" FOREIGN KEY ("team_entry_id") REFERENCES "public"."team_entries"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "event_partner_posts" ADD CONSTRAINT "event_partner_posts_filled_by_person_id_people_id_fk" FOREIGN KEY ("filled_by_person_id") REFERENCES "public"."people"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "event_partner_requests" ADD CONSTRAINT "event_partner_requests_post_id_event_partner_posts_id_fk" FOREIGN KEY ("post_id") REFERENCES "public"."event_partner_posts"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "event_partner_requests" ADD CONSTRAINT "event_partner_requests_person_id_people_id_fk" FOREIGN KEY ("person_id") REFERENCES "public"."people"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "event_partner_requests" ADD CONSTRAINT "event_partner_requests_requested_by_person_id_people_id_fk" FOREIGN KEY ("requested_by_person_id") REFERENCES "public"."people"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "event_partner_requests" ADD CONSTRAINT "event_partner_requests_decided_by_person_id_people_id_fk" FOREIGN KEY ("decided_by_person_id") REFERENCES "public"."people"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "event_partner_post_open_unique" ON "event_partner_posts" USING btree ("division_id","person_id") WHERE "event_partner_posts"."status" = 'open';--> statement-breakpoint
CREATE INDEX "event_partner_post_board_idx" ON "event_partner_posts" USING btree ("status","expires_at");--> statement-breakpoint
CREATE INDEX "event_partner_post_session_idx" ON "event_partner_posts" USING btree ("session_id");--> statement-breakpoint
CREATE UNIQUE INDEX "event_partner_request_unique" ON "event_partner_requests" USING btree ("post_id","person_id");--> statement-breakpoint
CREATE INDEX "event_partner_request_post_idx" ON "event_partner_requests" USING btree ("post_id","status");