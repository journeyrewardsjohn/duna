/**
 * The invitation a club sends its players and their parents. Short on
 * purpose: who asks, for what, one button. The words and the page behind the
 * button say the same. Pure, so the director's preview is the email itself.
 */
import { clubEmail, line } from "../invitations/club-email";

export interface InvitationEmail {
  readonly recipient: "player" | "guardian";
  readonly recipientName?: string;
  readonly playerName: string;
  readonly inviterName: string;
  readonly clubName: string;
  readonly clubLogoUrl?: string;
  readonly teamName?: string;
  readonly event?: {
    readonly title: string;
    readonly startsAt: string;
    readonly endsAt: string;
    readonly timezone: string;
    readonly venue?: string;
  };
  readonly link: string;
}

export const firstNameOf = (name: string): string =>
  line(name).split(" ")[0] || "your player";

/** "Jan 16–17, 2027" where the tournament is played. */
export function eventDates(event: {
  readonly startsAt: string;
  readonly endsAt: string;
  readonly timezone: string;
}): string {
  return new Intl.DateTimeFormat("en-US", {
    timeZone: event.timezone,
    month: "short",
    day: "numeric",
    year: "numeric",
  }).formatRange(new Date(event.startsAt), new Date(event.endsAt));
}

export function invitationEmail(input: InvitationEmail): {
  readonly subject: string;
  readonly html: string;
  readonly text: string;
} {
  const child = firstNameOf(input.playerName);
  const forParent = input.recipient === "guardian";
  const club = line(input.clubName);
  const inviter = line(input.inviterName);
  const event = input.event
    ? { ...input.event, title: line(input.event.title, 160) }
    : undefined;
  const whom = forParent ? `you and ${child}` : "you";
  const reason = event
    ? `as part of registration for “${event.title}”`
    : `as part of ${line(input.teamName ?? club)}`;
  const intro = `${inviter} at ${club} has invited ${whom} to join Duna ${reason}.`;
  const what = forParent
    ? `Create your free Duna volleyball account to get tournament details, follow ${child}’s schedule, and much more, including a Duna Rating and match video.`
    : "Create your free Duna volleyball account to get tournament details, follow your schedule, and much more, including your Duna Rating and match video.";
  const subject = event
    ? forParent
      ? `Register ${child} for ${event.title}`
      : `Finish your registration for ${event.title}`
    : `${club} invited ${whom} to Duna`;
  const button = forParent ? `Register ${child}` : "Finish registering";
  const details = [
    ["Team", input.teamName ? line(input.teamName) : undefined],
    ["When", event ? eventDates(event) : undefined],
    ["Where", event?.venue ? line(event.venue) : undefined],
  ].filter((row): row is [string, string] => row[1] !== undefined);
  const greeting = input.recipientName
    ? `Hi ${firstNameOf(input.recipientName)}.`
    : "Hi.";
  const footer = `You received this because ${club} gave Duna this address. If it isn't for you, ignore this email and nothing happens.`;

  return clubEmail({
    subject,
    club: { name: club, logoUrl: input.clubLogoUrl },
    title: forParent ? `Register ${child}` : "Finish your registration",
    lead: `${greeting} ${intro}`,
    about: what,
    details,
    button,
    link: input.link,
    note: "Free. It takes about a minute.",
    footer,
  });
}
