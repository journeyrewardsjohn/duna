ALTER TABLE "team_entries" ADD COLUMN "team_name" varchar(80);--> statement-breakpoint
ALTER TABLE "team_entries" ADD COLUMN "positions" jsonb DEFAULT '{}'::jsonb NOT NULL;