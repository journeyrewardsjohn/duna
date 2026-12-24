CREATE TABLE "video_guest_tags" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"video_id" uuid NOT NULL,
	"side" varchar(1) NOT NULL,
	"display_name" varchar(120) NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "video_guest_tag_side_valid" CHECK ("video_guest_tags"."side" IN ('A', 'B'))
);
--> statement-breakpoint
CREATE TABLE "video_sides" (
	"video_id" uuid NOT NULL,
	"side" varchar(1) NOT NULL,
	"label" varchar(80),
	"organization_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "video_sides_video_id_side_pk" PRIMARY KEY("video_id","side"),
	CONSTRAINT "video_side_valid" CHECK ("video_sides"."side" IN ('A', 'B'))
);
--> statement-breakpoint
ALTER TABLE "videos" DROP CONSTRAINT "video_category_association";--> statement-breakpoint
ALTER TABLE "video_participants" ADD COLUMN "side" varchar(1);--> statement-breakpoint
ALTER TABLE "videos" ADD COLUMN "tagged_film" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "video_guest_tags" ADD CONSTRAINT "video_guest_tags_video_id_videos_id_fk" FOREIGN KEY ("video_id") REFERENCES "public"."videos"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "video_sides" ADD CONSTRAINT "video_sides_video_id_videos_id_fk" FOREIGN KEY ("video_id") REFERENCES "public"."videos"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "video_sides" ADD CONSTRAINT "video_sides_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "video_guest_tag_video_idx" ON "video_guest_tags" USING btree ("video_id");--> statement-breakpoint
ALTER TABLE "video_participants" ADD CONSTRAINT "video_participant_side_valid" CHECK ("video_participants"."side" IS NULL OR "video_participants"."side" IN ('A', 'B'));--> statement-breakpoint
ALTER TABLE "videos" ADD CONSTRAINT "video_category_association" CHECK (("videos"."category" <> 'event' OR "videos"."event_id" IS NOT NULL) AND ("videos"."category" <> 'match' OR "videos"."match_id" IS NOT NULL OR "videos"."tagged_film"));