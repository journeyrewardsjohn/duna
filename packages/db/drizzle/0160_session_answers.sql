CREATE TABLE "training_event_answers" (
	"training_event_id" uuid NOT NULL,
	"person_id" uuid NOT NULL,
	"answer" varchar(8) NOT NULL,
	"reason" varchar(12),
	"note" varchar(300),
	"answered_for_starts_at" timestamp with time zone NOT NULL,
	"answered_by_person_id" uuid,
	"answered_at" timestamp with time zone NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "training_event_answers_training_event_id_person_id_pk" PRIMARY KEY("training_event_id","person_id"),
	CONSTRAINT "training_event_answer_valid" CHECK ("training_event_answers"."answer" IN ('in', 'out')),
	CONSTRAINT "training_event_answer_reason_valid" CHECK (("training_event_answers"."answer" = 'in' AND "training_event_answers"."reason" IS NULL AND "training_event_answers"."note" IS NULL) OR ("training_event_answers"."answer" = 'out' AND "training_event_answers"."reason" IS NOT NULL AND "training_event_answers"."reason" IN ('ill', 'injured', 'school', 'family', 'travel', 'other')))
);
--> statement-breakpoint
ALTER TABLE "training_event_answers" ADD CONSTRAINT "training_event_answers_training_event_id_training_events_id_fk" FOREIGN KEY ("training_event_id") REFERENCES "public"."training_events"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "training_event_answers" ADD CONSTRAINT "training_event_answers_person_id_people_id_fk" FOREIGN KEY ("person_id") REFERENCES "public"."people"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "training_event_answers" ADD CONSTRAINT "training_event_answers_answered_by_person_id_people_id_fk" FOREIGN KEY ("answered_by_person_id") REFERENCES "public"."people"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "training_event_answer_person_idx" ON "training_event_answers" USING btree ("person_id");