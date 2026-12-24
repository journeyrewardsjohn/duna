CREATE TABLE "website_approved_domains" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"site_id" uuid NOT NULL,
	"organization_id" uuid NOT NULL,
	"domain" varchar(253) NOT NULL,
	"approved_by_person_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "website_approved_domain_valid" CHECK ("website_approved_domains"."domain" ~ '^([a-z0-9]([a-z0-9-]*[a-z0-9])?[.])+[a-z0-9-]{2,63}$')
);
--> statement-breakpoint
CREATE TABLE "website_attachments" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"site_id" uuid NOT NULL,
	"organization_id" uuid NOT NULL,
	"change_id" uuid,
	"uploaded_by_person_id" uuid,
	"kind" varchar(8) NOT NULL,
	"file_name" varchar(180) NOT NULL,
	"content_type" varchar(100) NOT NULL,
	"bytes" integer NOT NULL,
	"url" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "website_attachment_kind_valid" CHECK ("website_attachments"."kind" IN ('image', 'video', 'document')),
	CONSTRAINT "website_attachment_bytes_valid" CHECK ("website_attachments"."bytes" > 0)
);
--> statement-breakpoint
CREATE TABLE "website_change_work" (
	"change_id" uuid PRIMARY KEY NOT NULL,
	"site_id" uuid NOT NULL,
	"organization_id" uuid NOT NULL,
	"phase" varchar(8) DEFAULT 'edit' NOT NULL,
	"requested_by_person_id" uuid NOT NULL,
	"round" integer DEFAULT 1 NOT NULL,
	"request" text,
	"files" jsonb,
	"summary" text,
	"branch" text NOT NULL,
	"base_commit" varchar(40) NOT NULL,
	"head_commit" varchar(40),
	"deployment_id" text,
	"build_error" text,
	"attempts" integer DEFAULT 0 NOT NULL,
	"repairs" integer DEFAULT 0 NOT NULL,
	"lease_id" uuid,
	"lease_expires_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "website_change_work_phase_valid" CHECK ("website_change_work"."phase" IN ('edit', 'build', 'idle')),
	CONSTRAINT "website_change_work_build_shape" CHECK ("website_change_work"."phase" <> 'build' OR "website_change_work"."head_commit" IS NOT NULL)
);
--> statement-breakpoint
CREATE TABLE "website_publish_jobs" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"site_id" uuid NOT NULL,
	"organization_id" uuid NOT NULL,
	"kind" varchar(8) NOT NULL,
	"change_id" uuid,
	"reverses_event_id" uuid,
	"revision_id" uuid,
	"restores_commit" varchar(40),
	"base_commit" varchar(40) NOT NULL,
	"target_commit" varchar(40),
	"deployment_id" text,
	"status" varchar(10) DEFAULT 'queued' NOT NULL,
	"error" text,
	"actor_person_id" uuid NOT NULL,
	"idempotency_key" varchar(200) NOT NULL,
	"lease_id" uuid,
	"lease_expires_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "website_publish_job_kind_valid" CHECK ("website_publish_jobs"."kind" IN ('publish', 'undo', 'restore')),
	CONSTRAINT "website_publish_job_status_valid" CHECK ("website_publish_jobs"."status" IN ('queued', 'deploying', 'published', 'failed')),
	CONSTRAINT "website_publish_job_deploying_shape" CHECK ("website_publish_jobs"."status" NOT IN ('deploying', 'published') OR ("website_publish_jobs"."target_commit" IS NOT NULL AND "website_publish_jobs"."revision_id" IS NOT NULL))
);
--> statement-breakpoint
CREATE TABLE "website_sources" (
	"site_id" uuid PRIMARY KEY NOT NULL,
	"organization_id" uuid NOT NULL,
	"repository" text NOT NULL,
	"directory" text NOT NULL,
	"branch" text NOT NULL,
	"hosting_project_id" text NOT NULL,
	"address" text NOT NULL,
	"live_commit" varchar(40) NOT NULL,
	"connected_by_person_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "website_source_commit_valid" CHECK ("website_sources"."live_commit" ~ '^[0-9a-f]{40}$')
);
--> statement-breakpoint
ALTER TABLE "organizations" ADD COLUMN "website_comped_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "website_approved_domains" ADD CONSTRAINT "website_approved_domains_site_id_club_websites_id_fk" FOREIGN KEY ("site_id") REFERENCES "public"."club_websites"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "website_approved_domains" ADD CONSTRAINT "website_approved_domains_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "website_approved_domains" ADD CONSTRAINT "website_approved_domains_approved_by_person_id_people_id_fk" FOREIGN KEY ("approved_by_person_id") REFERENCES "public"."people"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "website_attachments" ADD CONSTRAINT "website_attachments_site_id_club_websites_id_fk" FOREIGN KEY ("site_id") REFERENCES "public"."club_websites"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "website_attachments" ADD CONSTRAINT "website_attachments_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "website_attachments" ADD CONSTRAINT "website_attachments_change_id_website_changes_id_fk" FOREIGN KEY ("change_id") REFERENCES "public"."website_changes"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "website_attachments" ADD CONSTRAINT "website_attachments_uploaded_by_person_id_people_id_fk" FOREIGN KEY ("uploaded_by_person_id") REFERENCES "public"."people"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "website_change_work" ADD CONSTRAINT "website_change_work_change_id_website_changes_id_fk" FOREIGN KEY ("change_id") REFERENCES "public"."website_changes"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "website_change_work" ADD CONSTRAINT "website_change_work_site_id_club_websites_id_fk" FOREIGN KEY ("site_id") REFERENCES "public"."club_websites"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "website_change_work" ADD CONSTRAINT "website_change_work_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "website_change_work" ADD CONSTRAINT "website_change_work_requested_by_person_id_people_id_fk" FOREIGN KEY ("requested_by_person_id") REFERENCES "public"."people"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "website_publish_jobs" ADD CONSTRAINT "website_publish_jobs_site_id_club_websites_id_fk" FOREIGN KEY ("site_id") REFERENCES "public"."club_websites"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "website_publish_jobs" ADD CONSTRAINT "website_publish_jobs_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "website_publish_jobs" ADD CONSTRAINT "website_publish_jobs_change_id_website_changes_id_fk" FOREIGN KEY ("change_id") REFERENCES "public"."website_changes"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "website_publish_jobs" ADD CONSTRAINT "website_publish_jobs_revision_id_website_revisions_id_fk" FOREIGN KEY ("revision_id") REFERENCES "public"."website_revisions"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "website_publish_jobs" ADD CONSTRAINT "website_publish_jobs_actor_person_id_people_id_fk" FOREIGN KEY ("actor_person_id") REFERENCES "public"."people"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "website_sources" ADD CONSTRAINT "website_sources_site_id_club_websites_id_fk" FOREIGN KEY ("site_id") REFERENCES "public"."club_websites"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "website_sources" ADD CONSTRAINT "website_sources_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "website_sources" ADD CONSTRAINT "website_sources_connected_by_person_id_people_id_fk" FOREIGN KEY ("connected_by_person_id") REFERENCES "public"."people"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "website_approved_domain_unique" ON "website_approved_domains" USING btree ("site_id","domain");--> statement-breakpoint
CREATE UNIQUE INDEX "website_attachment_url_unique" ON "website_attachments" USING btree ("url");--> statement-breakpoint
CREATE INDEX "website_attachment_change_idx" ON "website_attachments" USING btree ("change_id");--> statement-breakpoint
CREATE INDEX "website_attachment_site_idx" ON "website_attachments" USING btree ("site_id","created_at");--> statement-breakpoint
CREATE INDEX "website_change_work_phase_idx" ON "website_change_work" USING btree ("phase","updated_at");--> statement-breakpoint
CREATE UNIQUE INDEX "website_publish_job_key_unique" ON "website_publish_jobs" USING btree ("site_id","idempotency_key");--> statement-breakpoint
CREATE UNIQUE INDEX "website_publish_job_active_unique" ON "website_publish_jobs" USING btree ("site_id") WHERE "website_publish_jobs"."status" IN ('queued', 'deploying');--> statement-breakpoint
CREATE UNIQUE INDEX "website_source_place_unique" ON "website_sources" USING btree ("repository","directory");--> statement-breakpoint
CREATE INDEX "website_source_org_idx" ON "website_sources" USING btree ("organization_id");