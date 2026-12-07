-- "Sand Rating" is now "Duna Rating": the three seeding methods keep their
-- stored names in step. The division's seeding lives in its settings JSON and
-- in the rating_basis column the studio writes alongside it.
UPDATE "divisions"
SET "settings" = jsonb_set("settings", '{seeding}', to_jsonb(replace("settings"->>'seeding', 'sand-rating-', 'duna-rating-')))
WHERE "settings"->>'seeding' LIKE 'sand-rating-%';--> statement-breakpoint
UPDATE "divisions"
SET "rating_basis" = replace("rating_basis", 'sand-rating-', 'duna-rating-')
WHERE "rating_basis" LIKE 'sand-rating-%';
