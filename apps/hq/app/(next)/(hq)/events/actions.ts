"use server";

import { revalidatePath } from "next/cache";
import { cookies } from "next/headers";
import {
  DEMO_EVENTS_COOKIE,
  demoTeamListPreview,
  isDemoEventId,
  isDemoPickupId,
  parseDemoEvents,
  serializeDemoEvents,
  swapDemoPlayers,
  type DemoEventsStore,
} from "@/components/events/events-demo";
import { previewWords } from "@/components/events/desk-model";
import { localInputToInstant } from "@/components/events/events-model";
import {
  DRAW_FORMATS,
  type DrawFormat,
} from "@/components/events/division-model";
import type {
  TeamListImportInput,
  TeamListImportResult,
  TeamListPreview,
} from "@duna/api";
import type { StudioPayload } from "@/components/events/studio-model";
import {
  eventKey,
  isDemoClub,
  NotAvailableYet,
  plainError,
  runEventAction,
  type EventActionResult,
} from "@/components/events/events-action-run";
import { getServerCaller } from "@/lib/api";

/**
 * Events' changes (H-EVENTS). Each is a person's confirmed action from the
 * event workspace: the screen says what will happen and who it reaches (for
 * money, who gets what back), asks, then calls one of these with the
 * idempotency key the confirming control made (reused on retry). They answer
 * a result instead of throwing, so the screen can say what happened and give
 * the reference. In demo mode (no Duna Database) a change is kept in a
 * cookie in the person's own browser, so the workspace shows it.
 */

type Result<T> = EventActionResult<T>;
const run = runEventAction;
const key = eventKey;
const isDemo = isDemoClub;

async function updateDemo(change: (store: DemoEventsStore) => DemoEventsStore) {
  const jar = await cookies();
  const store = parseDemoEvents(jar.get(DEMO_EVENTS_COOKIE)?.value);
  jar.set(DEMO_EVENTS_COOKIE, serializeDemoEvents(change(store)), {
    path: "/",
    sameSite: "lax",
    httpOnly: true,
    maxAge: 60 * 60 * 24 * 7,
  });
}

const add = (values: readonly string[], value: string) =>
  values.includes(value) ? values : [...values, value];

const demoOnly =
  "The demo club keeps this change for its own events only. Nothing was changed.";

function reasonOf(value: string, fallback: string): string {
  const text = value.trim();
  return text.length >= 3 ? text.slice(0, 500) : fallback;
}

/* ───────────────────────── Publishing and launch ───────────────────────── */

export async function publishEventAction(input: {
  readonly sessionId: string;
  readonly idempotencyKey: string;
}): Promise<Result<{ id: string }>> {
  return run("publish", input.sessionId, async () => {
    if (await isDemo()) {
      if (!isDemoEventId(input.sessionId)) throw new NotAvailableYet(demoOnly);
      await updateDemo((store) => ({
        ...store,
        published: add(store.published, input.sessionId),
      }));
      return { id: input.sessionId };
    }
    const caller = await getServerCaller();
    const result = await caller.operator.publishSession({
      sessionId: input.sessionId,
      confirmed: true,
      idempotencyKey: key(input.idempotencyKey),
    });
    return { id: result.id };
  });
}

export async function closeRegistrationAction(input: {
  readonly sessionId: string;
  readonly reason: string;
  readonly idempotencyKey: string;
}): Promise<Result<{ id: string }>> {
  return run("close_registration", input.sessionId, async () => {
    if (await isDemo()) {
      if (!isDemoEventId(input.sessionId)) throw new NotAvailableYet(demoOnly);
      await updateDemo((store) => ({
        ...store,
        closed: add(store.closed, input.sessionId),
      }));
      return { id: input.sessionId };
    }
    const caller = await getServerCaller();
    const result = await caller.operator.closeEventRegistration({
      sessionId: input.sessionId,
      reason: reasonOf(input.reason, "Director closed registration."),
      confirmed: true,
      idempotencyKey: key(input.idempotencyKey),
    });
    return { id: result.id };
  });
}

export async function publishLiveAction(input: {
  readonly sessionId: string;
  readonly message: string;
  readonly idempotencyKey: string;
}): Promise<Result<{ id: string }>> {
  return run("publish_live", input.sessionId, async () => {
    const message = input.message.trim();
    if (message.length < 10) {
      throw Object.assign(
        new Error("Write a message of at least 10 characters for the field."),
        { code: "BAD_REQUEST" },
      );
    }
    if (await isDemo()) {
      if (!isDemoEventId(input.sessionId)) throw new NotAvailableYet(demoOnly);
      await updateDemo((store) => ({
        ...store,
        live: add(store.live, input.sessionId),
      }));
      return { id: input.sessionId };
    }
    const caller = await getServerCaller();
    const result = await caller.operator.publishTournamentLive({
      sessionId: input.sessionId,
      participantMessage: message.slice(0, 500),
      reason: "Director reviewed every division and published the field.",
      confirmed: true,
      idempotencyKey: key(input.idempotencyKey),
    });
    return { id: result.id };
  });
}

export async function finalizeDivisionAction(input: {
  readonly sessionId: string;
  readonly divisionId: string;
  readonly step: "seeds" | "draw";
  readonly idempotencyKey: string;
}): Promise<Result<{ id: string }>> {
  return run(`finalize_${input.step}`, input.sessionId, async () => {
    if (await isDemo()) {
      if (!isDemoEventId(input.sessionId)) throw new NotAvailableYet(demoOnly);
      await updateDemo((store) =>
        input.step === "seeds"
          ? { ...store, seedsFinal: add(store.seedsFinal, input.divisionId) }
          : { ...store, drawFinal: add(store.drawFinal, input.divisionId) },
      );
      return { id: input.divisionId };
    }
    const caller = await getServerCaller();
    const request = {
      divisionId: input.divisionId,
      reason:
        input.step === "seeds"
          ? "Director reviewed and finalized the seeds."
          : "Director reviewed and finalized the draw.",
      confirmed: true as const,
      idempotencyKey: key(input.idempotencyKey),
    };
    const result =
      input.step === "seeds"
        ? await caller.operator.finalizeDivisionSeeding(request)
        : await caller.operator.finalizeDivisionDraw(request);
    return { id: result.id };
  });
}

/* ───────────────────────────── Entries ───────────────────────────── */

export async function setTeamSelectionAction(input: {
  readonly sessionId: string;
  readonly teamEntryId: string;
  readonly status: "confirmed" | "waitlisted" | "withdrawn";
  readonly seed?: number;
  readonly reason: string;
  readonly idempotencyKey: string;
}): Promise<Result<{ id: string }>> {
  return run("team_selection", input.sessionId, async () => {
    if (await isDemo()) {
      if (!isDemoEventId(input.sessionId)) throw new NotAvailableYet(demoOnly);
      await updateDemo((store) => ({
        ...store,
        selection: {
          ...store.selection,
          [input.teamEntryId]: {
            status: input.status,
            ...(input.seed ? { seed: input.seed } : {}),
          },
        },
      }));
      return { id: input.teamEntryId };
    }
    const caller = await getServerCaller();
    const result = await caller.operator.setTeamSelection({
      teamEntryId: input.teamEntryId,
      selectionStatus: input.status,
      ...(input.seed ? { seed: input.seed } : {}),
      reason: reasonOf(input.reason, "Director changed the field."),
      confirmed: true,
      idempotencyKey: key(input.idempotencyKey),
    });
    return { id: result.id };
  });
}

export async function recordAttendanceAction(input: {
  readonly sessionId: string;
  readonly registrationId: string;
  readonly status: "scheduled" | "attended" | "no-show";
  readonly idempotencyKey: string;
}): Promise<Result<{ id: string }>> {
  return run("attendance", input.sessionId, async () => {
    if (await isDemo()) {
      await updateDemo((store) => ({
        ...store,
        attendance: {
          ...store.attendance,
          [input.registrationId]: input.status,
        },
      }));
      return { id: input.registrationId };
    }
    const caller = await getServerCaller();
    const result = await caller.operator.recordSessionAttendance({
      registrationId: input.registrationId,
      status: input.status,
      idempotencyKey: key(input.idempotencyKey),
    });
    return { id: result.id };
  });
}

export interface PlayerMatch {
  readonly id: string;
  readonly name: string;
  readonly handle: string;
  readonly rating?: number;
}

export async function searchPlayersAction(input: {
  readonly sessionId: string;
  readonly query: string;
}): Promise<Result<readonly PlayerMatch[]>> {
  return run(
    "player_search",
    undefined,
    async () => {
      const query = input.query.trim();
      if (query.length < 2) return [];
      const caller = await getServerCaller();
      if (await isDemo()) {
        const workspace = await caller.operator.workspace();
        const needle = query.toLowerCase();
        return workspace.people
          .filter((person) => person.displayName.toLowerCase().includes(needle))
          .slice(0, 8)
          .map((person) => ({
            id: person.personId,
            name: person.displayName,
            handle: "Member",
          }));
      }
      const players = await caller.operator.searchEventPlayers({
        sessionId: input.sessionId,
        query: query.slice(0, 80),
      });
      return players.map((player) => ({
        id: player.id,
        name: player.displayName,
        handle:
          player.connection === "organization" ? "Member" : `@${player.handle}`,
        ...(player.rating ? { rating: player.rating } : {}),
      }));
    },
    { read: true },
  );
}

export async function addPlayerAction(input: {
  readonly sessionId: string;
  readonly divisionId: string;
  readonly identity:
    | { readonly kind: "duna"; readonly personId: string }
    | {
        readonly kind: "guest";
        readonly givenName: string;
        readonly familyName: string;
        readonly email?: string;
      };
  readonly payment: "complimentary" | "to-be-paid";
  readonly reason: string;
  readonly idempotencyKey: string;
}): Promise<Result<{ name: string; invitationUrl?: string }>> {
  return run("add_player", input.sessionId, async () => {
    if (await isDemo()) {
      throw new NotAvailableYet(
        "Adding a player needs the club's own data; the demo club's field stays as it is. Nothing was changed.",
      );
    }
    const caller = await getServerCaller();
    const result = await caller.operator.addEventPlayerEntry({
      sessionId: input.sessionId,
      divisionId: input.divisionId,
      identity:
        input.identity.kind === "duna"
          ? input.identity
          : {
              kind: "guest",
              givenName: input.identity.givenName.trim(),
              familyName: input.identity.familyName.trim(),
              ...(input.identity.email?.trim()
                ? { email: input.identity.email.trim() }
                : {}),
            },
      paymentTreatment: input.payment,
      reason: reasonOf(input.reason, "Director added a player."),
      confirmed: true,
      idempotencyKey: key(input.idempotencyKey),
    });
    return {
      name: result.displayName,
      ...(result.invitationUrl ? { invitationUrl: result.invitationUrl } : {}),
    };
  });
}

/* ──────────────────────── Schedule and courts ──────────────────────── */

export async function moveMatchAction(input: {
  readonly sessionId: string;
  readonly matchId: string;
  readonly courtId?: string;
  /** "2026-12-05T10:30" in the event's own time. */
  readonly localStartsAt?: string;
  readonly timeZone: string;
  readonly reason: string;
  readonly idempotencyKey: string;
}): Promise<Result<{ id: string }>> {
  return run("move_match", input.sessionId, async () => {
    const scheduledAt = input.localStartsAt
      ? localInputToInstant(input.localStartsAt, input.timeZone)
      : undefined;
    if (input.localStartsAt && !scheduledAt) {
      throw Object.assign(new Error("Choose a valid date and time."), {
        code: "BAD_REQUEST",
      });
    }
    if (!scheduledAt && !input.courtId) {
      throw Object.assign(new Error("Choose a court or a time."), {
        code: "BAD_REQUEST",
      });
    }
    if (await isDemo()) {
      if (!isDemoEventId(input.sessionId)) throw new NotAvailableYet(demoOnly);
      await updateDemo((store) => ({
        ...store,
        schedule: {
          ...store.schedule,
          [input.matchId]: {
            ...store.schedule[input.matchId],
            ...(input.courtId ? { courtId: input.courtId } : {}),
            ...(scheduledAt ? { scheduledAt } : {}),
          },
        },
      }));
      return { id: input.matchId };
    }
    const caller = await getServerCaller();
    const result = await caller.operator.updateDivisionMatchSchedule({
      matchId: input.matchId,
      ...(input.courtId ? { courtId: input.courtId } : {}),
      ...(scheduledAt ? { scheduledAt } : {}),
      reason: reasonOf(
        input.reason,
        "Director changed the match's court or time.",
      ),
      confirmed: true,
      idempotencyKey: key(input.idempotencyKey),
    });
    return { id: result.id };
  });
}

function finishedSets(sets: readonly (readonly [number, number])[]) {
  const played = sets.filter(
    ([home, away]) =>
      Number.isInteger(home) &&
      Number.isInteger(away) &&
      home >= 0 &&
      away >= 0 &&
      home !== away,
  );
  if (played.length === 0) {
    throw Object.assign(new Error("Enter at least one finished set."), {
      code: "BAD_REQUEST",
    });
  }
  return played
    .slice(0, 5)
    .map(([home, away]) => [home, away] as [number, number]);
}

export interface ResultReview {
  readonly headline: string;
  readonly downstream: readonly string[];
  readonly blocked: readonly string[];
  readonly notes: readonly string[];
  readonly canConfirm: boolean;
  readonly previewHash: string;
}

/**
 * What a result changes before it is saved: who wins and every later match
 * whose teams it sets, changes or clears (`recordMatchResultPreview`).
 */
export async function reviewResultAction(input: {
  readonly sessionId: string;
  readonly matchId: string;
  readonly sets: readonly (readonly [number, number])[];
  readonly timeZone: string;
}): Promise<Result<ResultReview>> {
  return run(
    "review_result",
    undefined,
    async () => {
      const sets = finishedSets(input.sets);
      if ((await isDemo()) && isDemoEventId(input.sessionId)) {
        return {
          headline: "The result updates the standings and the bracket.",
          downstream: [],
          blocked: [],
          notes: ["The demo club keeps this result in your browser only."],
          canConfirm: true,
          previewHash: "demo-preview",
        };
      }
      const caller = await getServerCaller();
      const preview = await caller.operator.live.recordMatchResultPreview({
        matchId: input.matchId,
        result: { kind: "score", sets },
      });
      return {
        ...previewWords(preview, input.timeZone),
        canConfirm: preview.canConfirm,
        previewHash: preview.previewHash,
      };
    },
    { read: true },
  );
}

/** Saves exactly the reviewed result; the bracket advances with it. */
export async function recordResultAction(input: {
  readonly sessionId: string;
  readonly matchId: string;
  readonly sets: readonly (readonly [number, number])[];
  readonly previewHash: string;
  readonly reason: string;
  readonly idempotencyKey: string;
}): Promise<Result<{ id: string }>> {
  return run("record_result", input.sessionId, async () => {
    const sets = finishedSets(input.sets);
    if ((await isDemo()) && isDemoEventId(input.sessionId)) {
      await updateDemo((store) => ({
        ...store,
        results: { ...store.results, [input.matchId]: sets },
      }));
      return { id: input.matchId };
    }
    const caller = await getServerCaller();
    const result = await caller.operator.live.recordMatchResult({
      matchId: input.matchId,
      result: { kind: "score", sets },
      previewHash: input.previewHash,
      reason: reasonOf(input.reason, "Director entered the result in HQ."),
      confirmed: true,
      idempotencyKey: key(input.idempotencyKey),
    });
    return { id: result.match.id };
  });
}

/* ─────────────────────────────── Money ─────────────────────────────── */

export async function refundEntryAction(input: {
  readonly sessionId: string;
  readonly registrationId: string;
  readonly orderId?: string;
  readonly reason: string;
  readonly idempotencyKey: string;
}): Promise<Result<{ id: string }>> {
  return run(
    "refund_entry",
    input.sessionId,
    async () => {
      if (input.reason.trim().length < 5) {
        throw Object.assign(
          new Error("Say why, in a few words (at least 5 characters)."),
          { code: "BAD_REQUEST" },
        );
      }
      if (await isDemo()) {
        await updateDemo((store) => ({
          ...store,
          refunded: add(store.refunded, input.registrationId),
        }));
        return { id: input.registrationId };
      }
      const caller = await getServerCaller();
      const result = await caller.operator.refundEventRegistration({
        registrationId: input.registrationId,
        ...(input.orderId ? { orderId: input.orderId } : {}),
        reason: input.reason.trim().slice(0, 1_000),
        confirmed: true,
        idempotencyKey: key(input.idempotencyKey),
      });
      return { id: result.id };
    },
    { denied: "money" },
  );
}

export async function cancelEventAction(input: {
  readonly sessionId: string;
  readonly reason: string;
  readonly idempotencyKey: string;
}): Promise<Result<{ id: string }>> {
  return run(
    "cancel_event",
    input.sessionId,
    async () => {
      if (input.reason.trim().length < 3) {
        throw Object.assign(
          new Error("Say why, in a few words: players receive it."),
          { code: "BAD_REQUEST" },
        );
      }
      if (await isDemo()) {
        await updateDemo((store) => ({
          ...store,
          cancelled: add(store.cancelled, input.sessionId),
        }));
        return { id: input.sessionId };
      }
      const caller = await getServerCaller();
      const result = await caller.operator.cancelCalendarSession({
        sessionId: input.sessionId,
        reason: input.reason.trim().slice(0, 500),
        confirmed: true,
        idempotencyKey: key(input.idempotencyKey),
      });
      return { id: result.id };
    },
    { denied: "money" },
  );
}

export interface FeeReview {
  readonly currency: string;
  readonly currentFeeMinor: number;
  readonly entrants: readonly {
    readonly team: string;
    readonly payer: string;
    readonly paidMinor: number;
    /** Positive: paid more than the new fee. Negative: less. */
    readonly differenceMinor: number;
    readonly state: "paid" | "unpaid" | "complimentary" | "refunded";
  }[];
  readonly overpaidMinor: number;
  readonly underpaidMinor: number;
  readonly previewHash: string;
}

/** Who paid what against the new fee. Owners and directors only. */
export async function reviewFeeAction(input: {
  readonly sessionId: string;
  readonly divisionId: string;
  readonly feeMinor: number;
}): Promise<Result<FeeReview>> {
  return run(
    "review_fee",
    undefined,
    async () => {
      if (!Number.isInteger(input.feeMinor) || input.feeMinor < 0) {
        throw Object.assign(new Error("Enter a fee of zero or more."), {
          code: "BAD_REQUEST",
        });
      }
      if ((await isDemo()) && isDemoEventId(input.sessionId)) {
        return {
          currency: "USD",
          currentFeeMinor: input.feeMinor,
          entrants: [],
          overpaidMinor: 0,
          underpaidMinor: 0,
          previewHash: "demo-preview",
        };
      }
      const caller = await getServerCaller();
      const preview = await caller.operator.live.changeDivisionFeePreview({
        divisionId: input.divisionId,
        entryFeeMinor: input.feeMinor,
      });
      return {
        currency: preview.currency,
        currentFeeMinor: preview.currentFeeMinor,
        entrants: preview.entrants.map((entry) => ({
          team: entry.teamName,
          payer: entry.payerName,
          paidMinor: entry.paidMinor,
          differenceMinor: entry.differenceMinor,
          state: entry.state,
        })),
        overpaidMinor: preview.totals.overpaidMinor,
        underpaidMinor: preview.totals.underpaidMinor,
        previewHash: preview.previewHash,
      };
    },
    { read: true, denied: "money" },
  );
}

/**
 * Changes the fee for entries from now on. No money moves: the answer says
 * how many entrants paid more or less than the new fee, for a person to
 * refund or collect.
 */
export async function changeFeeAction(input: {
  readonly sessionId: string;
  readonly divisionId: string;
  readonly feeMinor: number;
  readonly previewHash: string;
  readonly reason: string;
  readonly idempotencyKey: string;
}): Promise<Result<{ id: string; overpaid: number; underpaid: number }>> {
  return run(
    "change_fee",
    input.sessionId,
    async () => {
      if (!Number.isInteger(input.feeMinor) || input.feeMinor < 0) {
        throw Object.assign(new Error("Enter a fee of zero or more."), {
          code: "BAD_REQUEST",
        });
      }
      if ((await isDemo()) && isDemoEventId(input.sessionId)) {
        await updateDemo((store) => ({
          ...store,
          fees: { ...store.fees, [input.divisionId]: input.feeMinor },
        }));
        return { id: input.divisionId, overpaid: 0, underpaid: 0 };
      }
      const caller = await getServerCaller();
      const result = await caller.operator.live.changeDivisionFee({
        divisionId: input.divisionId,
        entryFeeMinor: input.feeMinor,
        previewHash: input.previewHash,
        reason: reasonOf(input.reason, "Director changed the entry fee."),
        confirmed: true,
        idempotencyKey: key(input.idempotencyKey),
      });
      return {
        id: result.divisionId,
        overpaid: result.toSettle.overpaidEntrants,
        underpaid: result.toSettle.underpaidEntrants,
      };
    },
    { denied: "money" },
  );
}

export async function approveTicketAction(input: {
  readonly orderId: string;
  readonly ticketTypeId: string;
  readonly sessionId?: string;
  readonly idempotencyKey: string;
}): Promise<Result<{ quantity: number }>> {
  return run(
    "approve_ticket",
    input.sessionId,
    async () => {
      if (await isDemo()) {
        throw new NotAvailableYet(
          "The demo club has no tickets waiting. Nothing was changed.",
        );
      }
      const caller = await getServerCaller();
      const result = await caller.operator.approveTicketOrder({
        orderId: input.orderId,
        ticketTypeId: input.ticketTypeId,
        confirmed: true,
        idempotencyKey: key(input.idempotencyKey),
      });
      return { quantity: result.quantity };
    },
    { denied: "money" },
  );
}

/* ───────────────────────── Details and notes ───────────────────────── */

export async function updateDetailsAction(input: {
  readonly sessionId: string;
  readonly title: string;
  readonly localStartsAt: string;
  readonly localEndsAt: string;
  readonly localRegistrationClosesAt?: string;
  readonly capacity: number;
  readonly timeZone: string;
  readonly reason: string;
  readonly idempotencyKey: string;
}): Promise<Result<{ id: string }>> {
  return run("update_details", input.sessionId, async () => {
    if (await isDemo()) {
      throw new NotAvailableYet(
        "Changing details needs the club's own data; the demo club's events stay as they are. Nothing was changed.",
      );
    }
    const caller = await getServerCaller();
    const result = await caller.operator.updateEventSession({
      sessionId: input.sessionId,
      title: input.title.trim(),
      localStartsAt: input.localStartsAt,
      localEndsAt: input.localEndsAt,
      ...(input.localRegistrationClosesAt
        ? { localRegistrationClosesAt: input.localRegistrationClosesAt }
        : {}),
      timezone: input.timeZone,
      capacity: input.capacity,
      reason: reasonOf(input.reason, "Updated by the event organizer."),
      confirmed: true,
      idempotencyKey: key(input.idempotencyKey),
    });
    return { id: result.id };
  });
}

export async function addNoteAction(input: {
  readonly sessionId: string;
  readonly subject?: string;
  readonly text: string;
  readonly visibility: "private" | "player";
  readonly source: "typed" | "livekit-voice";
  readonly idempotencyKey: string;
}): Promise<Result<{ id: string }>> {
  return run("add_note", input.sessionId, async () => {
    const text = input.text.trim();
    if (!text) {
      throw Object.assign(new Error("Write the note, or record it."), {
        code: "BAD_REQUEST",
      });
    }
    if (await isDemo()) {
      const noteId = crypto.randomUUID();
      await updateDemo((store) => ({
        ...store,
        notes: [
          ...store.notes,
          {
            id: noteId,
            sessionId: input.sessionId,
            ...(input.subject?.trim()
              ? { subject: input.subject.trim().slice(0, 160) }
              : {}),
            summary: text.slice(0, 600),
            visibility: input.visibility,
            createdAt: new Date().toISOString(),
          },
        ],
      }));
      return { id: noteId };
    }
    const caller = await getServerCaller();
    const result = await caller.operator.createSessionNote({
      sessionId: input.sessionId,
      ...(input.subject?.trim()
        ? { subject: input.subject.trim().slice(0, 160) }
        : {}),
      visibility: input.visibility,
      source: input.source,
      ...(input.source === "livekit-voice"
        ? { transcript: text.slice(0, 25_000) }
        : { summary: text.slice(0, 5_000) }),
      recipientPersonIds: [],
      idempotencyKey: key(input.idempotencyKey),
    });
    return { id: result.id };
  });
}

export async function shareNoteAction(input: {
  readonly sessionId: string;
  readonly noteId: string;
  readonly idempotencyKey: string;
}): Promise<Result<{ id: string }>> {
  return run("share_note", input.sessionId, async () => {
    if (await isDemo()) {
      await updateDemo((store) => ({
        ...store,
        sharedNotes: add(store.sharedNotes, input.noteId),
      }));
      return { id: input.noteId };
    }
    const caller = await getServerCaller();
    const result = await caller.operator.publishSessionNote({
      noteId: input.noteId,
      confirmed: true,
      idempotencyKey: key(input.idempotencyKey),
    });
    return { id: result.id };
  });
}

/* ───────────────────────────── Messaging ───────────────────────────── */

/**
 * Hands the text to Concierge as a Send review for everyone entered.
 * Nothing is sent: a person confirms that review in the Inbox, where
 * consent, quiet hours, blocks and the guardian rule apply.
 */
export async function messageEntrantsAction(input: {
  readonly sessionId: string;
  readonly divisionId?: string;
  /**
   * LIVE-FINISH. Only these teams (the ones not checked in): the Send
   * review then reaches their players alone.
   */
  readonly teamIds?: readonly string[];
  readonly body: string;
  readonly idempotencyKey: string;
}): Promise<Result<{ conversationId: string }>> {
  return run("message_entrants", input.sessionId, async () => {
    if (input.body.trim().length < 2) {
      throw Object.assign(new Error("Write the message first."), {
        code: "BAD_REQUEST",
      });
    }
    if (await isDemo()) {
      throw new NotAvailableYet(
        "The demo club doesn't send messages. Nothing was sent.",
      );
    }
    const caller = await getServerCaller();
    const result = await caller.operator.live.messageEntrants({
      sessionId: input.sessionId,
      ...(input.divisionId ? { divisionId: input.divisionId } : {}),
      ...(input.teamIds?.length
        ? { teamIds: [...new Set(input.teamIds)].slice(0, 64) }
        : {}),
      text: input.body.trim().slice(0, 4_000),
      kind: "conversation",
    });
    return { conversationId: result.conversationId };
  });
}

/**
 * The link that opens the person's own Messages or email app with the
 * entrants who gave a number or an address, and the text. Duna sends
 * nothing: the person sends it from their app. Read only after they
 * confirmed, so contact details are never part of the page.
 */
export async function entrantsLinkAction(input: {
  readonly sessionId: string;
  readonly channel: "sms" | "email";
  readonly body: string;
}): Promise<Result<{ href: string; recipients: number }>> {
  return run(
    "entrants_link",
    undefined,
    async () => {
      const caller = await getServerCaller();
      if ((await isDemo()) && isDemoEventId(input.sessionId)) {
        throw new NotAvailableYet(
          "The demo club's entrants have no contact details. Nothing was opened.",
        );
      }
      const detail = await caller.operator.sessionDetail({
        sessionId: input.sessionId,
      });
      const active = detail.attendees.filter(
        (attendee) =>
          attendee.status !== "cancelled" && attendee.status !== "refunded",
      );
      const body = input.body.trim().slice(0, 1_000);
      if (input.channel === "sms") {
        const phones = [
          ...new Set(active.flatMap((a) => (a.phoneE164 ? [a.phoneE164] : []))),
        ];
        if (phones.length === 0) {
          throw Object.assign(
            new Error("No entrant gave a phone number. Try email."),
            { code: "PRECONDITION_FAILED" },
          );
        }
        return {
          href: `sms:${phones.join(",")}?body=${encodeURIComponent(body)}`,
          recipients: phones.length,
        };
      }
      const emails = [
        ...new Set(active.flatMap((a) => (a.email ? [a.email] : []))),
      ];
      if (emails.length === 0) {
        throw Object.assign(
          new Error("No entrant gave an email address. Try a text message."),
          { code: "PRECONDITION_FAILED" },
        );
      }
      return {
        href: `mailto:?bcc=${emails.map(encodeURIComponent).join(",")}&subject=${encodeURIComponent(detail.session.title)}&body=${encodeURIComponent(body)}`,
        recipients: emails.length,
      };
    },
    { read: true },
  );
}

/* ───────────────────────────── The studio ───────────────────────────── */

type ServerCaller = Awaited<ReturnType<typeof getServerCaller>>;
type DraftInput = Parameters<ServerCaller["operator"]["createEventDraft"]>[0];

/**
 * Saves the studio's draft: creates the private draft the first time, then
 * updates it. A published event's changes come with the director's reason;
 * paid registrations keep the price they paid (the server's rule). The
 * person reviewed the fees on the page (each one is set by hand, none is
 * defaulted), which is the price confirmation the API asks for.
 */
export async function saveEventDraftAction(input: {
  readonly sessionId?: string;
  readonly payload: StudioPayload;
  readonly reason?: string;
  readonly idempotencyKey: string;
}): Promise<Result<{ id: string }>> {
  return run("save_draft", input.sessionId, async () => {
    if (await isDemo()) {
      throw new NotAvailableYet(
        "The demo club keeps this draft in your browser only; saving to Duna needs the club's own data. Nothing was saved.",
      );
    }
    const caller = await getServerCaller();
    const body = {
      ...(input.payload as unknown as Omit<
        DraftInput,
        "confirmedPrice" | "idempotencyKey"
      >),
      confirmedPrice: true as const,
      idempotencyKey: key(input.idempotencyKey),
    };
    const result = input.sessionId
      ? await caller.operator.updateEventDraft({
          ...body,
          sessionId: input.sessionId,
          reason: reasonOf(input.reason ?? "", "Updated the event draft."),
        })
      : await caller.operator.createEventDraft(body);
    return { id: result.id };
  });
}

/** The saved draft's division and ticket ids, so later saves update them in place. */
export async function eventDraftIdsAction(input: {
  readonly sessionId: string;
}): Promise<
  Result<{
    divisions: readonly { id: string; name: string }[];
    tickets: readonly { id: string; name: string }[];
  }>
> {
  return run(
    "draft_ids",
    undefined,
    async () => {
      const caller = await getServerCaller();
      const editor = await caller.operator.eventDraft({
        sessionId: input.sessionId,
      });
      return {
        divisions: editor.divisions.map(({ id, name }) => ({ id, name })),
        tickets: editor.tickets.map(({ id, name }) => ({ id, name })),
      };
    },
    { read: true },
  );
}

/* ───────────────────────── Division controls ───────────────────────── */

const demoField =
  "The demo club's field stays as it is for this. Nothing was changed.";

/** Re-ranks the field by the division's seeding rule (overrides stay). */
export async function recalculateSeedsAction(input: {
  readonly sessionId: string;
  readonly divisionId: string;
  readonly idempotencyKey: string;
}): Promise<Result<{ provisional: boolean }>> {
  return run("recalculate_seeds", input.sessionId, async () => {
    if (await isDemo()) throw new NotAvailableYet(demoField);
    const caller = await getServerCaller();
    const result = await caller.operator.reconcileDivisionSelection({
      divisionId: input.divisionId,
      force: false,
      confirmed: true,
      idempotencyKey: key(input.idempotencyKey),
    });
    return { provisional: result.status === "awaiting-registration-close" };
  });
}

/** Raises the field's size; the next eligible, fully paid waitlisted teams move in. */
export async function expandFieldAction(input: {
  readonly sessionId: string;
  readonly divisionId: string;
  readonly maximumTeams: number;
  readonly reason: string;
  readonly idempotencyKey: string;
}): Promise<Result<{ id: string }>> {
  return run("expand_field", input.sessionId, async () => {
    if (!Number.isInteger(input.maximumTeams) || input.maximumTeams < 2) {
      throw Object.assign(new Error("Enter a field of 2 or more."), {
        code: "BAD_REQUEST",
      });
    }
    if (await isDemo()) {
      if (!isDemoEventId(input.sessionId)) throw new NotAvailableYet(demoOnly);
      await updateDemo((store) => ({
        ...store,
        capacity: { ...store.capacity, [input.divisionId]: input.maximumTeams },
      }));
      return { id: input.divisionId };
    }
    const caller = await getServerCaller();
    const result = await caller.operator.expandDivisionField({
      divisionId: input.divisionId,
      maximumTeams: input.maximumTeams,
      reason: reasonOf(input.reason, "Director expanded the field."),
      confirmed: true,
      idempotencyKey: key(input.idempotencyKey),
    });
    return { id: result.id };
  });
}

/** Makes a new version of the draw; earlier versions and match history stay. */
export async function makeDrawAction(input: {
  readonly sessionId: string;
  readonly divisionId: string;
  readonly format: DrawFormat;
  readonly poolCount?: number;
  readonly reason: string;
  readonly idempotencyKey: string;
}): Promise<Result<{ id: string }>> {
  return run("make_draw", input.sessionId, async () => {
    if (!DRAW_FORMATS.includes(input.format)) {
      throw Object.assign(new Error("Choose a format from the list."), {
        code: "BAD_REQUEST",
      });
    }
    if (await isDemo()) throw new NotAvailableYet(demoField);
    const caller = await getServerCaller();
    const result = await caller.operator.persistDivisionBracket({
      divisionId: input.divisionId,
      format: input.format,
      ...(input.format === "pool-play" && input.poolCount
        ? { poolCount: input.poolCount }
        : {}),
      reason: reasonOf(input.reason, "Director made the draw."),
      confirmed: true,
      idempotencyKey: key(input.idempotencyKey),
    });
    return { id: result.id };
  });
}

/** Swaps two teams between pools, with the reason kept. */
export async function swapPoolTeamsAction(input: {
  readonly sessionId: string;
  readonly divisionId: string;
  readonly teamAId: string;
  readonly teamBId: string;
  readonly reason: string;
  readonly idempotencyKey: string;
}): Promise<Result<{ id: string }>> {
  return run("swap_pool_teams", input.sessionId, async () => {
    if (input.reason.trim().length < 3) {
      throw Object.assign(new Error("Say why, in a few words."), {
        code: "BAD_REQUEST",
      });
    }
    if (await isDemo()) throw new NotAvailableYet(demoField);
    const caller = await getServerCaller();
    const result = await caller.operator.swapDivisionPoolTeams({
      divisionId: input.divisionId,
      teamAId: input.teamAId,
      teamBId: input.teamBId,
      reason: input.reason.trim().slice(0, 500),
      confirmed: true,
      idempotencyKey: key(input.idempotencyKey),
    });
    return { id: result.id };
  });
}

/** Adds a whole team to the field: complimentary, or cash taken at the desk. */
export async function addTeamAction(input: {
  readonly sessionId: string;
  readonly divisionId: string;
  readonly playerIds: readonly string[];
  readonly payment: "complimentary" | "cash";
  readonly cashMinor?: number;
  readonly cashReference?: string;
  readonly reason: string;
  readonly idempotencyKey: string;
}): Promise<Result<{ id: string }>> {
  return run("add_team", input.sessionId, async () => {
    const players = [...new Set(input.playerIds)].filter(Boolean);
    if (players.length === 0) {
      throw Object.assign(new Error("Choose the players first."), {
        code: "BAD_REQUEST",
      });
    }
    if (
      input.payment === "cash" &&
      (!input.cashMinor || !Number.isInteger(input.cashMinor))
    ) {
      throw Object.assign(new Error("Enter the cash you received."), {
        code: "BAD_REQUEST",
      });
    }
    if (await isDemo()) throw new NotAvailableYet(demoField);
    const caller = await getServerCaller();
    const result = await caller.operator.addManualDivisionEntry({
      divisionId: input.divisionId,
      playerIds: players.slice(0, 6),
      payment: input.payment,
      ...(input.payment === "cash"
        ? {
            cashAmountMinor: input.cashMinor,
            ...(input.cashReference?.trim()
              ? { cashReference: input.cashReference.trim().slice(0, 160) }
              : {}),
          }
        : {}),
      reason: reasonOf(
        input.reason,
        input.payment === "cash"
          ? "Cash received and checked at the desk."
          : "Director-granted complimentary entry.",
      ),
      confirmed: true,
      idempotencyKey: key(input.idempotencyKey),
    });
    return { id: result.id };
  });
}

/* ───────────────────────────── The team board ───────────────────────────── */

/**
 * Moves a player to another team of the division, or swaps two. Nobody is
 * told and no money moves; an undo sends the captains as they were.
 */
export async function moveTeamPlayerAction(input: {
  readonly sessionId: string;
  readonly divisionId: string;
  readonly personId: string;
  readonly fromTeamEntryId: string;
  readonly toTeamEntryId: string;
  readonly swapWithPersonId?: string;
  readonly fromCaptainId?: string;
  readonly toCaptainId?: string;
  readonly idempotencyKey: string;
}): Promise<Result<{ id: string }>> {
  return run("move_team_player", input.sessionId, async () => {
    if (await isDemo()) {
      if (!isDemoEventId(input.sessionId)) throw new NotAvailableYet(demoOnly);
      const other = input.swapWithPersonId;
      if (!other) {
        throw plainError(
          "PRECONDITION_FAILED",
          "Doubles teams have two players: choose who changes places.",
        );
      }
      await updateDemo((store) => {
        const rosters = swapDemoPlayers(store, {
          ...input,
          swapWithPersonId: other,
        });
        if (!rosters) {
          throw plainError(
            "CONFLICT",
            "These teams changed a moment ago. Check them and try again.",
          );
        }
        return { ...store, rosters };
      });
      return { id: input.divisionId };
    }
    const caller = await getServerCaller();
    const result = await caller.operator.teamBoard.move({
      divisionId: input.divisionId,
      personId: input.personId,
      fromTeamEntryId: input.fromTeamEntryId,
      toTeamEntryId: input.toTeamEntryId,
      ...(input.swapWithPersonId
        ? { swapWithPersonId: input.swapWithPersonId }
        : {}),
      ...(input.fromCaptainId ? { fromCaptainId: input.fromCaptainId } : {}),
      ...(input.toCaptainId ? { toCaptainId: input.toCaptainId } : {}),
      idempotencyKey: key(input.idempotencyKey),
    });
    return { id: result.divisionId };
  });
}

/** Names a team; `name: null` lets it go by its players again. */
export async function renameTeamAction(input: {
  readonly sessionId: string;
  readonly divisionId: string;
  readonly teamEntryId: string;
  readonly name: string | null;
  readonly previousName: string | null;
  readonly idempotencyKey: string;
}): Promise<Result<{ id: string }>> {
  return run("rename_team", input.sessionId, async () => {
    if (await isDemo()) {
      if (!isDemoEventId(input.sessionId)) throw new NotAvailableYet(demoOnly);
      await updateDemo((store) => {
        const teamNames = { ...store.teamNames };
        if (input.name) teamNames[input.teamEntryId] = input.name.slice(0, 80);
        else delete teamNames[input.teamEntryId];
        return { ...store, teamNames };
      });
      return { id: input.teamEntryId };
    }
    const caller = await getServerCaller();
    const result = await caller.operator.teamBoard.rename({
      divisionId: input.divisionId,
      teamEntryId: input.teamEntryId,
      name: input.name,
      previousName: input.previousName,
      idempotencyKey: key(input.idempotencyKey),
    });
    return { id: result.teamEntryId };
  });
}

/** Looks a pasted list's names up in the club and on Duna; writes nothing. */
export async function previewTeamListAction(input: {
  readonly sessionId: string;
  readonly divisionId: string;
  readonly names: readonly string[];
}): Promise<Result<TeamListPreview>> {
  return run(
    "preview_team_list",
    input.sessionId,
    async () => {
      if (await isDemo()) {
        const jar = await cookies();
        const preview = demoTeamListPreview(
          parseDemoEvents(jar.get(DEMO_EVENTS_COOKIE)?.value),
          input,
        );
        if (!preview) throw new NotAvailableYet(demoOnly);
        return preview;
      }
      const caller = await getServerCaller();
      return caller.operator.teamBoard.listPreview({
        divisionId: input.divisionId,
        names: [...input.names],
      });
    },
    { read: true },
  );
}

/** Adds the list's teams with their players: all of them, or none. */
export async function importTeamListAction(input: {
  readonly sessionId: string;
  readonly divisionId: string;
  readonly teams: TeamListImportInput["teams"];
  readonly payment: TeamListImportInput["payment"];
  readonly idempotencyKey: string;
}): Promise<Result<TeamListImportResult>> {
  return run("import_team_list", input.sessionId, async () => {
    if (await isDemo()) throw new NotAvailableYet(demoField);
    const caller = await getServerCaller();
    return caller.operator.teamBoard.listImport({
      divisionId: input.divisionId,
      teams: input.teams,
      payment: input.payment,
      confirmed: true,
      idempotencyKey: key(input.idempotencyKey),
    });
  });
}

/* ───────────────────────────── A player match ───────────────────────────── */

/** Here or no-show for a player-hosted match (and back to expected). */
export async function markMatchAttendanceAction(input: {
  readonly activityId: string;
  readonly participantId: string;
  readonly status: "scheduled" | "attended" | "no-show";
  readonly idempotencyKey: string;
}): Promise<Result<{ status: string }>> {
  const result = await run("match_attendance", undefined, async () => {
    if (await isDemo()) {
      if (!isDemoPickupId(input.activityId))
        throw new NotAvailableYet(demoOnly);
      await updateDemo((store) => ({
        ...store,
        attendance: {
          ...store.attendance,
          [input.participantId]: input.status,
        },
      }));
      return { status: input.status };
    }
    const caller = await getServerCaller();
    await caller.operator.recordActivityAttendance({
      activityType: "pickup",
      activityId: input.activityId,
      participantId: input.participantId,
      status: input.status,
      idempotencyKey: key(input.idempotencyKey),
    });
    return { status: input.status };
  });
  if (result.ok) revalidatePath(`/events/matches/${input.activityId}`);
  return result;
}

/** Takes a club's team out of the event and returns its share of the payment. */
export async function withdrawClubTeamAction(input: {
  readonly sessionId: string;
  readonly entryTeamId: string;
  readonly reason: string;
  readonly idempotencyKey: string;
}): Promise<Result<{ status: string }>> {
  return run(
    "club_team_withdraw",
    input.sessionId,
    async () =>
      (await getServerCaller()).operator.clubEntries.withdrawTeam({
        entryTeamId: input.entryTeamId,
        reason: input.reason.trim(),
        idempotencyKey: key(input.idempotencyKey),
      }),
    { denied: "money" },
  );
}
