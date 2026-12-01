/**
 * Preview builds only (M-P8): the coaches the preview data already has, so
 * the Coaches screen shows people instead of an empty list. Theo Park is a
 * player and coach at the preview club; Sam Rivera coaches there and runs
 * the preview clinic.
 * Nothing is added that the preview data does not say: no bios, prices or
 * services they do not have. Live builds read `runtime.coaches`.
 */
import { demoEvents, demoOrganization, demoPeople } from "@duna/core/demo";
import { shiftPreviewSchedule } from "../home/home-model";
import type { MobileCoach } from "./coach-format";

export function previewCoaches(now = Date.now()): MobileCoach[] {
  // At the same time around now that Home and Plans show it.
  const clinic = shiftPreviewSchedule(demoEvents, now).find(
    (event) => event.id === "event-clinic",
  );
  return demoPeople
    .filter((person) => person.roles.includes("coach"))
    .map((person) => {
      // The preview clinic is run by "Coach Sam Rivera".
      const runsClinic = Boolean(
        clinic?.organizationName?.includes(person.displayName),
      );
      return {
        personId: person.id,
        organizationId: demoOrganization.id,
        organizationSlug: demoOrganization.slug,
        organizationName: demoOrganization.name,
        displayName: person.displayName,
        handle: person.handle,
        ...(person.avatarUrl ? { avatarUrl: person.avatarUrl } : {}),
        ...(person.homeMarket ? { homeMarket: person.homeMarket } : {}),
        availability: [],
        services: [],
        upcomingSessions:
          clinic && runsClinic
            ? [
                {
                  id: clinic.id,
                  slug: clinic.slug,
                  title: clinic.title,
                  kind: clinic.kind,
                  startsAt: clinic.startsAt,
                  endsAt: clinic.endsAt,
                  timezone: clinic.timezone,
                  ...(clinic.venueName ? { venueName: clinic.venueName } : {}),
                },
              ]
            : [],
      };
    });
}
