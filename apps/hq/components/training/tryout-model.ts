import { formatMoney } from "@duna/core";
import { localDateOf, localMinuteOf } from "@duna/scheduling";
import type { Attendee, Tryout } from "./teams-model";

/**
 * A tryout's terms (TEAMS-HQ), the pure part: the fee, places, birth dates,
 * waiver and programs of interest, between the form's text and the API.
 */

export interface ProgramChoice {
  readonly id: string;
  readonly title: string;
}

/** What the club can choose from, read with the page. */
export interface TryoutChoices {
  /** Absent when the club could not be read: the fee is then unlabelled. */
  readonly currency?: string;
  readonly waivers: readonly { readonly id: string; readonly title: string }[];
  readonly programs: readonly ProgramChoice[];
}

export interface TermsForm {
  readonly fee: string;
  readonly capacity: string;
  readonly bornFrom: string | null;
  readonly bornTo: string | null;
  /** A document id, or "none". */
  readonly waiverDocumentId: string;
  readonly programIds: readonly string[];
}

export interface TermsInput {
  readonly feeMinor: number;
  readonly capacity: number | null;
  readonly bornFrom: string | null;
  readonly bornTo: string | null;
  readonly waiverDocumentId: string | null;
  readonly programIds: string[];
}

export function termsForm(tryout?: Tryout): TermsForm {
  return {
    fee: tryout?.feeMinor ? (tryout.feeMinor / 100).toFixed(2) : "",
    capacity: tryout?.capacity ? String(tryout.capacity) : "",
    bornFrom: tryout?.bornFrom ?? null,
    bornTo: tryout?.bornTo ?? null,
    waiverDocumentId: tryout?.waiver?.documentId ?? "none",
    programIds: tryout?.programs.map((program) => program.programId) ?? [],
  };
}

export const TRYOUT_FEE_MAX = 10_000;

/** The terms ready to send, or why they cannot be, in words. */
export function readTerms(
  form: TermsForm,
):
  | { readonly ok: true; readonly input: TermsInput }
  | { readonly ok: false; readonly problem: string } {
  const fee = form.fee.trim() ? Number(form.fee) : 0;
  if (!Number.isFinite(fee) || fee < 0 || fee > TRYOUT_FEE_MAX) {
    return { ok: false, problem: "Write the fee as an amount, like 45.00." };
  }
  const capacity = form.capacity.trim() ? Number(form.capacity) : null;
  if (
    capacity !== null &&
    (!Number.isInteger(capacity) || capacity < 1 || capacity > 2_000)
  ) {
    return { ok: false, problem: "Places is a whole number, 1 or more." };
  }
  if (form.bornFrom && form.bornTo && form.bornFrom > form.bornTo) {
    return {
      ok: false,
      problem: 'The "on or after" birth date comes before the other one.',
    };
  }
  return {
    ok: true,
    input: {
      feeMinor: Math.round(fee * 100),
      capacity,
      bornFrom: form.bornFrom,
      bornTo: form.bornTo,
      waiverDocumentId:
        form.waiverDocumentId === "none" ? null : form.waiverDocumentId,
      programIds: [...form.programIds],
    },
  };
}

/** A birth date is a calendar date: no zone may move it. */
function dayWords(date: string): string {
  return new Intl.DateTimeFormat("en-US", {
    day: "numeric",
    month: "short",
    year: "numeric",
    timeZone: "UTC",
  }).format(new Date(`${date}T00:00:00.000Z`));
}

export function bornWords(
  tryout: Pick<Tryout, "bornFrom" | "bornTo">,
): string | undefined {
  const { bornFrom, bornTo } = tryout;
  if (bornFrom && bornTo) {
    return `Born ${dayWords(bornFrom)} – ${dayWords(bornTo)}`;
  }
  if (bornFrom) return `Born ${dayWords(bornFrom)} or later`;
  if (bornTo) return `Born ${dayWords(bornTo)} or earlier`;
  return undefined;
}

/** "$45.00 · Born 1 Sep 2010 – 31 Aug 2012 · Waiver"; nothing when free and open. */
export function termsLine(tryout: Tryout): string | undefined {
  const parts = [
    tryout.feeMinor > 0
      ? `${formatMoney(tryout.feeMinor, tryout.currency)} to register`
      : undefined,
    bornWords(tryout),
    tryout.waiver ? "Waiver" : undefined,
    tryout.programs.length > 0
      ? `${tryout.programs.length + 1} programs to choose from`
      : undefined,
  ].filter(Boolean);
  return parts.length > 0 ? parts.join(" · ") : undefined;
}

/** "Hopes for U16 Gold · Paid $45.00", for one sign-up. */
export function attendeeTermsWords(attendee: Attendee): string[] {
  const { interest, payment } = attendee;
  return [
    ...(interest ? [`Hopes for ${interest.title}`] : []),
    ...(payment
      ? [
          `${payment.state === "refunded" ? "Refunded" : "Paid"} ${formatMoney(payment.amountMinor, payment.currency)}`,
        ]
      : []),
  ];
}

/** What cancelling means for the people signed up, in one or two sentences. */
export function cancelWords(tryout: Tryout): string {
  const { signedUp, paying } = tryout.counts;
  const parts: string[] = [];
  parts.push(
    signedUp > 0
      ? `Duna does not message the ${signedUp} ${signedUp === 1 ? "person" : "people"} who signed up. Tell them yourself.`
      : "Nobody has signed up yet.",
  );
  if (tryout.feeMinor > 0 && signedUp > 0) {
    parts.push("Fees are not sent back on their own: refund them in Money.");
  }
  if (paying > 0) {
    parts.push(
      `${paying} ${paying === 1 ? "person is" : "people are"} paying right now and may still finish.`,
    );
  }
  return parts.join(" ");
}

/** An instant as the date and time inputs show it, in the program's zone. */
export function wallParts(iso: string, timezone: string) {
  const ms = Date.parse(iso);
  const minute = localMinuteOf(ms, timezone);
  return {
    date: localDateOf(ms, timezone),
    time: `${String(Math.floor(minute / 60)).padStart(2, "0")}:${String(minute % 60).padStart(2, "0")}`,
  };
}
