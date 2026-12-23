CREATE TABLE "training_tryout_programs" (
	"tryout_id" uuid NOT NULL,
	"program_id" uuid NOT NULL,
	"sort_order" integer DEFAULT 0 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "training_tryout_programs_tryout_id_program_id_pk" PRIMARY KEY("tryout_id","program_id")
);
--> statement-breakpoint
CREATE TABLE "training_tryout_registrations" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tryout_id" uuid NOT NULL,
	"organization_id" uuid NOT NULL,
	"person_id" uuid NOT NULL,
	"registered_by_person_id" uuid,
	"interest_program_id" uuid,
	"status" varchar(16) NOT NULL,
	"amount_minor" integer NOT NULL,
	"currency" varchar(3) DEFAULT 'USD' NOT NULL,
	"held_until" timestamp with time zone,
	"order_id" uuid,
	"confirmed_at" timestamp with time zone,
	"cancelled_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "training_tryout_registration_status_valid" CHECK ("training_tryout_registrations"."status" IN ('pending-payment', 'confirmed', 'cancelled')),
	CONSTRAINT "training_tryout_registration_amount_valid" CHECK ("training_tryout_registrations"."amount_minor" >= 0),
	CONSTRAINT "training_tryout_registration_currency_valid" CHECK ("training_tryout_registrations"."currency" ~ '^[A-Z]{3}$'),
	CONSTRAINT "training_tryout_registration_hold_shape" CHECK ("training_tryout_registrations"."status" <> 'pending-payment' OR "training_tryout_registrations"."held_until" IS NOT NULL),
	CONSTRAINT "training_tryout_registration_confirmed_shape" CHECK ("training_tryout_registrations"."status" <> 'confirmed' OR "training_tryout_registrations"."confirmed_at" IS NOT NULL),
	CONSTRAINT "training_tryout_registration_cancelled_shape" CHECK (("training_tryout_registrations"."status" = 'cancelled') = ("training_tryout_registrations"."cancelled_at" IS NOT NULL))
);
--> statement-breakpoint
ALTER TABLE "training_team_changes" DROP CONSTRAINT "training_team_change_kind_valid";--> statement-breakpoint
ALTER TABLE "training_team_results" ADD COLUMN "answer" varchar(12);--> statement-breakpoint
ALTER TABLE "training_team_results" ADD COLUMN "answered_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "training_team_results" ADD COLUMN "answered_by_person_id" uuid;--> statement-breakpoint
ALTER TABLE "training_team_results" ADD COLUMN "decline_reason" varchar(16);--> statement-breakpoint
ALTER TABLE "training_team_results" ADD COLUMN "decline_note" text;--> statement-breakpoint
ALTER TABLE "training_team_results" ADD COLUMN "stepped_to_team_id" uuid;--> statement-breakpoint
ALTER TABLE "training_team_sets" ADD COLUMN "asks_to_accept" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "training_team_sets" ADD COLUMN "answer_by" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "training_teams" ADD COLUMN "step_down_team_id" uuid;--> statement-breakpoint
ALTER TABLE "training_tryout_attendees" ADD COLUMN "interest_program_id" uuid;--> statement-breakpoint
ALTER TABLE "training_tryouts" ADD COLUMN "fee_minor" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "training_tryouts" ADD COLUMN "currency" varchar(3) DEFAULT 'USD' NOT NULL;--> statement-breakpoint
ALTER TABLE "training_tryouts" ADD COLUMN "capacity" integer;--> statement-breakpoint
ALTER TABLE "training_tryouts" ADD COLUMN "born_from" date;--> statement-breakpoint
ALTER TABLE "training_tryouts" ADD COLUMN "born_to" date;--> statement-breakpoint
ALTER TABLE "training_tryouts" ADD COLUMN "waiver_document_id" uuid;--> statement-breakpoint
ALTER TABLE "training_tryouts" ADD COLUMN "catalog_item_id" uuid;--> statement-breakpoint
ALTER TABLE "training_tryouts" ADD COLUMN "catalog_variant_id" uuid;--> statement-breakpoint
ALTER TABLE "training_tryout_programs" ADD CONSTRAINT "training_tryout_programs_tryout_id_training_tryouts_id_fk" FOREIGN KEY ("tryout_id") REFERENCES "public"."training_tryouts"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "training_tryout_programs" ADD CONSTRAINT "training_tryout_programs_program_id_training_programs_id_fk" FOREIGN KEY ("program_id") REFERENCES "public"."training_programs"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "training_tryout_registrations" ADD CONSTRAINT "training_tryout_registrations_tryout_id_training_tryouts_id_fk" FOREIGN KEY ("tryout_id") REFERENCES "public"."training_tryouts"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "training_tryout_registrations" ADD CONSTRAINT "training_tryout_registrations_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "training_tryout_registrations" ADD CONSTRAINT "training_tryout_registrations_person_id_people_id_fk" FOREIGN KEY ("person_id") REFERENCES "public"."people"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "training_tryout_registrations" ADD CONSTRAINT "training_tryout_registrations_registered_by_person_id_people_id_fk" FOREIGN KEY ("registered_by_person_id") REFERENCES "public"."people"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "training_tryout_registrations" ADD CONSTRAINT "training_tryout_registrations_interest_program_id_training_programs_id_fk" FOREIGN KEY ("interest_program_id") REFERENCES "public"."training_programs"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "training_tryout_registrations" ADD CONSTRAINT "training_tryout_registrations_order_id_orders_id_fk" FOREIGN KEY ("order_id") REFERENCES "public"."orders"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "training_tryout_program_link_idx" ON "training_tryout_programs" USING btree ("program_id");--> statement-breakpoint
CREATE UNIQUE INDEX "training_tryout_registration_one_open" ON "training_tryout_registrations" USING btree ("tryout_id","person_id") WHERE "training_tryout_registrations"."status" <> 'cancelled';--> statement-breakpoint
CREATE INDEX "training_tryout_registration_person_idx" ON "training_tryout_registrations" USING btree ("person_id");--> statement-breakpoint
CREATE INDEX "training_tryout_registration_order_idx" ON "training_tryout_registrations" USING btree ("order_id");--> statement-breakpoint
ALTER TABLE "training_team_results" ADD CONSTRAINT "training_team_results_answered_by_person_id_people_id_fk" FOREIGN KEY ("answered_by_person_id") REFERENCES "public"."people"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "training_team_results" ADD CONSTRAINT "training_team_results_stepped_to_team_id_training_teams_id_fk" FOREIGN KEY ("stepped_to_team_id") REFERENCES "public"."training_teams"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "training_teams" ADD CONSTRAINT "training_teams_step_down_team_id_training_teams_id_fk" FOREIGN KEY ("step_down_team_id") REFERENCES "public"."training_teams"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "training_tryout_attendees" ADD CONSTRAINT "training_tryout_attendees_interest_program_id_training_programs_id_fk" FOREIGN KEY ("interest_program_id") REFERENCES "public"."training_programs"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "training_tryouts" ADD CONSTRAINT "training_tryouts_waiver_document_id_waiver_documents_id_fk" FOREIGN KEY ("waiver_document_id") REFERENCES "public"."waiver_documents"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "training_tryouts" ADD CONSTRAINT "training_tryouts_catalog_item_id_catalog_items_id_fk" FOREIGN KEY ("catalog_item_id") REFERENCES "public"."catalog_items"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "training_tryouts" ADD CONSTRAINT "training_tryouts_catalog_variant_id_catalog_variants_id_fk" FOREIGN KEY ("catalog_variant_id") REFERENCES "public"."catalog_variants"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "training_team_changes" ADD CONSTRAINT "training_team_change_kind_valid" CHECK ("training_team_changes"."kind" IN ('added', 'moved', 'removed', 'coach-set', 'coach-removed', 'renamed', 'recoloured', 'accepted', 'declined'));--> statement-breakpoint
ALTER TABLE "training_team_results" ADD CONSTRAINT "training_team_result_answer_valid" CHECK ("training_team_results"."answer" IS NULL OR "training_team_results"."answer" IN ('pending', 'accepted', 'declined'));--> statement-breakpoint
ALTER TABLE "training_team_results" ADD CONSTRAINT "training_team_result_answer_made_only" CHECK ("training_team_results"."answer" IS NULL OR "training_team_results"."outcome" = 'made');--> statement-breakpoint
ALTER TABLE "training_team_results" ADD CONSTRAINT "training_team_result_answered_shape" CHECK ((coalesce("training_team_results"."answer", 'pending') <> 'pending') = ("training_team_results"."answered_at" IS NOT NULL));--> statement-breakpoint
ALTER TABLE "training_team_results" ADD CONSTRAINT "training_team_result_decline_reason_valid" CHECK ("training_team_results"."decline_reason" IS NULL OR "training_team_results"."decline_reason" IN ('cost', 'travel', 'schedule', 'other-team', 'other'));--> statement-breakpoint
ALTER TABLE "training_team_results" ADD CONSTRAINT "training_team_result_decline_shape" CHECK ((coalesce("training_team_results"."answer", '') = 'declined') = ("training_team_results"."decline_reason" IS NOT NULL));--> statement-breakpoint
ALTER TABLE "training_teams" ADD CONSTRAINT "training_team_step_down_not_itself" CHECK ("training_teams"."step_down_team_id" IS DISTINCT FROM "training_teams"."id");--> statement-breakpoint
ALTER TABLE "training_tryouts" ADD CONSTRAINT "training_tryout_fee_valid" CHECK ("training_tryouts"."fee_minor" >= 0);--> statement-breakpoint
ALTER TABLE "training_tryouts" ADD CONSTRAINT "training_tryout_currency_valid" CHECK ("training_tryouts"."currency" ~ '^[A-Z]{3}$');--> statement-breakpoint
ALTER TABLE "training_tryouts" ADD CONSTRAINT "training_tryout_capacity_valid" CHECK ("training_tryouts"."capacity" IS NULL OR "training_tryouts"."capacity" BETWEEN 1 AND 2000);--> statement-breakpoint
ALTER TABLE "training_tryouts" ADD CONSTRAINT "training_tryout_born_valid" CHECK ("training_tryouts"."born_from" IS NULL OR "training_tryouts"."born_to" IS NULL OR "training_tryouts"."born_from" <= "training_tryouts"."born_to");