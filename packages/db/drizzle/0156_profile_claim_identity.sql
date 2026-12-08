ALTER TABLE "identity_verification_sessions" DROP CONSTRAINT "identity_verification_purpose_valid";--> statement-breakpoint
ALTER TABLE "identity_verification_sessions" ADD COLUMN "claim_job_id" uuid;--> statement-breakpoint
ALTER TABLE "identity_verification_sessions" ADD COLUMN "claim_target_person_id" uuid;--> statement-breakpoint
ALTER TABLE "identity_verification_sessions" ADD COLUMN "verified_given_name" text;--> statement-breakpoint
ALTER TABLE "identity_verification_sessions" ADD COLUMN "verified_family_name" text;--> statement-breakpoint
ALTER TABLE "identity_verification_sessions" ADD COLUMN "verified_birth_date" date;--> statement-breakpoint
ALTER TABLE "identity_verification_sessions" ADD COLUMN "match_status" varchar(16);--> statement-breakpoint
ALTER TABLE "identity_verification_sessions" ADD COLUMN "mismatch_reasons" jsonb;--> statement-breakpoint
ALTER TABLE "identity_verification_sessions" ADD CONSTRAINT "identity_verification_sessions_claim_job_id_workflow_jobs_id_fk" FOREIGN KEY ("claim_job_id") REFERENCES "public"."workflow_jobs"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "identity_verification_sessions" ADD CONSTRAINT "identity_verification_sessions_claim_target_person_id_people_id_fk" FOREIGN KEY ("claim_target_person_id") REFERENCES "public"."people"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "identity_verification_claim_job_idx" ON "identity_verification_sessions" USING btree ("claim_job_id");--> statement-breakpoint
ALTER TABLE "identity_verification_sessions" ADD CONSTRAINT "identity_verification_match_status_valid" CHECK ("identity_verification_sessions"."match_status" IS NULL OR "identity_verification_sessions"."match_status" IN ('matched', 'mismatched'));--> statement-breakpoint
ALTER TABLE "identity_verification_sessions" ADD CONSTRAINT "identity_verification_purpose_valid" CHECK ("identity_verification_sessions"."purpose" IN ('payouts', 'profile-claim'));