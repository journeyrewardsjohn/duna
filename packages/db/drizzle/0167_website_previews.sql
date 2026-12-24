CREATE TABLE "website_edit_grants" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"site_id" uuid NOT NULL,
	"person_id" uuid NOT NULL,
	"code_hash" varchar(64) NOT NULL,
	"code_expires_at" timestamp with time zone NOT NULL,
	"token_hash" varchar(64),
	"expires_at" timestamp with time zone NOT NULL,
	"ended_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "website_previews" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"site_id" uuid NOT NULL,
	"organization_id" uuid NOT NULL,
	"code" varchar(20) NOT NULL,
	"change_id" uuid,
	"created_by_person_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "website_preview_code_valid" CHECK ("website_previews"."code" ~ '^[a-z0-9]{20}$')
);
--> statement-breakpoint
ALTER TABLE "website_change_jobs" ADD COLUMN "doing" jsonb;--> statement-breakpoint
ALTER TABLE "website_edit_grants" ADD CONSTRAINT "website_edit_grants_site_id_club_websites_id_fk" FOREIGN KEY ("site_id") REFERENCES "public"."club_websites"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "website_edit_grants" ADD CONSTRAINT "website_edit_grants_person_id_people_id_fk" FOREIGN KEY ("person_id") REFERENCES "public"."people"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "website_previews" ADD CONSTRAINT "website_previews_site_id_club_websites_id_fk" FOREIGN KEY ("site_id") REFERENCES "public"."club_websites"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "website_previews" ADD CONSTRAINT "website_previews_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "website_previews" ADD CONSTRAINT "website_previews_change_id_website_changes_id_fk" FOREIGN KEY ("change_id") REFERENCES "public"."website_changes"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "website_previews" ADD CONSTRAINT "website_previews_created_by_person_id_people_id_fk" FOREIGN KEY ("created_by_person_id") REFERENCES "public"."people"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "website_edit_grant_code_unique" ON "website_edit_grants" USING btree ("code_hash");--> statement-breakpoint
CREATE UNIQUE INDEX "website_edit_grant_token_unique" ON "website_edit_grants" USING btree ("token_hash");--> statement-breakpoint
CREATE INDEX "website_edit_grant_person_idx" ON "website_edit_grants" USING btree ("person_id","site_id");--> statement-breakpoint
CREATE UNIQUE INDEX "website_preview_code_unique" ON "website_previews" USING btree ("code");--> statement-breakpoint
CREATE UNIQUE INDEX "website_preview_change_unique" ON "website_previews" USING btree ("change_id");--> statement-breakpoint
CREATE INDEX "website_preview_site_idx" ON "website_previews" USING btree ("site_id","created_at");