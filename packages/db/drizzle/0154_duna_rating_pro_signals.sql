-- Re-rate everyone with the closeness and main-draw changes: results are
-- compared with an expectation in the same units (half the win, half the
-- share of points), and each professional main draw a player reaches steps
-- them up once (0.05 per event, 0.3 at most). Held 20 minutes so the
-- deployment with this code is live first.
INSERT INTO "workflow_jobs" ("kind", "idempotency_key", "payload", "maximum_attempts", "available_at")
VALUES ('rating.rebuild', 'duna-rating-pro-signals-2026-12-07', '{"reason":"Duna Rating: closeness in the same units as expectation, professional main-draw experience."}'::jsonb, 5, now() + interval '20 minutes')
ON CONFLICT ("kind", "idempotency_key") DO NOTHING;
