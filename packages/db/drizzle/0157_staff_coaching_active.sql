ALTER TABLE "organization_staff_profiles" ADD COLUMN "coaching_active" boolean DEFAULT false NOT NULL;--> statement-breakpoint
-- Anyone who counts as a coach today still does: a Director or Manager with an
-- active coach membership was one of the club's coaches before this flag.
UPDATE "organization_staff_profiles" AS "staff"
SET "coaching_active" = true
FROM "organization_memberships" AS "membership"
WHERE "membership"."organization_id" = "staff"."organization_id"
  AND "membership"."person_id" = "staff"."person_id"
  AND "membership"."role" = 'coach'
  AND "membership"."active" = true
  AND "staff"."staff_role" IN ('director', 'manager');
