/**
 * Registering for a tryout that asks for more than a name: a fee, a waiver,
 * the program a family hopes for, a birth date range or a limit of places.
 *
 * Every write locks the tryout's row, so places are never oversold. With a
 * fee the place is held while the family pays and its order confirms it
 * (registration-paid.ts); a hold past its time stops counting by itself, so
 * no sweep has to run first. States and their checks: model
 * `TryoutRegistration` in docs/state-machines/tla.
 */
import {
  getDatabase,
  getTransactionalDatabase,
  people,
  trainingTryoutAttendees,
  trainingTryoutPrograms,
  trainingTryoutRegistrations,
  trainingTryouts,
} from "@duna/db";
import { TRPCError } from "@trpc/server";
import { and, eq, gt, inArray, ne } from "drizzle-orm";
import type { z } from "zod";
import {
  assertGuardianCanBookFor,
  CatalogCheckoutError,
  startCatalogCheckout,
} from "../../catalog-checkout";
import { provisionHiddenOffer } from "../../catalog-service";
import type {
  trainingTeamsRegisterInputSchema,
  trainingTeamsRegistrationSchema,
} from "../../contracts/training-teams";
import type { ApiActor } from "../../context";
import { cancelUnpaidCheckout } from "../../native-checkout";
import { loadWaiverRequirements } from "../../waiver-service";
import { openTryoutFor } from "./player-service";
import { confirmRegistration } from "./registration-paid";
import {
  actingFor,
  badRequest,
  conflict,
  forbidden,
  notFound,
  type Transaction,
} from "./shared";
import { birthDateFit } from "./tryout-terms";
import { ensureTryoutOffer } from "./tryout-offer";

export type Registration = z.infer<typeof trainingTeamsRegistrationSchema>;
type RegistrationRow = typeof trainingTryoutRegistrations.$inferSelect;
type TryoutRow = typeof trainingTryouts.$inferSelect;

/** While the payment page is being made; a crash here frees the place soon. */
const PREPARING_MS = 2 * 60_000;
/** The payment page closes after 30 minutes; the place outlasts it. */
const HOLD_MS = 35 * 60_000;

export interface RegisterContext {
  readonly actor: ApiActor;
  readonly requestId: string;
  readonly now: Date;
  readonly ipAddress?: string;
}

function preconditionFailed(message: string): never {
  throw new TRPCError({ code: "PRECONDITION_FAILED", message });
}

async function lockTryout(
  tx: Transaction,
  tryoutId: string,
): Promise<TryoutRow> {
  const [tryout] = await tx
    .select()
    .from(trainingTryouts)
    .where(eq(trainingTryouts.id, tryoutId))
    .for("update");
  if (!tryout) notFound("This tryout was not found.");
  return tryout;
}

/** Everyone on the list, and every place still held, except this person's. */
async function placesTaken(
  tx: Transaction,
  tryoutId: string,
  exceptPersonId: string,
  now: Date,
): Promise<number> {
  const [attendees, held] = await Promise.all([
    tx
      .select({ personId: trainingTryoutAttendees.personId })
      .from(trainingTryoutAttendees)
      .where(eq(trainingTryoutAttendees.tryoutId, tryoutId)),
    tx
      .select({ personId: trainingTryoutRegistrations.personId })
      .from(trainingTryoutRegistrations)
      .where(
        and(
          eq(trainingTryoutRegistrations.tryoutId, tryoutId),
          eq(trainingTryoutRegistrations.status, "pending-payment"),
          gt(trainingTryoutRegistrations.heldUntil, now),
        ),
      ),
  ]);
  const taken = new Set([...attendees, ...held].map((row) => row.personId));
  taken.delete(exceptPersonId);
  return taken.size;
}

async function openRegistration(
  database: Transaction | ReturnType<typeof getDatabase>,
  tryoutId: string,
  personId: string,
): Promise<RegistrationRow | undefined> {
  const [row] = await database
    .select()
    .from(trainingTryoutRegistrations)
    .where(
      and(
        eq(trainingTryoutRegistrations.tryoutId, tryoutId),
        eq(trainingTryoutRegistrations.personId, personId),
        ne(trainingTryoutRegistrations.status, "cancelled"),
      ),
    );
  return row;
}

/** What the family must have done before a place can be held for them. */
async function assertCanRegister(
  context: RegisterContext,
  tryout: TryoutRow,
  input: {
    readonly personId: string;
    readonly asGuardian: boolean;
    readonly interestProgramId?: string;
  },
): Promise<string> {
  const [[person], links] = await Promise.all([
    getDatabase()
      .select({ isMinor: people.isMinor, birthDate: people.birthDate })
      .from(people)
      .where(eq(people.id, input.personId)),
    getDatabase()
      .select({ programId: trainingTryoutPrograms.programId })
      .from(trainingTryoutPrograms)
      .where(eq(trainingTryoutPrograms.tryoutId, tryout.id)),
  ]);
  if (!person) notFound("This person was not found.");
  if (person.isMinor && !input.asGuardian) {
    forbidden("Ask your parent or guardian to register you.");
  }
  if (input.asGuardian && tryout.feeMinor > 0) {
    try {
      await assertGuardianCanBookFor({
        actor: context.actor,
        participantPersonId: input.personId,
      });
    } catch (error) {
      if (error instanceof CatalogCheckoutError) forbidden(error.message);
      throw error;
    }
  }
  const fit = birthDateFit(tryout, person.birthDate);
  if (fit === "unknown") {
    preconditionFailed("Add the player's birth date to their profile first.");
  }
  if (fit !== "yes") {
    preconditionFailed("This date is for another age. Choose another date.");
  }
  const interest =
    input.interestProgramId ?? (links.length ? undefined : tryout.programId);
  if (!interest) badRequest("Choose the program you're hoping for.");
  if (
    interest !== tryout.programId &&
    !links.some((link) => link.programId === interest)
  ) {
    badRequest("Choose one of the programs this tryout is for.");
  }
  if (tryout.waiverDocumentId) {
    const waivers = await loadWaiverRequirements({
      actor: context.actor,
      organizationId: tryout.organizationId,
      waiverDocumentIds: [tryout.waiverDocumentId],
      subjectPersonId: input.personId,
      now: context.now,
    });
    if (waivers.some((waiver) => !waiver.complete)) {
      preconditionFailed("Read and accept the waiver before you register.");
    }
  }
  return interest;
}

/**
 * Ends the payment page of an earlier try, so one place is never paid for
 * twice. If that payment had in fact gone through, its order has confirmed
 * the registration, and the caller finds it so.
 */
async function endEarlierPayment(
  context: RegisterContext,
  existing: RegistrationRow,
): Promise<void> {
  const held = Boolean(existing.heldUntil && existing.heldUntil > context.now);
  if (existing.registeredByPersonId !== context.actor.personId) {
    if (held) conflict("Another guardian is paying for this place right now.");
    return;
  }
  if (existing.orderId) {
    await cancelUnpaidCheckout({
      actor: context.actor,
      orderId: existing.orderId,
      now: context.now,
    });
    return;
  }
  if (held) conflict("Your place is being set up. Try again in a moment.");
}

export async function registerForTryout(
  context: RegisterContext,
  input: z.output<typeof trainingTeamsRegisterInputSchema>,
): Promise<Registration> {
  const { actor, now } = context;
  const target = await actingFor(actor, input.personId);
  const [tryout] = await getDatabase()
    .select()
    .from(trainingTryouts)
    .where(eq(trainingTryouts.id, input.tryoutId));
  if (!tryout) notFound("This tryout was not found.");
  const answer = async (
    registration: Pick<RegistrationRow, "id" | "status" | "heldUntil">,
    checkout?: Registration["checkout"],
  ): Promise<Registration> => ({
    registrationId: registration.id,
    status:
      registration.status === "confirmed" ? "confirmed" : "pending-payment",
    ...(registration.heldUntil
      ? { heldUntil: registration.heldUntil.toISOString() }
      : {}),
    tryout: await openTryoutFor(actor, tryout.id, now),
    ...(checkout ? { checkout } : {}),
  });

  const earlier = await openRegistration(
    getDatabase(),
    tryout.id,
    target.personId,
  );
  if (earlier?.status === "confirmed") return answer(earlier);
  const interestProgramId = await assertCanRegister(context, tryout, {
    ...target,
    ...(input.interestProgramId
      ? { interestProgramId: input.interestProgramId }
      : {}),
  });
  if (earlier) await endEarlierPayment(context, earlier);

  const registration = await getTransactionalDatabase().transaction(
    async (tx) => {
      const locked = await lockTryout(tx, tryout.id);
      const existing = await openRegistration(tx, locked.id, target.personId);
      if (existing?.status === "confirmed") return existing;
      if (
        locked.status !== "scheduled" ||
        !locked.signupOpen ||
        locked.endsAt <= now
      ) {
        conflict("Registration for this tryout is closed.");
      }
      if (existing?.heldUntil && existing.heldUntil > now) {
        conflict("Your place is being set up. Try again in a moment.");
      }
      const [listed] = await tx
        .select({ personId: trainingTryoutAttendees.personId })
        .from(trainingTryoutAttendees)
        .where(
          and(
            eq(trainingTryoutAttendees.tryoutId, locked.id),
            eq(trainingTryoutAttendees.personId, target.personId),
          ),
        );
      if (listed) conflict("The club already has this player on the list.");
      if (
        locked.capacity !== null &&
        (await placesTaken(tx, locked.id, target.personId, now)) >=
          locked.capacity
      ) {
        conflict("This date is full. Choose another date.");
      }
      const values = {
        registeredByPersonId: actor.personId,
        interestProgramId,
        status: "pending-payment",
        amountMinor: locked.feeMinor,
        currency: locked.currency,
        heldUntil: new Date(now.getTime() + PREPARING_MS),
        orderId: null,
        updatedAt: now,
      };
      const [row] = existing
        ? await tx
            .update(trainingTryoutRegistrations)
            .set(values)
            .where(eq(trainingTryoutRegistrations.id, existing.id))
            .returning()
        : await tx
            .insert(trainingTryoutRegistrations)
            .values({
              ...values,
              tryoutId: locked.id,
              organizationId: locked.organizationId,
              personId: target.personId,
              createdAt: now,
            })
            .returning();
      if (locked.feeMinor > 0) return row!;
      await confirmRegistration(tx, row!, { now });
      return { ...row!, status: "confirmed", heldUntil: null };
    },
  );
  if (registration.status === "confirmed") return answer(registration);

  const checkout = await startRegistrationCheckout(context, input, {
    tryout: { ...tryout, feeMinor: registration.amountMinor },
    registration,
  });
  const [after] = await getDatabase()
    .select()
    .from(trainingTryoutRegistrations)
    .where(eq(trainingTryoutRegistrations.id, registration.id));
  return answer(after ?? registration, checkout);
}

async function startRegistrationCheckout(
  context: RegisterContext,
  input: z.output<typeof trainingTeamsRegisterInputSchema>,
  {
    tryout,
    registration,
  }: { readonly tryout: TryoutRow; readonly registration: RegistrationRow },
): Promise<NonNullable<Registration["checkout"]>> {
  const { now } = context;
  try {
    const offer = await ensureTryoutOffer(tryout, now);
    const canPay = await provisionHiddenOffer({
      organizationId: tryout.organizationId,
      catalogItemId: offer.catalogItemId,
      now,
    });
    if (!canPay) {
      throw new CatalogCheckoutError(
        "CHECKOUT_UNAVAILABLE",
        "This club can't take card payments yet. Ask the club how to pay.",
      );
    }
    const result = await startCatalogCheckout({
      actor: context.actor,
      ...offer,
      paymentMethod: "card",
      quantity: 1,
      successUrl: input.successUrl,
      cancelUrl: input.cancelUrl,
      idempotencyKey: `tryout:${registration.id}:${input.idempotencyKey}`,
      tryoutRegistrationId: registration.id,
      requestId: context.requestId,
      ...(context.ipAddress ? { ipAddress: context.ipAddress } : {}),
      now,
    });
    await getDatabase()
      .update(trainingTryoutRegistrations)
      .set({
        orderId: result.orderId,
        heldUntil: new Date(now.getTime() + HOLD_MS),
        updatedAt: now,
      })
      // A demo club's payment has already confirmed it.
      .where(
        and(
          eq(trainingTryoutRegistrations.id, registration.id),
          eq(trainingTryoutRegistrations.status, "pending-payment"),
        ),
      );
    return {
      orderId: result.orderId,
      ...(result.checkoutUrl ? { checkoutUrl: result.checkoutUrl } : {}),
      demoPaymentSimulated: Boolean(
        (result as { demoPaymentSimulated?: boolean }).demoPaymentSimulated,
      ),
    };
  } catch (error) {
    // No page to pay on: the place is free again at once.
    await cancelRegistrations([registration.id], now);
    if (error instanceof CatalogCheckoutError) {
      preconditionFailed(error.message);
    }
    throw error;
  }
}

async function cancelRegistrations(ids: readonly string[], now: Date) {
  if (ids.length === 0) return;
  await getDatabase()
    .update(trainingTryoutRegistrations)
    .set({
      status: "cancelled",
      cancelledAt: now,
      heldUntil: null,
      updatedAt: now,
    })
    .where(
      and(
        inArray(trainingTryoutRegistrations.id, [...ids]),
        eq(trainingTryoutRegistrations.status, "pending-payment"),
      ),
    );
}
