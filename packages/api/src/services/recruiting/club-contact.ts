/** Who colleges should ask for at a club. */
import {
  getDatabase,
  organizationProfiles,
  organizations,
  recruitingClubContacts,
} from "@duna/db";
import { eq } from "drizzle-orm";
import type { RecruitingContact } from "../../contracts/recruiting";

export async function clubContact(organizationId: string): Promise<
  | {
      readonly contact: RecruitingContact["people"][number];
      /** False: the address the club already gives the public. */
      readonly chosen: boolean;
    }
  | undefined
> {
  const [row] = await getDatabase()
    .select({
      club: organizations.name,
      contact: recruitingClubContacts,
      email: organizationProfiles.email,
      phone: organizationProfiles.phoneE164,
    })
    .from(organizations)
    .leftJoin(
      recruitingClubContacts,
      eq(recruitingClubContacts.organizationId, organizations.id),
    )
    .leftJoin(
      organizationProfiles,
      eq(organizationProfiles.organizationId, organizations.id),
    )
    .where(eq(organizations.id, organizationId));
  if (row?.contact) {
    return {
      chosen: true,
      contact: {
        whose: "club",
        name: row.contact.name,
        ...(row.contact.title ? { title: row.contact.title } : {}),
        email: row.contact.email,
        ...(row.contact.phone ? { phone: row.contact.phone } : {}),
        clubName: row.club,
      },
    };
  }
  return row?.email
    ? {
        chosen: false,
        contact: {
          whose: "club",
          name: row.club,
          email: row.email,
          ...(row.phone ? { phone: row.phone } : {}),
          clubName: row.club,
        },
      }
    : undefined;
}
