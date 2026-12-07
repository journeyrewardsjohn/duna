-- Re-rate everyone once with the data fixes: each match counts once
-- (duplicates set aside by the job before it replays), equal partners share
-- a result equally, unlinked imported matches carry their verification's
-- level, and legacy-archive events are professional only when identified as
-- tour stops. Held 20 minutes so the deployment with this code is live
-- before the workflows cron picks it up.
INSERT INTO "workflow_jobs" ("kind", "idempotency_key", "payload", "maximum_attempts", "available_at")
VALUES ('rating.rebuild', 'duna-rating-data-fixes-2026-12-07', '{"reason":"Duna Rating: duplicates set aside, order-independent partners, unlinked and legacy event levels."}'::jsonb, 5, now() + interval '20 minutes')
ON CONFLICT ("kind", "idempotency_key") DO NOTHING;
