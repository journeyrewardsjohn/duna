-- Re-rate everyone once more: the duplicate pass now recognises bvbinfo's
-- bare-year dates stored at noon UTC (and sets listed in another order), so
-- the remaining duplicate results are set aside before the replay. Held 20
-- minutes so the deployment with this code is live first.
INSERT INTO "workflow_jobs" ("kind", "idempotency_key", "payload", "maximum_attempts", "available_at")
VALUES ('rating.rebuild', 'duna-rating-duplicate-dates-2026-12-07', '{"reason":"Duna Rating: remaining duplicate results (bare-year dates) set aside."}'::jsonb, 5, now() + interval '20 minutes')
ON CONFLICT ("kind", "idempotency_key") DO NOTHING;
