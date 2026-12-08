CREATE TABLE "organization_staff_media" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" uuid NOT NULL,
	"staff_profile_id" uuid NOT NULL,
	"library_asset_id" uuid NOT NULL,
	"kind" varchar(16) NOT NULL,
	"caption" text,
	"alt_text" text,
	"sort_order" integer DEFAULT 0 NOT NULL,
	"show_on_profile" boolean DEFAULT false NOT NULL,
	"shows_minors" boolean DEFAULT false NOT NULL,
	"created_by_person_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"removed_at" timestamp with time zone,
	CONSTRAINT "organization_staff_media_kind_check" CHECK ("organization_staff_media"."kind" IN ('portrait', 'playing', 'coaching', 'other')),
	CONSTRAINT "organization_staff_media_caption_check" CHECK ("organization_staff_media"."caption" IS NULL OR char_length("organization_staff_media"."caption") <= 280),
	CONSTRAINT "organization_staff_media_minors_private_check" CHECK (NOT ("organization_staff_media"."show_on_profile" AND "organization_staff_media"."shows_minors"))
);
--> statement-breakpoint
CREATE TABLE "organization_staff_player_links" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" uuid NOT NULL,
	"staff_profile_id" uuid NOT NULL,
	"player_person_id" uuid,
	"status" varchar(16) NOT NULL,
	"method" varchar(16),
	"token_hash" varchar(64),
	"expires_at" timestamp with time zone,
	"requested_by_person_id" uuid,
	"linked_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "organization_staff_player_links_status_check" CHECK ("organization_staff_player_links"."status" IN ('pending', 'linked')),
	CONSTRAINT "organization_staff_player_links_method_check" CHECK ("organization_staff_player_links"."method" IS NULL OR "organization_staff_player_links"."method" IN ('same-person', 'confirmed')),
	CONSTRAINT "organization_staff_player_links_shape_check" CHECK (("organization_staff_player_links"."status" = 'linked' AND "organization_staff_player_links"."player_person_id" IS NOT NULL AND "organization_staff_player_links"."method" IS NOT NULL AND "organization_staff_player_links"."token_hash" IS NULL)
        OR ("organization_staff_player_links"."status" = 'pending' AND "organization_staff_player_links"."token_hash" IS NOT NULL AND "organization_staff_player_links"."expires_at" IS NOT NULL))
);
--> statement-breakpoint
ALTER TABLE "organization_brand_assets" DROP CONSTRAINT "organization_brand_assets_kind_check";--> statement-breakpoint
ALTER TABLE "organization_brand_assets" ADD COLUMN "subject_staff_profile_id" uuid;--> statement-breakpoint
ALTER TABLE "organization_brand_assets" ADD COLUMN "caption" text;--> statement-breakpoint
ALTER TABLE "organization_brand_assets" ADD COLUMN "alt_text" text;--> statement-breakpoint
ALTER TABLE "organization_brand_assets" ADD COLUMN "shows_minors" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "organization_staff_media" ADD CONSTRAINT "organization_staff_media_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "organization_staff_media" ADD CONSTRAINT "organization_staff_media_staff_profile_id_organization_staff_profiles_id_fk" FOREIGN KEY ("staff_profile_id") REFERENCES "public"."organization_staff_profiles"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "organization_staff_media" ADD CONSTRAINT "organization_staff_media_library_asset_id_organization_brand_assets_id_fk" FOREIGN KEY ("library_asset_id") REFERENCES "public"."organization_brand_assets"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "organization_staff_media" ADD CONSTRAINT "organization_staff_media_created_by_person_id_people_id_fk" FOREIGN KEY ("created_by_person_id") REFERENCES "public"."people"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "organization_staff_player_links" ADD CONSTRAINT "organization_staff_player_links_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "organization_staff_player_links" ADD CONSTRAINT "organization_staff_player_links_staff_profile_id_organization_staff_profiles_id_fk" FOREIGN KEY ("staff_profile_id") REFERENCES "public"."organization_staff_profiles"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "organization_staff_player_links" ADD CONSTRAINT "organization_staff_player_links_player_person_id_people_id_fk" FOREIGN KEY ("player_person_id") REFERENCES "public"."people"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "organization_staff_player_links" ADD CONSTRAINT "organization_staff_player_links_requested_by_person_id_people_id_fk" FOREIGN KEY ("requested_by_person_id") REFERENCES "public"."people"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "organization_staff_media_profile_idx" ON "organization_staff_media" USING btree ("organization_id","staff_profile_id","sort_order");--> statement-breakpoint
CREATE UNIQUE INDEX "organization_staff_media_one_portrait" ON "organization_staff_media" USING btree ("staff_profile_id") WHERE "organization_staff_media"."kind" = 'portrait' AND "organization_staff_media"."removed_at" IS NULL;--> statement-breakpoint
CREATE UNIQUE INDEX "organization_staff_player_links_profile_unique" ON "organization_staff_player_links" USING btree ("staff_profile_id");--> statement-breakpoint
CREATE UNIQUE INDEX "organization_staff_player_links_token_unique" ON "organization_staff_player_links" USING btree ("token_hash");--> statement-breakpoint
CREATE INDEX "organization_staff_player_links_player_idx" ON "organization_staff_player_links" USING btree ("player_person_id");--> statement-breakpoint
ALTER TABLE "organization_brand_assets" ADD CONSTRAINT "organization_brand_assets_subject_staff_profile_id_organization_staff_profiles_id_fk" FOREIGN KEY ("subject_staff_profile_id") REFERENCES "public"."organization_staff_profiles"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "organization_brand_assets_subject_idx" ON "organization_brand_assets" USING btree ("organization_id","subject_staff_profile_id");--> statement-breakpoint
ALTER TABLE "organization_brand_assets" ADD CONSTRAINT "organization_brand_assets_kind_check" CHECK ("organization_brand_assets"."kind" IN ('logo-original', 'logo-improved', 'inspiration-image', 'inspiration-video', 'library-image', 'library-video'));