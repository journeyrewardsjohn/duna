/**
 * The two invitations HQ sends by email: to work at a club, and to play
 * there. The page behind the button (`/join/team`, `/join/organization`)
 * says the same words.
 */
import { clubEmail, type ClubEmailLook, line } from "./club-email";

export type InvitedStaffRole =
  "coach" | "director" | "manager" | "front-desk" | "accountant";

const staffRoles: Readonly<
  Record<InvitedStaffRole, { readonly as: string; readonly does: string }>
> = {
  director: {
    as: "a director",
    does: "Directors lead the club with its owner: people, events, the team and money.",
  },
  manager: {
    as: "a manager",
    does: "Managers run the club day to day: people, the schedule and the team.",
  },
  coach: {
    as: "a coach",
    does: "Coaches run sessions, plan practices and score matches.",
  },
  "front-desk": {
    as: "front desk",
    does: "The front desk checks people in, books courts and takes payments.",
  },
  accountant: {
    as: "an accountant",
    does: "Accountants see the club's money and reports.",
  },
};

const greeting = (name: string | undefined) => {
  const first = line(name ?? "").split(" ")[0];
  return first ? `Hi ${first},` : "Hi,";
};

const footer = (club: string) =>
  `You received this because ${club} gave Duna this address. If it isn't for you, ignore this email and nothing happens.`;

export function staffInvitationEmail(input: {
  readonly club: ClubEmailLook;
  readonly invitedName: string;
  readonly inviterName: string;
  readonly role: InvitedStaffRole;
  readonly workerClassification: "1099-contractor" | "w2-employee";
  readonly link: string;
}) {
  const club = line(input.club.name);
  const role = staffRoles[input.role];
  return clubEmail({
    subject: `Join ${club} on Duna`,
    club: { ...input.club, name: club },
    title: `Join the team at ${club}`,
    paragraphs: [
      greeting(input.invitedName),
      `${line(input.inviterName)} invited you to join ${club} as ${role.as}.`,
      `${role.does} Accept, and Duna HQ opens on ${club} with a short tour.`,
    ],
    details: [
      ["Working as", workingAs(input.workerClassification)],
      ["Set by", club],
    ],
    button: `Join ${club}`,
    link: input.link,
    note: "Free for you. The invitation works for 7 days.",
    footer: footer(club),
  });
}

const workingAs = (value: "1099-contractor" | "w2-employee") =>
  value === "w2-employee" ? "Employee (W-2)" : "Contractor (1099)";

export function playerInvitationEmail(input: {
  readonly club: ClubEmailLook;
  readonly invitedName: string;
  /** Set when a parent or guardian receives it for a junior. */
  readonly guardian?: { readonly name?: string };
  readonly inviterName: string;
  readonly link: string;
}) {
  const club = line(input.club.name);
  const player = line(input.invitedName).split(" ")[0] || "your player";
  const inviter = line(input.inviterName);
  const forGuardian = input.guardian !== undefined;
  return clubEmail({
    subject: forGuardian
      ? `${club} invited you and ${player} to Duna`
      : `${club} invited you to Duna`,
    club: { ...input.club, name: club },
    title: forGuardian ? `Add ${player} to ${club}` : `Join ${club}`,
    paragraphs: [
      greeting(forGuardian ? input.guardian?.name : input.invitedName),
      forGuardian
        ? `${inviter} at ${club} invited you to add ${player} to the club on Duna. ${player} joins only once you accept.`
        : `${inviter} at ${club} invited you to join the club on Duna.`,
      forGuardian
        ? `Your free account shows ${player}'s schedule, bookings and results.`
        : "Your free account shows your schedule, bookings, results and Duna Rating.",
    ],
    details: [],
    button: forGuardian ? `Add ${player}` : `Join ${club}`,
    link: input.link,
    note: "Free. The invitation works for 14 days.",
    footer: footer(club),
  });
}
