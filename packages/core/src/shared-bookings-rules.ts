/**
 * Duna's rules for shared court bookings, join requests and open matches,
 * in plain language. One source for the public page (/help/shared-bookings
 * and its Markdown companion), the "How shared payment works" sheet in the
 * booking flow and on a match, the /agents guide and Ask Duna.
 *
 * Numbers come from the same constants the server enforces, so the words
 * cannot drift from the behaviour. Values a club may change are stated as
 * defaults.
 */
import {
  BEFORE_START_REMINDER_MINUTES,
  FINAL_REMINDER_MINUTES_BEFORE_DEADLINE,
  JOIN_REQUEST_NOTE_MAX,
  JOIN_REQUEST_PLAYER_VOTES_NEEDED,
  LATE_SHARE_WINDOW_DAYS,
  SHARED_BOOKING_DEFAULTS,
  SHARE_DEADLINE_HOURS_AFTER_END,
  openMatchReleaseHours,
  type SharedBookingSettings,
} from "./shared-bookings";

export const SHARED_BOOKING_RULES_PATH = "/help/shared-bookings";
export const SHARED_BOOKING_RULES_TITLE =
  "Shared bookings, join requests and open matches";
export const SHARED_BOOKING_RULES_DESCRIPTION =
  "How splitting a court works on Duna: who pays what and by when, what the booking owner is responsible for, how to ask to join a match outside its Duna Rating range, and when an open match's court is held, released or cancelled.";

export interface RuleQuestion {
  readonly question: string;
  readonly answer: string;
}

export interface RuleSection {
  readonly id:
    | "shared-payment"
    | "reminders"
    | "failed-charge"
    | "cancelling"
    | "join-requests"
    | "open-matches";
  readonly title: string;
  readonly questions: readonly RuleQuestion[];
}

const hoursWords = (hours: number) =>
  hours === 1 ? "1 hour" : `${Number(hours.toFixed(2))} hours`;

const durationWords = (hours: number) => {
  const whole = Math.floor(hours);
  const minutes = Math.round((hours - whole) * 60);
  if (minutes === 0) return hoursWords(whole);
  return `${whole} h ${minutes} min`;
};

function releaseTable(
  required: number,
  settings: Pick<SharedBookingSettings, "halfHoldHours" | "lastSeatHoldHours">,
): string {
  const parts: string[] = [];
  for (let count = 2; count < required; count += 1) {
    const hours = openMatchReleaseHours({
      required,
      confirmed: count,
      settings,
    });
    if (typeof hours === "number") {
      parts.push(`${count} players: until ${durationWords(hours)} before`);
    }
  }
  return parts.join("; ");
}

/** The rules, with a club's own values where it has changed the defaults. */
export function sharedBookingRules(
  settings: SharedBookingSettings = SHARED_BOOKING_DEFAULTS,
): readonly RuleSection[] {
  const deadline = hoursWords(SHARE_DEADLINE_HOURS_AFTER_END);
  const grace = hoursWords(settings.graceHours);
  return [
    {
      id: "shared-payment",
      title: "Sharing the cost of a court",
      questions: [
        {
          question: "How does shared payment work?",
          answer: `When you book a court you can pay it all yourself or share it. If you share, you (the booking owner) pay your own share at checkout and the court is confirmed for you at once. Each player you invite gets their own share to pay, from the invitation, the booking, a notification or a link.`,
        },
        {
          question: "How long do invited players have to pay?",
          answer: `Until ${deadline} after the booking's scheduled end. The exact deadline is shown on the booking, in the invitation and in every reminder, in the venue's own time zone. A share paid at the club's desk counts once staff record it.`,
        },
        {
          question: "What is the booking owner responsible for?",
          answer: `The whole court. At checkout the owner agrees, in plain words and with the largest possible amount stated, that any share still unpaid at the deadline is charged to their saved payment method. Nothing is held on the card in the meantime, and the charge can never be more than the one figure agreed ("at most $X", which already includes any sales tax). If tax would push it past that figure, nothing is charged automatically and the owner is asked to pay instead. Without that agreement a booking cannot be shared; you can pay in full instead.`,
        },
        {
          question: "What happens at the deadline?",
          answer: `Duna settles the booking. Shares nobody paid are charged to the owner as one charge, shown clearly on their receipt with who did not pay. The players who did not pay are told the owner covered them. If every share was paid, nothing more is charged.`,
        },
        {
          question: "Can a player still pay after the deadline?",
          answer: `Yes, for ${LATE_SHARE_WINDOW_DAYS} days. When a covered player pays late, that share is refunded to the owner automatically. Refunds usually show within 5 to 10 days.`,
        },
        {
          question: "Does every club offer shared payment?",
          answer: `Shared payment is on by default. A club can switch it off, in which case the booking is paid in full by the person who makes it.`,
        },
      ],
    },
    {
      id: "reminders",
      title: "Reminders",
      questions: [
        {
          question: "How are unpaid players reminded?",
          answer: `Each unpaid player gets up to five reminders, in the app and as a notification: when they are invited; at 9:00 AM on the day of the booking (the evening before, at 6:00 PM, when the booking starts before 11:00 AM); ${BEFORE_START_REMINDER_MINUTES / 60 === 1 ? "one hour" : `${BEFORE_START_REMINDER_MINUTES} minutes`} before it starts; when it ends; and ${FINAL_REMINDER_MINUTES_BEFORE_DEADLINE} minutes before the deadline. Every one says plainly that the owner will be charged the share if it stays unpaid. The final reminder also goes by e-mail. A player invited without a Duna account gets the invitation and the final reminder at the phone number or e-mail address the owner gave, with the link to pay.`,
        },
        {
          question: "Are reminders sent at night?",
          answer: `Reminders are not sent between 9:00 PM and 8:00 AM venue time, except the final one. A player who has paid, or who was removed from the booking, gets no more.`,
        },
        {
          question: "What does the owner get?",
          answer: `One summary when the booking ends: how many shares are unpaid and what they will be charged at the deadline unless those players pay. From it the owner can nudge the unpaid players once.`,
        },
      ],
    },
    {
      id: "failed-charge",
      title: "If the owner's charge fails",
      questions: [
        {
          question: "What if the owner's card is declined or needs approval?",
          answer: `Duna tries the owner's other saved cards. If none works, the owner is told at once and can pay in one tap. They have ${grace} to do so (a default the club may change).`,
        },
        {
          question: "What happens after that?",
          answer: `The unpaid amount becomes a balance owed to the club. It is shown on the owner's Play screen, can be paid in one tap, and pauses the owner's new bookings at that club (not elsewhere) until it is paid. Club staff who handle payments can see it and can waive it, with a reason that is kept on record.`,
        },
      ],
    },
    {
      id: "cancelling",
      title: "Cancelling and changing players",
      questions: [
        {
          question: "What if the booking is cancelled?",
          answer: `The club's cancellation policy applies to the whole booking. Shares already paid follow the same refund rule as the owner's own share. A cancelled booking is never settled, so the owner is not charged for unpaid shares.`,
        },
        {
          question: "What if the owner removes a player?",
          answer: `The other players' shares do not change: nobody's agreed amount moves. The removed player's share stays with the owner and is charged at the deadline like any unpaid share. A player who has already paid cannot be removed by the owner; ask the club.`,
        },
        {
          question: "What about bookings made before these rules?",
          answer: `They keep the rule they were made under. Their owners are never charged for other players' shares.`,
        },
      ],
    },
    {
      id: "join-requests",
      title: "Asking to join a match outside its Duna Rating range",
      questions: [
        {
          question:
            "My Duna Rating is outside a match's range. Can I still play?",
          answer: `You can ask. Instead of being blocked you see "Request to join", with room for one short note (up to ${JOIN_REQUEST_NOTE_MAX} characters). The request goes to the match's owner and its confirmed players.`,
        },
        {
          question: "Who can approve or decline?",
          answer: `The owner alone, or any ${JOIN_REQUEST_PLAYER_VOTES_NEEDED} confirmed players other than you who agree. The first decision reached stands. Everyone who can decide sees the request in the match's conversation in Messages and as a notification, with the count so far ("1 of ${JOIN_REQUEST_PLAYER_VOTES_NEEDED} approvals").`,
        },
        {
          question: "What happens when I am approved or declined?",
          answer: `Approved: you are told straight away and go on to confirm your place and pay your share, like any other player. Declined: you are told kindly and shown other games near your level.`,
        },
        {
          question: "Are there limits?",
          answer: `One request per person per match. A request nobody answers ends when the match starts or fills. If you were declined you cannot ask the same match again.`,
        },
        {
          question: "What about juniors?",
          answer: `A junior asks through their own account or a verified guardian, and the usual guardian and messaging rules apply. A junior's request shows their first name and last initial only.`,
        },
      ],
    },
    {
      id: "open-matches",
      title: "Open matches: when the court is held",
      questions: [
        {
          question: "Is a court reserved as soon as an open match is created?",
          answer: `No. You start one from a club court's times ("Start an open match"). Every player, the host included, pays a place when they join: the court's price divided by the players the format needs. The match is listed for players to join, and a court is held for it only while enough players are in and enough time remains. With one player (or fewer than half the players the format needs) no court is held.`,
        },
        {
          question: "When is the court held, and when is it released?",
          answer: `By default: with half the players, the court is held until ${hoursWords(settings.halfHoldHours)} before the start; one player short, until ${hoursWords(settings.lastSeatHoldHours)} before; in between, a time on the straight line between those two. Doubles (4 players): ${releaseTable(4, settings)}. Fours (8 players): ${releaseTable(8, settings)}. Sixes (12 players): ${releaseTable(12, settings)}. Clubs can change these times.`,
        },
        {
          question: "What happens once the match is full?",
          answer: `The court is locked and confirmed. It is not released again, even if someone drops out later.`,
        },
        {
          question: "What happens after a court is released?",
          answer: `The match stays listed and can still fill. When enough players join it takes a court again, if one is free for that time. Other bookings and matches that fill first can take the last court.`,
        },
        {
          question: "When is an open match cancelled?",
          answer: `Automatically, with everyone refunded in full, in two cases: every court for that time has been taken by others, or the match is still not full ${hoursWords(settings.autoCancelHours)} before the start (a default the club may change). Everyone in the match is warned beforehand with what would save it.`,
        },
        {
          question:
            "I booked a private court and opened my match to the public. Does my court free up?",
          answer: `Never. A court you booked stays booked whether or not the match fills, and you stay responsible for unfilled spots under the shared payment rule above.`,
        },
        {
          question: "How will I know what is happening?",
          answer: `Everyone in the match is told at each change: court held (and until when), court released, at risk of cancelling (with how many players it needs), cancelled and refunded, or full and confirmed. The match screen always shows the court's state and what would change it.`,
        },
      ],
    },
  ];
}

/** The rules as Markdown (the public companion and the docs contract share it). */
export function sharedBookingRulesMarkdown(
  settings: SharedBookingSettings = SHARED_BOOKING_DEFAULTS,
): string {
  return sharedBookingRules(settings)
    .map(
      (section) =>
        `## ${section.title}\n\n${section.questions
          .map((item) => `### ${item.question}\n\n${item.answer}`)
          .join("\n\n")}`,
    )
    .join("\n\n");
}

/** A compact statement of the rules for an assistant's context. */
export function sharedBookingRulesKnowledge(
  settings: SharedBookingSettings = SHARED_BOOKING_DEFAULTS,
): string {
  return sharedBookingRules(settings)
    .map(
      (section) =>
        `${section.title}: ${section.questions
          .map((item) => item.answer)
          .join(" ")}`,
    )
    .join("\n");
}
