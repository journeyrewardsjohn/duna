CREATE TABLE "connect_authorization_codes" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"code_hash" varchar(64) NOT NULL,
	"person_id" uuid NOT NULL,
	"organization_id" uuid NOT NULL,
	"origin_id" uuid NOT NULL,
	"grant_id" uuid NOT NULL,
	"redirect_uri" text NOT NULL,
	"code_challenge" varchar(128) NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"consumed_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "connect_refresh_tokens" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"session_id" uuid NOT NULL,
	"token_hash" varchar(64) NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"rotated_at" timestamp with time zone
);
--> statement-breakpoint
CREATE TABLE "connect_site_grants" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"person_id" uuid NOT NULL,
	"organization_id" uuid NOT NULL,
	"origin_id" uuid NOT NULL,
	"granted_at" timestamp with time zone DEFAULT now() NOT NULL,
	"revoked_at" timestamp with time zone,
	"revoked_reason" varchar(32)
);
--> statement-breakpoint
CREATE TABLE "connect_site_origins" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" uuid NOT NULL,
	"origin" varchar(300) NOT NULL,
	"added_by_person_id" uuid,
	"added_at" timestamp with time zone DEFAULT now() NOT NULL,
	"removed_by_person_id" uuid,
	"removed_at" timestamp with time zone,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "connect_site_origins_lower_check" CHECK ("connect_site_origins"."origin" = lower("connect_site_origins"."origin")),
	CONSTRAINT "connect_site_origins_scheme_check" CHECK ("connect_site_origins"."origin" LIKE 'https://%' OR "connect_site_origins"."origin" LIKE 'http://localhost:%' OR "connect_site_origins"."origin" LIKE 'http://127.0.0.1:%')
);
--> statement-breakpoint
CREATE TABLE "connect_site_sessions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"person_id" uuid NOT NULL,
	"organization_id" uuid NOT NULL,
	"origin_id" uuid NOT NULL,
	"grant_id" uuid NOT NULL,
	"origin" varchar(300) NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"last_used_at" timestamp with time zone DEFAULT now() NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"revoked_at" timestamp with time zone,
	"revoked_reason" varchar(32),
	CONSTRAINT "connect_site_sessions_reason_check" CHECK ("connect_site_sessions"."revoked_reason" IS NULL OR "connect_site_sessions"."revoked_reason" IN ('signed-out', 'member-revoked', 'origin-removed', 'refresh-reuse'))
);
--> statement-breakpoint
ALTER TABLE "connect_authorization_codes" ADD CONSTRAINT "connect_authorization_codes_person_id_people_id_fk" FOREIGN KEY ("person_id") REFERENCES "public"."people"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "connect_authorization_codes" ADD CONSTRAINT "connect_authorization_codes_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "connect_authorization_codes" ADD CONSTRAINT "connect_authorization_codes_origin_id_connect_site_origins_id_fk" FOREIGN KEY ("origin_id") REFERENCES "public"."connect_site_origins"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "connect_authorization_codes" ADD CONSTRAINT "connect_authorization_codes_grant_id_connect_site_grants_id_fk" FOREIGN KEY ("grant_id") REFERENCES "public"."connect_site_grants"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "connect_refresh_tokens" ADD CONSTRAINT "connect_refresh_tokens_session_id_connect_site_sessions_id_fk" FOREIGN KEY ("session_id") REFERENCES "public"."connect_site_sessions"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "connect_site_grants" ADD CONSTRAINT "connect_site_grants_person_id_people_id_fk" FOREIGN KEY ("person_id") REFERENCES "public"."people"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "connect_site_grants" ADD CONSTRAINT "connect_site_grants_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "connect_site_grants" ADD CONSTRAINT "connect_site_grants_origin_id_connect_site_origins_id_fk" FOREIGN KEY ("origin_id") REFERENCES "public"."connect_site_origins"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "connect_site_origins" ADD CONSTRAINT "connect_site_origins_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "connect_site_origins" ADD CONSTRAINT "connect_site_origins_added_by_person_id_people_id_fk" FOREIGN KEY ("added_by_person_id") REFERENCES "public"."people"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "connect_site_origins" ADD CONSTRAINT "connect_site_origins_removed_by_person_id_people_id_fk" FOREIGN KEY ("removed_by_person_id") REFERENCES "public"."people"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "connect_site_sessions" ADD CONSTRAINT "connect_site_sessions_person_id_people_id_fk" FOREIGN KEY ("person_id") REFERENCES "public"."people"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "connect_site_sessions" ADD CONSTRAINT "connect_site_sessions_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "connect_site_sessions" ADD CONSTRAINT "connect_site_sessions_origin_id_connect_site_origins_id_fk" FOREIGN KEY ("origin_id") REFERENCES "public"."connect_site_origins"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "connect_site_sessions" ADD CONSTRAINT "connect_site_sessions_grant_id_connect_site_grants_id_fk" FOREIGN KEY ("grant_id") REFERENCES "public"."connect_site_grants"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "connect_authorization_codes_hash_unique" ON "connect_authorization_codes" USING btree ("code_hash");--> statement-breakpoint
CREATE INDEX "connect_authorization_codes_expiry_idx" ON "connect_authorization_codes" USING btree ("expires_at");--> statement-breakpoint
CREATE UNIQUE INDEX "connect_refresh_tokens_hash_unique" ON "connect_refresh_tokens" USING btree ("token_hash");--> statement-breakpoint
CREATE INDEX "connect_refresh_tokens_session_idx" ON "connect_refresh_tokens" USING btree ("session_id");--> statement-breakpoint
CREATE UNIQUE INDEX "connect_site_grants_live_unique" ON "connect_site_grants" USING btree ("person_id","organization_id","origin_id") WHERE "connect_site_grants"."revoked_at" IS NULL;--> statement-breakpoint
CREATE INDEX "connect_site_grants_origin_idx" ON "connect_site_grants" USING btree ("origin_id");--> statement-breakpoint
CREATE UNIQUE INDEX "connect_site_origins_live_unique" ON "connect_site_origins" USING btree ("organization_id","origin") WHERE "connect_site_origins"."removed_at" IS NULL;--> statement-breakpoint
CREATE INDEX "connect_site_origins_organization_idx" ON "connect_site_origins" USING btree ("organization_id");--> statement-breakpoint
CREATE INDEX "connect_site_sessions_person_idx" ON "connect_site_sessions" USING btree ("person_id");--> statement-breakpoint
CREATE INDEX "connect_site_sessions_grant_idx" ON "connect_site_sessions" USING btree ("grant_id");--> statement-breakpoint
CREATE INDEX "connect_site_sessions_origin_idx" ON "connect_site_sessions" USING btree ("origin_id");