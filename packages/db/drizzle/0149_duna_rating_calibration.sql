CREATE TABLE "match_result_corrections" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"match_id" uuid NOT NULL,
	"actor_person_id" uuid NOT NULL,
	"action" varchar(16) NOT NULL,
	"reason" text NOT NULL,
	"idempotency_key" varchar(128) NOT NULL,
	"before" jsonb NOT NULL,
	"after" jsonb NOT NULL,
	"rating_effect" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "match_result_correction_action" CHECK ("match_result_corrections"."action" IN ('edit', 'void'))
);
--> statement-breakpoint
CREATE TABLE "rating_level_ups" (
	"person_id" uuid NOT NULL,
	"discipline" "discipline" NOT NULL,
	"level" integer NOT NULL,
	"match_id" uuid,
	"source" varchar(24) NOT NULL,
	"reached_at" timestamp with time zone DEFAULT now() NOT NULL,
	"notified_at" timestamp with time zone,
	CONSTRAINT "rating_level_ups_person_id_discipline_level_pk" PRIMARY KEY("person_id","discipline","level"),
	CONSTRAINT "rating_level_up_level" CHECK ("rating_level_ups"."level" BETWEEN 3 AND 7),
	CONSTRAINT "rating_level_up_source" CHECK ("rating_level_ups"."source" IN ('match', 'correction', 'recalibration'))
);
--> statement-breakpoint
ALTER TABLE "matches" ADD COLUMN "corrected_by_person_id" uuid;--> statement-breakpoint
ALTER TABLE "matches" ADD COLUMN "corrected_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "ratings" ADD COLUMN "verified_floor" double precision;--> statement-breakpoint
ALTER TABLE "match_result_corrections" ADD CONSTRAINT "match_result_corrections_match_id_matches_id_fk" FOREIGN KEY ("match_id") REFERENCES "public"."matches"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "match_result_corrections" ADD CONSTRAINT "match_result_corrections_actor_person_id_people_id_fk" FOREIGN KEY ("actor_person_id") REFERENCES "public"."people"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "rating_level_ups" ADD CONSTRAINT "rating_level_ups_person_id_people_id_fk" FOREIGN KEY ("person_id") REFERENCES "public"."people"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "rating_level_ups" ADD CONSTRAINT "rating_level_ups_match_id_matches_id_fk" FOREIGN KEY ("match_id") REFERENCES "public"."matches"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "match_result_correction_idempotency_unique" ON "match_result_corrections" USING btree ("actor_person_id","idempotency_key");--> statement-breakpoint
CREATE INDEX "match_result_correction_match_idx" ON "match_result_corrections" USING btree ("match_id","created_at");--> statement-breakpoint
ALTER TABLE "matches" ADD CONSTRAINT "matches_corrected_by_person_id_people_id_fk" FOREIGN KEY ("corrected_by_person_id") REFERENCES "public"."people"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ratings" ADD CONSTRAINT "rating_verified_floor_range" CHECK ("ratings"."verified_floor" IS NULL OR "ratings"."verified_floor" BETWEEN 1 AND 8);--> statement-breakpoint
-- Recalibrate every Duna Rating once, after this deploy: the workflows cron
-- picks the job up and replays all rated matches with the anchored level
-- model. The idempotency key makes a re-run of this migration a no-op.
INSERT INTO "workflow_jobs" ("kind", "idempotency_key", "payload", "maximum_attempts")
VALUES ('rating.rebuild', 'duna-rating-recalibration-2026-12-07', '{"reason":"Duna Rating recalibration: anchored level priors, verified floors and uncertainty-weighted movement."}'::jsonb, 3)
ON CONFLICT ("kind", "idempotency_key") DO NOTHING;
