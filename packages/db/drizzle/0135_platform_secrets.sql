CREATE TABLE "platform_secrets" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"name" varchar(96) NOT NULL,
	"ciphertext" text NOT NULL,
	"nonce" varchar(24) NOT NULL,
	"auth_tag" varchar(32) NOT NULL,
	"key_id" varchar(32) NOT NULL,
	"hint" varchar(4),
	"version" integer DEFAULT 1 NOT NULL,
	"set_by_person_id" uuid,
	"set_at" timestamp with time zone DEFAULT now() NOT NULL,
	"last_verified_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "platform_secrets_name_check" CHECK ("platform_secrets"."name" ~ '^[a-z][a-zA-Z0-9]*(\.[a-z][a-zA-Z0-9]*)+$'),
	CONSTRAINT "platform_secrets_version_check" CHECK ("platform_secrets"."version" >= 1),
	CONSTRAINT "platform_secrets_sealed_check" CHECK (char_length("platform_secrets"."ciphertext") > 0 AND char_length("platform_secrets"."nonce") = 16 AND char_length("platform_secrets"."auth_tag") = 24)
);
--> statement-breakpoint
ALTER TABLE "platform_secrets" ADD CONSTRAINT "platform_secrets_set_by_person_id_people_id_fk" FOREIGN KEY ("set_by_person_id") REFERENCES "public"."people"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "platform_secrets_name_unique" ON "platform_secrets" USING btree ("name");