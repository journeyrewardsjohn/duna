ALTER TABLE "ratings" ADD COLUMN "last_result_at" timestamp with time zone;--> statement-breakpoint
-- Fill it now from the rating events (the replay dates each event at the
-- match), so rankings and "Last played" are right before the rebuild runs.
UPDATE "ratings" SET "last_result_at" = "latest"."at"
FROM (
  SELECT "person_id", "discipline", max("created_at") AS "at"
  FROM "rating_events"
  GROUP BY "person_id", "discipline"
) AS "latest"
WHERE "ratings"."person_id" = "latest"."person_id"
  AND "ratings"."discipline" = "latest"."discipline";--> statement-breakpoint
-- Re-rate everyone once with this model (no verified floors, inactivity
-- ageing). Held 20 minutes so the deployment that knows the model is live
-- before the workflows cron picks it up; a new key, so it runs even though
-- the 0149 job already did.
INSERT INTO "workflow_jobs" ("kind", "idempotency_key", "payload", "maximum_attempts", "available_at")
VALUES ('rating.rebuild', 'duna-rating-ageing-2026-12-07', '{"reason":"Duna Rating: verified floors removed, inactivity ageing added."}'::jsonb, 5, now() + interval '20 minutes')
ON CONFLICT ("kind", "idempotency_key") DO NOTHING;
