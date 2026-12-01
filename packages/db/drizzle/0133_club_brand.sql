CREATE TABLE "organization_brand_assets" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" uuid NOT NULL,
	"kind" varchar(24) NOT NULL,
	"url" text NOT NULL,
	"content_type" varchar(64) NOT NULL,
	"bytes" integer NOT NULL,
	"width" integer,
	"height" integer,
	"frame_url" text,
	"source_asset_id" uuid,
	"uploaded_by_person_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"removed_at" timestamp with time zone,
	CONSTRAINT "organization_brand_assets_kind_check" CHECK ("organization_brand_assets"."kind" IN ('logo-original', 'logo-improved', 'inspiration-image', 'inspiration-video')),
	CONSTRAINT "organization_brand_assets_bytes_check" CHECK ("organization_brand_assets"."bytes" > 0)
);
--> statement-breakpoint
CREATE TABLE "organization_card_backgrounds" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" uuid NOT NULL,
	"status" varchar(16) DEFAULT 'queued' NOT NULL,
	"motion_style" varchar(24) NOT NULL,
	"prompt" text,
	"inspiration_asset_ids" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"brand_snapshot" jsonb NOT NULL,
	"provider" varchar(24) NOT NULL,
	"provider_ref" jsonb,
	"failure_code" varchar(32),
	"failure_reference" varchar(64),
	"loop_url" text,
	"loop_bytes" integer,
	"poster_url" text,
	"still_url" text,
	"contrast" jsonb,
	"requested_by_person_id" uuid,
	"requested_at" timestamp with time zone DEFAULT now() NOT NULL,
	"started_at" timestamp with time zone,
	"completed_at" timestamp with time zone,
	"published_at" timestamp with time zone,
	"published_by_person_id" uuid,
	"retired_at" timestamp with time zone,
	"discarded_at" timestamp with time zone,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "organization_card_backgrounds_status_check" CHECK ("organization_card_backgrounds"."status" IN ('queued', 'making', 'ready', 'failed', 'discarded')),
	CONSTRAINT "organization_card_backgrounds_motion_style_check" CHECK ("organization_card_backgrounds"."motion_style" IN ('sand-drift', 'water-light', 'dusk-sky', 'abstract-colour')),
	CONSTRAINT "organization_card_backgrounds_ready_check" CHECK ("organization_card_backgrounds"."status" <> 'ready' OR ("organization_card_backgrounds"."loop_url" IS NOT NULL AND "organization_card_backgrounds"."poster_url" IS NOT NULL AND "organization_card_backgrounds"."still_url" IS NOT NULL AND "organization_card_backgrounds"."loop_bytes" > 0)),
	CONSTRAINT "organization_card_backgrounds_published_check" CHECK ("organization_card_backgrounds"."published_at" IS NULL OR "organization_card_backgrounds"."status" = 'ready'),
	CONSTRAINT "organization_card_backgrounds_failed_check" CHECK ("organization_card_backgrounds"."status" <> 'failed' OR ("organization_card_backgrounds"."failure_code" IS NOT NULL AND "organization_card_backgrounds"."failure_reference" IS NOT NULL))
);
--> statement-breakpoint
CREATE TABLE "organization_logo_versions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" uuid NOT NULL,
	"source_asset_id" uuid NOT NULL,
	"square_ground" varchar(16) NOT NULL,
	"wide_ground" varchar(16) NOT NULL,
	"sizes" jsonb NOT NULL,
	"crop" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"active" boolean DEFAULT true NOT NULL,
	"created_by_person_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"replaced_at" timestamp with time zone,
	CONSTRAINT "organization_logo_versions_square_ground_check" CHECK ("organization_logo_versions"."square_ground" IN ('transparent', 'light', 'dark')),
	CONSTRAINT "organization_logo_versions_wide_ground_check" CHECK ("organization_logo_versions"."wide_ground" IN ('transparent', 'light', 'dark'))
);
--> statement-breakpoint
ALTER TABLE "organization_brand_assets" ADD CONSTRAINT "organization_brand_assets_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "organization_brand_assets" ADD CONSTRAINT "organization_brand_assets_uploaded_by_person_id_people_id_fk" FOREIGN KEY ("uploaded_by_person_id") REFERENCES "public"."people"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "organization_card_backgrounds" ADD CONSTRAINT "organization_card_backgrounds_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "organization_card_backgrounds" ADD CONSTRAINT "organization_card_backgrounds_requested_by_person_id_people_id_fk" FOREIGN KEY ("requested_by_person_id") REFERENCES "public"."people"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "organization_card_backgrounds" ADD CONSTRAINT "organization_card_backgrounds_published_by_person_id_people_id_fk" FOREIGN KEY ("published_by_person_id") REFERENCES "public"."people"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "organization_logo_versions" ADD CONSTRAINT "organization_logo_versions_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "organization_logo_versions" ADD CONSTRAINT "organization_logo_versions_source_asset_id_organization_brand_assets_id_fk" FOREIGN KEY ("source_asset_id") REFERENCES "public"."organization_brand_assets"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "organization_logo_versions" ADD CONSTRAINT "organization_logo_versions_created_by_person_id_people_id_fk" FOREIGN KEY ("created_by_person_id") REFERENCES "public"."people"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "organization_brand_assets_org_kind_idx" ON "organization_brand_assets" USING btree ("organization_id","kind","created_at");--> statement-breakpoint
CREATE UNIQUE INDEX "organization_card_backgrounds_one_in_flight" ON "organization_card_backgrounds" USING btree ("organization_id") WHERE "organization_card_backgrounds"."status" IN ('queued', 'making');--> statement-breakpoint
CREATE UNIQUE INDEX "organization_card_backgrounds_one_published" ON "organization_card_backgrounds" USING btree ("organization_id") WHERE "organization_card_backgrounds"."published_at" IS NOT NULL AND "organization_card_backgrounds"."retired_at" IS NULL;--> statement-breakpoint
CREATE INDEX "organization_card_backgrounds_org_idx" ON "organization_card_backgrounds" USING btree ("organization_id","requested_at");--> statement-breakpoint
CREATE INDEX "organization_card_backgrounds_status_idx" ON "organization_card_backgrounds" USING btree ("status");--> statement-breakpoint
CREATE UNIQUE INDEX "organization_logo_versions_active_unique" ON "organization_logo_versions" USING btree ("organization_id") WHERE "organization_logo_versions"."active";--> statement-breakpoint
CREATE INDEX "organization_logo_versions_org_idx" ON "organization_logo_versions" USING btree ("organization_id","created_at");