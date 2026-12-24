CREATE TABLE "catalog_booking_attendees" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" uuid NOT NULL,
	"catalog_fulfillment_id" uuid NOT NULL,
	"position" integer NOT NULL,
	"name" varchar(120) NOT NULL,
	"person_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "catalog_booking_attendee_position_valid" CHECK ("catalog_booking_attendees"."position" BETWEEN 1 AND 50),
	CONSTRAINT "catalog_booking_attendee_name_filled" CHECK (char_length("catalog_booking_attendees"."name") >= 1)
);
--> statement-breakpoint
ALTER TABLE "ticket_types" ADD COLUMN "attendee_names" varchar(12) DEFAULT 'off' NOT NULL;--> statement-breakpoint
ALTER TABLE "tickets" ADD COLUMN "holder_name" varchar(120);--> statement-breakpoint
ALTER TABLE "tickets" ADD COLUMN "holder_person_id" uuid;--> statement-breakpoint
ALTER TABLE "catalog_booking_attendees" ADD CONSTRAINT "catalog_booking_attendees_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "catalog_booking_attendees" ADD CONSTRAINT "catalog_booking_attendees_catalog_fulfillment_id_catalog_fulfillments_id_fk" FOREIGN KEY ("catalog_fulfillment_id") REFERENCES "public"."catalog_fulfillments"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "catalog_booking_attendees" ADD CONSTRAINT "catalog_booking_attendees_person_id_people_id_fk" FOREIGN KEY ("person_id") REFERENCES "public"."people"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "catalog_booking_attendee_place_unique" ON "catalog_booking_attendees" USING btree ("catalog_fulfillment_id","position");--> statement-breakpoint
CREATE UNIQUE INDEX "catalog_booking_attendee_person_unique" ON "catalog_booking_attendees" USING btree ("catalog_fulfillment_id","person_id") WHERE "catalog_booking_attendees"."person_id" IS NOT NULL;--> statement-breakpoint
CREATE INDEX "catalog_booking_attendee_person_idx" ON "catalog_booking_attendees" USING btree ("person_id");--> statement-breakpoint
ALTER TABLE "tickets" ADD CONSTRAINT "tickets_holder_person_id_people_id_fk" FOREIGN KEY ("holder_person_id") REFERENCES "public"."people"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ticket_types" ADD CONSTRAINT "ticket_attendee_names_valid" CHECK ("ticket_types"."attendee_names" IN ('off', 'optional', 'required'));