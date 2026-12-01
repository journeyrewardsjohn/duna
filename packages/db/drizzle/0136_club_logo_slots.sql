ALTER TABLE "organization_themes" ADD COLUMN "logo_set" jsonb;--> statement-breakpoint
ALTER TABLE "organization_logo_versions" ADD COLUMN "slots" jsonb DEFAULT '{}'::jsonb NOT NULL;--> statement-breakpoint
-- Logos saved before the slots: the square mark and the wide wordmark of each
-- club's active logo become its light-ground slots, each with the ground it
-- was saved on. The dark-ground slots stay automatic and borrow these.
UPDATE "organization_logo_versions" AS v
SET "slots" = jsonb_strip_nulls(jsonb_build_object(
	'square-light', CASE WHEN v."sizes"->'square' ? '512' THEN jsonb_build_object(
		'assetId', v."source_asset_id", 'backing', v."square_ground", 'sizes', v."sizes"->'square') END,
	'wide-light', CASE WHEN v."sizes"->'wide' ? '800' THEN jsonb_build_object(
		'assetId', v."source_asset_id", 'backing', v."wide_ground", 'sizes', v."sizes"->'wide') END))
WHERE v."slots" = '{}'::jsonb;
--> statement-breakpoint
UPDATE "organization_themes" AS t
SET "logo_set" = jsonb_strip_nulls(jsonb_build_object(
	'square-light', CASE WHEN v."sizes"->'square' ? '512' THEN jsonb_build_object(
		'url', v."sizes"->'square'->>'512', 'backing', v."square_ground") END,
	'wide-light', CASE WHEN v."sizes"->'wide' ? '800' THEN jsonb_build_object(
		'url', v."sizes"->'wide'->>'800', 'backing', v."wide_ground") END))
FROM "organization_logo_versions" AS v
WHERE v."organization_id" = t."organization_id" AND v."active" AND t."logo_set" IS NULL;
