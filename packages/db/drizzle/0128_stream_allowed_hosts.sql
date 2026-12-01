CREATE TABLE "stream_allowed_hosts" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"host_pattern" varchar(255) NOT NULL,
	"display_name" varchar(60) NOT NULL,
	"play_mode" varchar(16) NOT NULL,
	"embed_template" varchar(300),
	"active" boolean DEFAULT true NOT NULL,
	"added_by_person_id" uuid,
	"added_at" timestamp with time zone DEFAULT now() NOT NULL,
	"removed_by_person_id" uuid,
	"removed_at" timestamp with time zone,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "stream_allowed_hosts_play_mode_check" CHECK ("stream_allowed_hosts"."play_mode" IN ('embed', 'open-outside')),
	CONSTRAINT "stream_allowed_hosts_pattern_lower_check" CHECK ("stream_allowed_hosts"."host_pattern" = lower("stream_allowed_hosts"."host_pattern")),
	CONSTRAINT "stream_allowed_hosts_embed_template_check" CHECK ("stream_allowed_hosts"."play_mode" <> 'embed' OR "stream_allowed_hosts"."embed_template" IS NOT NULL),
	CONSTRAINT "stream_allowed_hosts_removed_check" CHECK ("stream_allowed_hosts"."removed_at" IS NULL OR "stream_allowed_hosts"."active" = false)
);
--> statement-breakpoint
ALTER TABLE "stream_allowed_hosts" ADD CONSTRAINT "stream_allowed_hosts_added_by_person_id_people_id_fk" FOREIGN KEY ("added_by_person_id") REFERENCES "public"."people"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "stream_allowed_hosts" ADD CONSTRAINT "stream_allowed_hosts_removed_by_person_id_people_id_fk" FOREIGN KEY ("removed_by_person_id") REFERENCES "public"."people"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "stream_allowed_hosts_live_pattern_unique" ON "stream_allowed_hosts" USING btree ("host_pattern") WHERE "stream_allowed_hosts"."removed_at" IS NULL;--> statement-breakpoint
CREATE INDEX "stream_allowed_hosts_active_idx" ON "stream_allowed_hosts" USING btree ("active");--> statement-breakpoint
-- The owner's list of 30 November 2026: each accepted service with its real
-- video hosts. Super Admins change the list in HQ from here on.
INSERT INTO "stream_allowed_hosts" ("host_pattern", "display_name", "play_mode", "embed_template") VALUES
	('youtube.com', 'YouTube', 'embed', 'https://www.youtube-nocookie.com/embed/{id}'),
	('www.youtube.com', 'YouTube', 'embed', 'https://www.youtube-nocookie.com/embed/{id}'),
	('m.youtube.com', 'YouTube', 'embed', 'https://www.youtube-nocookie.com/embed/{id}'),
	('youtu.be', 'YouTube', 'embed', 'https://www.youtube-nocookie.com/embed/{id}'),
	('youtube-nocookie.com', 'YouTube', 'embed', 'https://www.youtube-nocookie.com/embed/{id}'),
	('www.youtube-nocookie.com', 'YouTube', 'embed', 'https://www.youtube-nocookie.com/embed/{id}'),
	('*.cloudflarestream.com', 'Cloudflare Stream', 'embed', 'https://{host}/{id}/iframe'),
	('watch.cloudflarestream.com', 'Cloudflare Stream', 'embed', 'https://iframe.cloudflarestream.com/{id}'),
	('iframe.cloudflarestream.com', 'Cloudflare Stream', 'embed', 'https://iframe.cloudflarestream.com/{id}'),
	('*.videodelivery.net', 'Cloudflare Stream', 'embed', 'https://iframe.videodelivery.net/{id}'),
	('vimeo.com', 'Vimeo', 'embed', 'https://player.vimeo.com/video/{id}'),
	('player.vimeo.com', 'Vimeo', 'embed', 'https://player.vimeo.com/video/{id}'),
	('volleyballworld.com', 'Volleyball World', 'open-outside', NULL),
	('www.volleyballworld.com', 'Volleyball World', 'open-outside', NULL),
	('tv.volleyballworld.com', 'Volleyball World', 'open-outside', NULL),
	('avp.com', 'AVP', 'open-outside', NULL),
	('www.avp.com', 'AVP', 'open-outside', NULL)
ON CONFLICT DO NOTHING;
