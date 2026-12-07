ALTER TABLE "people" DROP CONSTRAINT "people_playing_experience_valid";--> statement-breakpoint
-- Duna Rating onboarding asks "At what level do you compete?". The old
-- amateur and high-school answers both mean local competition now.
UPDATE "people" SET "playing_experience" = 'local-tournaments' WHERE "playing_experience" IN ('amateur', 'high-school');--> statement-breakpoint
ALTER TABLE "people" ADD COLUMN "college_id" varchar(96);--> statement-breakpoint
ALTER TABLE "people" ADD COLUMN "pro_tours" jsonb DEFAULT '[]'::jsonb NOT NULL;--> statement-breakpoint
ALTER TABLE "people" ADD COLUMN "instagram_handle" varchar(30);--> statement-breakpoint
ALTER TABLE "people" ADD COLUMN "instagram_profile" jsonb;--> statement-breakpoint
ALTER TABLE "people" ADD COLUMN "instagram_confirmed_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "people" ADD CONSTRAINT "people_pro_tours_array" CHECK (jsonb_typeof("people"."pro_tours") = 'array');--> statement-breakpoint
ALTER TABLE "people" ADD CONSTRAINT "people_instagram_handle_valid" CHECK ("people"."instagram_handle" IS NULL OR "people"."instagram_handle" ~ '^[a-z0-9._]{1,30}$');--> statement-breakpoint
ALTER TABLE "people" ADD CONSTRAINT "people_playing_experience_valid" CHECK ("people"."playing_experience" IN ('not-set', 'pickup', 'local-tournaments', 'collegiate', 'professional'));
