/**
 * The invitation a club sends its players and their parents. Short on
 * purpose: who asks, for what, one button. The words and the page behind the
 * button say the same. Pure, so the director's preview is the email itself.
 */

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

/** Tideline tokens, written out: mail apps know no variables. */
const INK = "#0E1A22";
const GROUND = "#F4F2EC";
const MUTED = "#55626B";
const LINE = "#E4E0D6";
const FONT =
  "Geist,-apple-system,BlinkMacSystemFont,'Segoe UI',Helvetica,Arial,sans-serif";

const escape = (value: string): string =>
  value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");

/** One line, so a name can never start a new header or paragraph. */
const line = (value: string, max = 120): string =>
  value
    // eslint-disable-next-line no-control-regex
    .replace(/[\u0000-\u001F\u007F]+/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, max);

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
    ? `Hi ${firstNameOf(input.recipientName)},`
    : "Hi,";
  const footer = `You received this because ${club} gave Duna this address. If it isn't for you, ignore this email and nothing happens.`;

  const text = [
    greeting,
    "",
    intro,
    "",
    what,
    "",
    ...details.map(([label, value]) => `${label}: ${value}`),
    ...(details.length ? [""] : []),
    `${button}: ${input.link}`,
    "",
    footer,
  ].join("\n");

  const logo =
    input.clubLogoUrl && /^https:\/\//.test(input.clubLogoUrl)
      ? `<img src="${escape(input.clubLogoUrl)}" width="56" height="56" alt="" style="display:block;width:56px;height:56px;object-fit:contain;border-radius:14px">`
      : `<div style="width:56px;height:56px;border-radius:14px;background:${INK};color:#fff;font:500 22px/56px ${FONT};text-align:center">${escape(club.slice(0, 1).toUpperCase())}</div>`;
  const rows = details
    .map(
      ([label, value], index) =>
        `<tr><td style="padding:12px 0;${index ? `border-top:1px solid ${LINE};` : ""}font:400 14px/20px ${FONT};color:${MUTED};width:72px">${label}</td><td style="padding:12px 0;${index ? `border-top:1px solid ${LINE};` : ""}font:500 15px/20px ${FONT};color:${INK}">${escape(value)}</td></tr>`,
    )
    .join("");
  const html = `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="color-scheme" content="light"><title>${escape(subject)}</title></head>
<body style="margin:0;background:${GROUND}">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:${GROUND}"><tr><td align="center" style="padding:32px 16px">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:520px;background:#fff;border-radius:24px"><tr><td style="padding:32px">
${logo}
<h1 style="margin:24px 0 0;font:500 26px/32px Jost,${FONT};letter-spacing:-0.015em;color:${INK}">${escape(forParent ? `Register ${child}` : "Finish your registration")}</h1>
<p style="margin:16px 0 0;font:400 16px/25px ${FONT};color:${INK}">${escape(greeting)}</p>
<p style="margin:8px 0 0;font:400 16px/25px ${FONT};color:${INK}">${escape(intro)}</p>
<p style="margin:12px 0 0;font:400 16px/25px ${FONT};color:${MUTED}">${escape(what)}</p>
${rows ? `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin-top:20px;border-top:1px solid ${LINE};border-bottom:1px solid ${LINE}">${rows}</table>` : ""}
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin-top:24px"><tr><td align="center" bgcolor="${INK}" style="border-radius:16px"><a href="${escape(input.link)}" style="display:block;padding:18px 24px;font:500 16px/20px ${FONT};color:#fff;text-decoration:none">${escape(button)}</a></td></tr></table>
<p style="margin:16px 0 0;font:400 14px/20px ${FONT};color:${MUTED};text-align:center">Free. It takes about a minute.</p>
</td></tr></table>
<p style="max-width:456px;margin:20px auto 0;font:400 12px/18px ${FONT};color:${MUTED};text-align:center">${escape(footer)}</p>
</td></tr></table>
</body></html>`;
  return { subject, html, text };
}
