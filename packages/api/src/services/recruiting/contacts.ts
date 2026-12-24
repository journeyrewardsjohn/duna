/**
 * How a college reaches a player: the club's recruiting contact, a parent
 * and the player, in the order the family chose. The family decides who may
 * see each email and mobile number; the rules of the college's division
 * decide from when.
 */
import {
  type RecruitingAction,
  recruitingStatus,
  type RecruitingProgram,
} from "@duna/core";
import {
  getDatabase,
  people,
  recruitingFamilyContacts,
  recruitingProfiles,
} from "@duna/db";
import { eq, inArray } from "drizzle-orm";
import type {
  RecruitingClubPlayer,
  RecruitingCollege,
  RecruitingContact,
  RecruitingFamilyContact,
  RecruitingSharing,
} from "../../contracts/recruiting";
import type { Transaction } from "../training-programs/shared";
import { clubContact } from "./club-contact";
import { rulebookFor, type Rulebooks } from "./rulebooks";
import type { CollegeRow } from "./shared";

export type FamilyContactRow = typeof recruitingFamilyContacts.$inferSelect;
type Whose = "parent" | "player";
type ContactPerson = RecruitingContact["people"][number];

export async function familyContacts(
  personIds: readonly string[],
): Promise<FamilyContactRow[]> {
  if (personIds.length === 0) return [];
  return getDatabase()
    .select()
    .from(recruitingFamilyContacts)
    .where(inArray(recruitingFamilyContacts.personId, [...personIds]))
    .orderBy(recruitingFamilyContacts.whose);
}

/** One contact as the sharing form holds it; blank when there is none. */
export function contactForm(
  rows: readonly FamilyContactRow[],
  whose: Whose,
): RecruitingFamilyContact {
  const row = rows.find((item) => item.whose === whose);
  return {
    name: row?.name ?? "",
    email: row?.email ?? "",
    emailToColleges: row?.emailToColleges ?? false,
    emailToClub: row?.emailToClub ?? false,
    phone: row?.phone ?? "",
    phoneToColleges: row?.phoneToColleges ?? false,
    phoneToClub: row?.phoneToClub ?? false,
  };
}

/** Something a college may use once its rules allow it. */
export const reachesColleges = (contact: RecruitingFamilyContact) =>
  Boolean(
    (contact.email && contact.emailToColleges) ||
    (contact.phone && contact.phoneToColleges),
  );

export async function saveFamilyContacts(
  transaction: Transaction,
  personId: string,
  sharing: Pick<RecruitingSharing, "parent" | "player">,
  now: Date,
): Promise<void> {
  await transaction
    .delete(recruitingFamilyContacts)
    .where(eq(recruitingFamilyContacts.personId, personId));
  const rows = (["parent", "player"] as const).flatMap((whose) => {
    const { name, email, phone, ...shown } = sharing[whose];
    return email || phone
      ? [
          {
            personId,
            whose,
            name: whose === "parent" ? name || null : null,
            email: email.toLowerCase() || null,
            phone: phone || null,
            // A switch without an answer behind it shares nothing.
            emailToColleges: Boolean(email) && shown.emailToColleges,
            emailToClub: Boolean(email) && shown.emailToClub,
            phoneToColleges: Boolean(phone) && shown.phoneToColleges,
            phoneToClub: Boolean(phone) && shown.phoneToClub,
            updatedAt: now,
          },
        ]
      : [];
  });
  if (rows.length) {
    await transaction.insert(recruitingFamilyContacts).values(rows);
  }
}

const nameOf = (row: FamilyContactRow, displayName: string) =>
  row.whose === "player"
    ? displayName
    : (row.name ?? `${displayName.split(" ")[0]}'s parent`);

/** What the family lets its club see. */
export function contactsForClub(
  rows: readonly FamilyContactRow[],
  person: Pick<typeof people.$inferSelect, "id" | "displayName">,
): RecruitingClubPlayer["contacts"] {
  return rows
    .filter(
      (row) =>
        row.personId === person.id && (row.emailToClub || row.phoneToClub),
    )
    .map((row) => ({
      whose: row.whose as Whose,
      name: nameOf(row, person.displayName),
      ...(row.emailToClub && row.email ? { email: row.email } : {}),
      ...(row.phoneToClub && row.phone ? { phone: row.phone } : {}),
    }));
}

/** Everyone this college may get in touch with today, first choice first. */
export async function contactsForCollege(input: {
  readonly account: CollegeRow;
  readonly profile: typeof recruitingProfiles.$inferSelect;
  readonly displayName: string;
  readonly books: Rulebooks;
  readonly school: RecruitingCollege;
  readonly gradYear: number | undefined;
  readonly now: Date;
}): Promise<{
  readonly people: ContactPerson[];
  /** The family shares more, but this college may not use it yet. */
  readonly later?: { readonly opensOn?: string };
}> {
  const { account, profile, now } = input;
  const [family, club] = await Promise.all([
    familyContacts([profile.personId]),
    profile.clubOrganizationId
      ? clubContact(profile.clubOrganizationId)
      : undefined,
  ]);
  const statuses = account.programs
    .filter((program) => profile.programs.includes(program))
    .map((program: RecruitingProgram) =>
      recruitingStatus({
        rulebook: rulebookFor(input.books, input.school, program, now),
        gradYear: input.gradYear,
        on: now,
      }),
    );
  const when = (action: RecruitingAction) => {
    const found = statuses.flatMap((list) =>
      list.filter((item) => item.action === action),
    );
    return {
      open: found.some((item) => item.state === "open"),
      opensOn: found.flatMap((item) => item.opensOn ?? []).sort()[0],
    };
  };
  const email = when("messages");
  const phone = when("calls");
  const shared = family.filter(
    (row) => row.emailToColleges || row.phoneToColleges,
  );
  const contacts: ContactPerson[] = shared.flatMap((row) => {
    const address = email.open && row.emailToColleges ? row.email : null;
    const number = phone.open && row.phoneToColleges ? row.phone : null;
    return address || number
      ? [
          {
            whose: row.whose as Whose,
            name: nameOf(row, input.displayName),
            ...(address ? { email: address } : {}),
            ...(number ? { phone: number } : {}),
          },
        ]
      : [];
  });
  if (club) contacts.unshift(club.contact);
  const order = [profile.contactRoute, "parent", "player", "club"];
  contacts.sort((a, b) => order.indexOf(a.whose) - order.indexOf(b.whose));
  const waiting = [
    ...(shared.some((row) => row.emailToColleges) && !email.open
      ? [email]
      : []),
    ...(shared.some((row) => row.phoneToColleges) && !phone.open
      ? [phone]
      : []),
  ];
  const opensOn = waiting.flatMap((item) => item.opensOn ?? []).sort()[0];
  return {
    people: contacts,
    ...(waiting.length ? { later: opensOn ? { opensOn } : {} } : {}),
  };
}
