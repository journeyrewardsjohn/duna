/**
 * Duna Live (LIVE-API-2): prize money. Advanced, and for adult divisions
 * only.
 *
 * Per division a club may set no prize money, a fixed amount per place, or
 * a percentage of that division's collected entry fees with a percentage to
 * each place. After results are confirmed each placing gets a prize award:
 * a record of what a team is owed, which a person marks paid by hand
 * ("cash at the event").
 *
 * **Nothing here moves money.** No payout, transfer or payment code is
 * called, and none is imported. Sending prize money through Duna Pay is a
 * later, separately approved package: `PRIZE_PAYOUT_SEAM` below is where it
 * would attach, and until then it only says so.
 *
 * Money visibility (docs/product/money-visibility.md): the prize table and
 * the prize pool are numbers the club chose to publish, so anyone may read
 * them. The club's fee totals behind a percentage pool, and what each team
 * is owed, are the club's money: `payments:read` only.
 *
 * Rounding: integer cents, largest remainder (@duna/league-engine
 * `allocateLargestRemainder`): parts always add up to the whole.
 */
import {
  clubEntryTeams,
  divisions,
  eventBlueprints,
  getDatabase,
  getTransactionalDatabase,
  liveEventState,
  livePrizeAwards,
  livePrizeConfigs,
  orders,
  people,
  refundRecords,
  registrations,
  sessions,
  teamEntries,
  teamMembers,
  teams,
} from "@duna/db";
import {
  allocateLargestRemainder,
  fixedPrizePoolMinor,
  percentPrizePoolMinor,
  prizeAwards,
  prizeTable,
  prizeTableProblems,
  type PrizeMode,
  type PrizePlace,
} from "@duna/league-engine";
import { and, desc, eq, inArray, isNull, ne, sql } from "drizzle-orm";
import { stableHash } from "../../canonical";
import type { ApiActor } from "../../context";
import { moneyVisibilityFor } from "../../money-visibility";
import {
  findLiveSession,
  juniorBySettings,
  loadLiveEvent,
  type LiveReader,
} from "./load";
import { teamRefOf, type ResolvedDivision } from "./model";
import {
  audit,
  ownedDivision,
  ownedEvent,
  type LiveTx,
  type LiveWriteContext,
} from "./store";
import { LiveError } from "./types";

/**
 * Where a later package would send prize money through Duna Pay. Not built
 * and not approved: this package only records what is owed.
 */
export const PRIZE_PAYOUT_SEAM = {
  available: false,
  note: "Prize money is recorded here and paid by the club. Sending it through Duna Pay is not built.",
} as const;

const ENTERED = ["pending", "confirmed", "waitlisted", "checked-in"] as const;
const PUBLIC_STATUSES = new Set([
  "published",
  "registration-open",
  "live",
  "weather-hold",
  "completed",
]);

/** A junior event: flagged so in its registration settings. */
function juniorEvent(settings: Record<string, unknown> | null | undefined) {
  return settings?.juniors === true || settings?.junior === true;
}

/** When entries close: the event's setting, else its start. */
function registrationClosesAt(
  settings: Record<string, unknown> | null | undefined,
  startsAt: Date,
): Date {
  const value =
    settings?.registrationClosesAt ??
    settings?.registrationCloseAt ??
    settings?.closesAt;
  return typeof value === "string" && !Number.isNaN(Date.parse(value))
    ? new Date(value)
    : startsAt;
}

interface FeeBasis {
  /** Paid entries: orders that paid an entry fee and were not fully refunded. */
  readonly entries: number;
  /** Entry fees collected, before Duna's service fee and tax. */
  readonly collectedMinor: number;
  readonly refundedMinor: number;
  /** Collected less refunded: what a percentage pool is a share of. */
  readonly basisMinor: number;
}

/**
 * The entry fees a division has collected. The basis is each paid order's
 * subtotal: the entry fee itself, excluding Duna's service fee and tax.
 * Succeeded refunds reduce it. An order is counted once, whether it is the
 * captain's or a teammate's.
 */
export async function divisionFeeBasis(
  divisionId: string,
  database: LiveReader = getDatabase(),
): Promise<FeeBasis> {
  const rows = await database
    .select({
      orderId: registrations.orderId,
      roster: teamEntries.roster,
      clubAmountMinor: clubEntryTeams.amountMinor,
      clubOrderStatus: orders.status,
    })
    .from(registrations)
    .leftJoin(
      clubEntryTeams,
      eq(clubEntryTeams.registrationId, registrations.id),
    )
    .leftJoin(orders, eq(orders.id, registrations.orderId))
    .leftJoin(teamEntries, eq(teamEntries.registrationId, registrations.id))
    .where(
      and(
        eq(registrations.divisionId, divisionId),
        inArray(registrations.status, [...ENTERED]),
      ),
    );
  // A club pays for several teams, maybe in several divisions, with one
  // order: each place counts for what it cost. A refunded place is no longer
  // entered, so it is not among the rows.
  const clubPlaces = rows.filter(
    (row) =>
      row.clubAmountMinor !== null &&
      (row.clubOrderStatus === "paid" ||
        row.clubOrderStatus === "partially-refunded"),
  );
  const clubMinor = clubPlaces.reduce(
    (sum, row) => sum + (row.clubAmountMinor ?? 0),
    0,
  );
  const clubEntered = clubPlaces.filter((row) => row.clubAmountMinor! > 0);
  const orderIds = [
    ...new Set(
      rows.flatMap((row) =>
        row.clubAmountMinor !== null
          ? []
          : [
              ...(row.orderId ? [row.orderId] : []),
              ...(row.roster ?? []).flatMap((member) =>
                member.orderId ? [member.orderId] : [],
              ),
            ],
      ),
    ),
  ];
  if (orderIds.length === 0)
    return {
      entries: clubEntered.length,
      collectedMinor: clubMinor,
      refundedMinor: 0,
      basisMinor: clubMinor,
    };
  const [orderRows, refundRows] = await Promise.all([
    database
      .select({
        id: orders.id,
        status: orders.status,
        subtotalMinor: orders.subtotalMinor,
      })
      .from(orders)
      .where(inArray(orders.id, orderIds)),
    database
      .select({
        orderId: refundRecords.orderId,
        amountMinor: refundRecords.amountMinor,
      })
      .from(refundRecords)
      .where(
        and(
          inArray(refundRecords.orderId, orderIds),
          eq(refundRecords.status, "succeeded"),
        ),
      ),
  ]);
  const refundedOf = new Map<string, number>();
  for (const refund of refundRows) {
    refundedOf.set(
      refund.orderId,
      (refundedOf.get(refund.orderId) ?? 0) + refund.amountMinor,
    );
  }
  let entries = clubEntered.length;
  let collectedMinor = clubMinor;
  let refundedMinor = 0;
  for (const order of orderRows) {
    if (order.status !== "paid" && order.status !== "partially-refunded")
      continue;
    const paid = order.subtotalMinor ?? 0;
    const refunded = Math.min(refundedOf.get(order.id) ?? 0, paid);
    collectedMinor += paid;
    refundedMinor += refunded;
    if (paid - refunded > 0) entries += 1;
  }
  return {
    entries,
    collectedMinor,
    refundedMinor,
    basisMinor: collectedMinor - refundedMinor,
  };
}

type ConfigRow = typeof livePrizeConfigs.$inferSelect;

interface Pool {
  readonly mode: PrizeMode;
  readonly poolMinor: number;
  /**
   * `set`: fixed amounts. `projected`: a share of the fees collected so far,
   * until registration closes. `fixed`: registration closed, the pool no
   * longer moves.
   */
  readonly basis: "set" | "projected" | "fixed";
  readonly entries?: number;
  readonly fees?: FeeBasis;
}

async function poolOf(config: ConfigRow, database: LiveReader): Promise<Pool> {
  const mode = config.mode as PrizeMode;
  if (mode === "none") return { mode, poolMinor: 0, basis: "set" };
  if (mode === "fixed") {
    return {
      mode,
      poolMinor: fixedPrizePoolMinor(config.places as PrizePlace[]),
      basis: "set",
    };
  }
  const fees = await divisionFeeBasis(config.divisionId, database);
  if (config.fixedPoolMinor !== null && config.fixedAt) {
    return {
      mode,
      poolMinor: config.fixedPoolMinor,
      basis: "fixed",
      entries: config.fixedEntries ?? fees.entries,
      fees,
    };
  }
  return {
    mode,
    poolMinor: percentPrizePoolMinor(fees.basisMinor, config.poolShareBps ?? 0),
    basis: "projected",
    entries: fees.entries,
    fees,
  };
}

/**
 * Registration has closed: a percentage pool stops moving. One guarded
 * write per division, the first time it is seen closed.
 */
async function fixPools(
  sessionId: string,
  now: Date,
  database: LiveReader = getDatabase(),
  force = false,
): Promise<void> {
  const open = await database
    .select()
    .from(livePrizeConfigs)
    .where(
      and(
        eq(livePrizeConfigs.sessionId, sessionId),
        eq(livePrizeConfigs.mode, "percent_of_fees"),
        isNull(livePrizeConfigs.fixedAt),
      ),
    );
  if (open.length === 0) return;
  if (!force) {
    const [row] = await database
      .select({
        startsAt: sessions.startsAt,
        status: sessions.status,
        settings: eventBlueprints.registrationSettings,
      })
      .from(sessions)
      .leftJoin(eventBlueprints, eq(eventBlueprints.sessionId, sessions.id))
      .where(eq(sessions.id, sessionId))
      .limit(1);
    if (!row) return;
    const closed =
      now >= registrationClosesAt(row.settings, row.startsAt) ||
      row.status === "live" ||
      row.status === "weather-hold" ||
      row.status === "completed";
    if (!closed) return;
  }
  for (const config of open) {
    const fees = await divisionFeeBasis(config.divisionId, database);
    await database
      .update(livePrizeConfigs)
      .set({
        fixedPoolMinor: percentPrizePoolMinor(
          fees.basisMinor,
          config.poolShareBps ?? 0,
        ),
        fixedEntries: fees.entries,
        fixedAt: now,
        updatedAt: now,
      })
      .where(
        and(
          eq(livePrizeConfigs.divisionId, config.divisionId),
          isNull(livePrizeConfigs.fixedAt),
        ),
      );
  }
}

function tableOf(config: ConfigRow, pool: Pool) {
  const places = config.places as PrizePlace[];
  const rows = prizeTable({
    mode: pool.mode,
    places,
    poolMinor: pool.poolMinor,
  });
  return rows.map((row, index) => ({
    from: row.from,
    to: row.to,
    /** What one team finishing in this row gets. */
    amountMinor: row.perTeamMinor,
    ...(pool.mode === "percent_of_fees"
      ? { shareBps: places[index]?.shareBps ?? 0 }
      : {}),
  }));
}

async function describeDivision(
  config: ConfigRow | undefined,
  division: { id: string; name: string; currency: string },
  database: LiveReader,
) {
  if (!config || config.mode === "none") {
    return {
      divisionId: division.id,
      name: division.name,
      mode: "none" as const,
      currency: division.currency,
      poolMinor: 0,
      table: [],
    };
  }
  const pool = await poolOf(config, database);
  return {
    divisionId: division.id,
    name: division.name,
    mode: pool.mode,
    currency: config.currency,
    poolMinor: pool.poolMinor,
    ...(pool.mode === "percent_of_fees"
      ? {
          poolShareBps: config.poolShareBps ?? 0,
          /** "Projected at N entries" until registration closes, then fixed. */
          basis: pool.basis as "projected" | "fixed",
          entries: pool.entries ?? 0,
          ...(config.fixedAt ? { fixedAt: config.fixedAt.toISOString() } : {}),
        }
      : {}),
    table: tableOf(config, pool),
    pool,
  };
}

async function describeEvent(
  sessionId: string,
  database: LiveReader,
  now: Date,
) {
  await fixPools(sessionId, now, database);
  const [divisionRows, configs] = await Promise.all([
    database
      .select({
        id: divisions.id,
        name: divisions.name,
        currency: divisions.currency,
        settings: divisions.settings,
        entryFeeMinor: divisions.entryFeeMinor,
      })
      .from(divisions)
      .where(eq(divisions.sessionId, sessionId)),
    database
      .select()
      .from(livePrizeConfigs)
      .where(eq(livePrizeConfigs.sessionId, sessionId)),
  ]);
  const configOf = new Map(configs.map((row) => [row.divisionId, row]));
  const described = await Promise.all(
    divisionRows
      .sort((left, right) => left.name.localeCompare(right.name))
      .map((division) =>
        describeDivision(configOf.get(division.id), division, database),
      ),
  );
  const withPrize = described.filter((entry) => entry.mode !== "none");
  const currencies = [...new Set(withPrize.map((entry) => entry.currency))];
  return {
    divisions: described,
    divisionRows,
    /** The event's total prize pool, when every prize division shares a currency. */
    total:
      currencies.length === 1
        ? {
            poolMinor: withPrize.reduce(
              (sum, entry) => sum + entry.poolMinor,
              0,
            ),
            currency: currencies[0]!,
            /** True while any division's pool is still a projection. */
            projected: withPrize.some(
              (entry) => "basis" in entry && entry.basis === "projected",
            ),
          }
        : undefined,
  };
}

const publicShape = (entry: Awaited<ReturnType<typeof describeDivision>>) => {
  const rest: typeof entry & { pool?: Pool } = { ...entry };
  delete rest.pool;
  return rest as Omit<typeof rest, "pool">;
};

/**
 * Public: each division's prize table and the event's total prize pool.
 * Numbers the club chose to publish. No fee total is in this answer.
 */
export async function loadPublicPrizes(input: {
  readonly slug: string;
  readonly now: Date;
}) {
  const database = getDatabase();
  const found = await findLiveSession({ slug: input.slug }, database);
  if (!found || !PUBLIC_STATUSES.has(found.session.status)) {
    throw new LiveError("NOT_FOUND", "This event was not found.");
  }
  const described = await describeEvent(found.session.id, database, input.now);
  return {
    divisions: described.divisions
      .filter((entry) => entry.mode !== "none")
      .map(publicShape),
    ...(described.total ? { total: described.total } : {}),
  };
}

async function juniorMembers(
  divisionId: string,
  database: LiveReader,
): Promise<boolean> {
  const [minor] = await database
    .select({ id: people.id })
    .from(teams)
    .innerJoin(teamMembers, eq(teamMembers.teamId, teams.id))
    .innerJoin(people, eq(people.id, teamMembers.personId))
    .where(and(eq(teams.divisionId, divisionId), eq(people.isMinor, true)))
    .limit(1);
  return Boolean(minor);
}

/**
 * Why a division cannot have prize money, or undefined when it can. Decided
 * on the server: an age cap or a junior flag on the division, a junior
 * entered in it, or an event flagged as a juniors event.
 */
async function juniorRefusal(
  division: { id: string; settings: Record<string, unknown> },
  eventSettings: Record<string, unknown> | null | undefined,
  database: LiveReader,
): Promise<string | undefined> {
  if (juniorEvent(eventSettings))
    return "Prize money is not available at a juniors event.";
  if (juniorBySettings(division.settings))
    return "Prize money is for adult divisions only: this division has an age cap or is a junior division.";
  if (await juniorMembers(division.id, database))
    return "Prize money is for adult divisions only: a junior is entered in this division.";
  return undefined;
}

/**
 * Staff: the same table and pool, plus whether each division may have prize
 * money. The fee totals behind a percentage pool, and the awards, reach
 * `payments:read` only: for anyone else those fields are absent.
 */
export async function loadOperatorPrizes(input: {
  readonly actor: ApiActor;
  readonly organizationId: string;
  readonly sessionId: string;
  readonly now: Date;
}) {
  await ownedEvent(input.organizationId, input.sessionId);
  const database = getDatabase();
  const money = moneyVisibilityFor(input.actor).amounts;
  const described = await describeEvent(input.sessionId, database, input.now);
  const [[blueprint], [state], awardRows] = await Promise.all([
    database
      .select({ settings: eventBlueprints.registrationSettings })
      .from(eventBlueprints)
      .where(eq(eventBlueprints.sessionId, input.sessionId))
      .limit(1),
    database
      .select({
        version: liveEventState.resultsVersion,
        confirmedAt: liveEventState.resultsConfirmedAt,
      })
      .from(liveEventState)
      .where(eq(liveEventState.sessionId, input.sessionId))
      .limit(1),
    money
      ? database
          .select()
          .from(livePrizeAwards)
          .where(eq(livePrizeAwards.sessionId, input.sessionId))
          .orderBy(desc(livePrizeAwards.resultsVersion), livePrizeAwards.place)
      : Promise.resolve([]),
  ]);
  const event = awardRows.length
    ? await loadLiveEvent({ sessionId: input.sessionId }, "operator")
    : undefined;
  const personIds = [
    ...new Set(
      awardRows.flatMap((row) => [
        ...row.split.map((share) => share.personId),
        ...(row.markedPaidByPersonId ? [row.markedPaidByPersonId] : []),
      ]),
    ),
  ];
  const names = personIds.length
    ? await database
        .select({ id: people.id, name: people.displayName })
        .from(people)
        .where(inArray(people.id, personIds))
    : [];
  const nameOf = new Map(names.map((row) => [row.id, row.name]));
  const teamOf = (teamId: string) => {
    for (const division of event?.divisions ?? []) {
      const team = division.teams.find((candidate) => candidate.id === teamId);
      if (team && event) return teamRefOf(event, team, "staff");
    }
    return undefined;
  };
  const divisions_ = await Promise.all(
    described.divisions.map(async (entry) => {
      const row = described.divisionRows.find(
        (candidate) => candidate.id === entry.divisionId,
      )!;
      const refusal = await juniorRefusal(row, blueprint?.settings, database);
      const { pool, ...shape } = entry as typeof entry & { pool?: Pool };
      return {
        ...shape,
        allowed: !refusal,
        ...(refusal ? { refusal } : {}),
        // The club's own money: who paid what in total. `payments:read`.
        ...(money && pool?.fees
          ? {
              fees: {
                entries: pool.fees.entries,
                collectedMinor: pool.fees.collectedMinor,
                refundedMinor: pool.fees.refundedMinor,
                basisMinor: pool.fees.basisMinor,
              },
            }
          : {}),
      };
    }),
  );
  return {
    divisions: divisions_,
    ...(described.total ? { total: described.total } : {}),
    resultsVersion: state?.version ?? 0,
    resultsConfirmed: Boolean(state?.confirmedAt),
    ...(money
      ? {
          awards: awardRows.flatMap((row) => {
            const team = teamOf(row.teamId);
            return team
              ? [
                  {
                    id: row.id,
                    divisionId: row.divisionId,
                    resultsVersion: row.resultsVersion,
                    team,
                    place: row.place,
                    amountMinor: row.amountMinor,
                    currency: row.currency,
                    split: row.split.map((share) => ({
                      personId: share.personId,
                      name: nameOf.get(share.personId) ?? "Player",
                      amountMinor: share.amountMinor,
                    })),
                    splitEdited: row.splitEdited,
                    status: row.status as "owed" | "marked_paid" | "void",
                    ...(prizeAwardOnHold(row, state) ? { onHold: true } : {}),
                    ...(row.markedPaidAt
                      ? {
                          markedPaid: {
                            at: row.markedPaidAt.toISOString(),
                            ...(row.markedPaidByPersonId &&
                            nameOf.get(row.markedPaidByPersonId)
                              ? { by: nameOf.get(row.markedPaidByPersonId)! }
                              : {}),
                            ...(row.paidHow ? { how: row.paidHow } : {}),
                          },
                        }
                      : {}),
                    paidBeforeCorrection: row.paidBeforeCorrection,
                  },
                ]
              : [];
          }),
        }
      : {}),
    payout: PRIZE_PAYOUT_SEAM,
  };
}

/** Set or remove a division's prize money. Refused for a junior division. */
export async function setDivisionPrizes(
  input: LiveWriteContext & {
    readonly divisionId: string;
    readonly prize:
      | { readonly mode: "none" }
      | { readonly mode: "fixed"; readonly places: readonly PrizePlace[] }
      | {
          readonly mode: "percent_of_fees";
          readonly poolShareBps: number;
          readonly places: readonly PrizePlace[];
        };
  },
) {
  const owned = await ownedDivision(input.organizationId, input.divisionId);
  const database = getDatabase();
  const [[blueprint], [state], [current]] = await Promise.all([
    database
      .select({ settings: eventBlueprints.registrationSettings })
      .from(eventBlueprints)
      .where(eq(eventBlueprints.sessionId, owned.session.id))
      .limit(1),
    database
      .select({ confirmedAt: liveEventState.resultsConfirmedAt })
      .from(liveEventState)
      .where(eq(liveEventState.sessionId, owned.session.id))
      .limit(1),
    database
      .select()
      .from(livePrizeConfigs)
      .where(eq(livePrizeConfigs.divisionId, input.divisionId))
      .limit(1),
  ]);
  if (input.prize.mode !== "none") {
    const refusal = await juniorRefusal(
      owned.division,
      blueprint?.settings,
      database,
    );
    if (refusal) throw new LiveError("FORBIDDEN", refusal);
    const problems = prizeTableProblems({
      mode: input.prize.mode,
      places: input.prize.places,
      ...(input.prize.mode === "percent_of_fees"
        ? { poolShareBps: input.prize.poolShareBps }
        : {}),
    });
    if (problems.length > 0)
      throw new LiveError("BAD_REQUEST", problems.join(" "));
  }
  if (state?.confirmedAt) {
    throw new LiveError(
      "PRECONDITION_FAILED",
      "This event's results are confirmed. Reopen the results before changing prize money.",
    );
  }
  const places =
    input.prize.mode === "none"
      ? []
      : input.prize.places.map((place) => ({
          from: place.from,
          to: place.to,
          ...(input.prize.mode === "fixed"
            ? { amountMinor: place.amountMinor ?? 0 }
            : { shareBps: place.shareBps ?? 0 }),
        }));
  const next = {
    mode: input.prize.mode,
    poolShareBps:
      input.prize.mode === "percent_of_fees" ? input.prize.poolShareBps : null,
    places,
  };
  const same =
    current &&
    current.mode === next.mode &&
    current.poolShareBps === next.poolShareBps &&
    stableHash(current.places) === stableHash(next.places);
  if (!same && (current || next.mode !== "none")) {
    await getTransactionalDatabase().transaction(async (transaction) => {
      const tx: LiveTx = transaction;
      await tx
        .insert(livePrizeConfigs)
        .values({
          divisionId: input.divisionId,
          organizationId: input.organizationId,
          sessionId: owned.session.id,
          currency: owned.division.currency,
          ...next,
          updatedByPersonId: input.actorPersonId,
          createdAt: input.now,
          updatedAt: input.now,
        })
        .onConflictDoUpdate({
          target: livePrizeConfigs.divisionId,
          set: {
            ...next,
            currency: owned.division.currency,
            // A changed rule is worked out afresh.
            fixedPoolMinor: null,
            fixedEntries: null,
            fixedAt: null,
            version: (current?.version ?? 0) + 1,
            updatedByPersonId: input.actorPersonId,
            updatedAt: input.now,
          },
        });
      await audit(tx, input, {
        action: "division.prize_money_changed",
        entityType: "division",
        entityId: input.divisionId,
        ...(current
          ? {
              before: {
                mode: current.mode,
                poolShareBps: current.poolShareBps,
                places: current.places,
              },
            }
          : {}),
        after: next,
        reason:
          next.mode === "none"
            ? "A person removed this division's prize money."
            : "A person set this division's prize money.",
      });
    });
  }
  const [config] = await database
    .select()
    .from(livePrizeConfigs)
    .where(eq(livePrizeConfigs.divisionId, input.divisionId))
    .limit(1);
  await fixPools(owned.session.id, input.now, database);
  const [fresh] = config
    ? await database
        .select()
        .from(livePrizeConfigs)
        .where(eq(livePrizeConfigs.divisionId, input.divisionId))
        .limit(1)
    : [undefined];
  return publicShape(
    await describeDivision(
      fresh,
      {
        id: owned.division.id,
        name: owned.division.name,
        currency: owned.division.currency,
      },
      database,
    ),
  );
}

/**
 * After results are confirmed: one award per placing that wins money, split
 * equally between the team's players (largest remainder). Awards of an
 * earlier confirmation are voided; one that was already marked paid and no
 * longer matches is flagged for a person to settle. Called inside
 * `confirmResults`' transaction. **Records only: no money moves.**
 */
export async function writePrizeAwards(
  transaction: LiveTx,
  context: LiveWriteContext,
  input: {
    readonly sessionId: string;
    readonly version: number;
    readonly divisions: readonly {
      readonly rd: ResolvedDivision;
      readonly placings: readonly { teamId: string; place: number }[];
    }[];
  },
): Promise<{ written: number; flagged: number }> {
  const database = transaction as unknown as LiveReader;
  // A percentage pool is final once results are confirmed.
  await fixPools(input.sessionId, context.now, database, true);
  const configs = await database
    .select()
    .from(livePrizeConfigs)
    .where(
      and(
        eq(livePrizeConfigs.sessionId, input.sessionId),
        ne(livePrizeConfigs.mode, "none"),
      ),
    );
  const earlier = await database
    .select()
    .from(livePrizeAwards)
    .where(
      and(
        eq(livePrizeAwards.sessionId, input.sessionId),
        ne(livePrizeAwards.status, "void"),
      ),
    );
  let written = 0;
  let flagged = 0;
  const kept = new Set<string>();
  for (const config of configs) {
    const division = input.divisions.find(
      (entry) => entry.rd.division.id === config.divisionId,
    );
    // No prize money for a division with a junior in it, whatever was set.
    if (!division || division.rd.division.junior) continue;
    const pool = await poolOf(config, database);
    const awards = prizeAwards({
      table: prizeTable({
        mode: pool.mode,
        places: config.places as PrizePlace[],
        poolMinor: pool.poolMinor,
      }),
      placings: division.placings,
    });
    for (const award of awards) {
      const members = [
        ...(division.rd.teams.get(award.teamId)?.memberIds ?? []),
      ].sort();
      const shares = allocateLargestRemainder(
        award.amountMinor,
        members.map(() => 1),
      );
      const split = members.map((personId, index) => ({
        personId,
        amountMinor: shares[index] ?? 0,
      }));
      const before = earlier.find(
        (row) =>
          row.divisionId === config.divisionId && row.teamId === award.teamId,
      );
      // The same team, place and amount as before: the award carries over,
      // with its paid mark and any split the club edited.
      const unchanged =
        before &&
        before.place === award.place &&
        before.amountMinor === award.amountMinor;
      if (before) kept.add(before.id);
      const changedAfterPaid = Boolean(
        before && !unchanged && before.status === "marked_paid",
      );
      if (changedAfterPaid) flagged += 1;
      await transaction.insert(livePrizeAwards).values({
        organizationId: context.organizationId,
        sessionId: input.sessionId,
        divisionId: config.divisionId,
        resultsVersion: input.version,
        teamId: award.teamId,
        place: award.place,
        amountMinor: award.amountMinor,
        currency: config.currency,
        split: unchanged && before.splitEdited ? before.split : split,
        splitEdited: Boolean(unchanged && before.splitEdited),
        status: before?.status === "marked_paid" ? "marked_paid" : "owed",
        markedPaidByPersonId: before?.markedPaidByPersonId ?? null,
        markedPaidAt: before?.markedPaidAt ?? null,
        paidHow: before?.paidHow ?? null,
        paidBeforeCorrection: changedAfterPaid,
        createdAt: context.now,
        updatedAt: context.now,
      });
      written += 1;
    }
  }
  // Awards of the earlier confirmation no longer stand.
  for (const row of earlier) {
    const gone = !kept.has(row.id);
    // Paid to a team that is owed nothing now: a person has to settle it.
    if (gone && row.status === "marked_paid") {
      flagged += 1;
      await transaction
        .update(livePrizeAwards)
        .set({ paidBeforeCorrection: true, updatedAt: context.now })
        .where(eq(livePrizeAwards.id, row.id));
      continue;
    }
    await transaction
      .update(livePrizeAwards)
      .set({ status: "void", updatedAt: context.now })
      .where(eq(livePrizeAwards.id, row.id));
  }
  return { written, flagged };
}

async function ownedAward(organizationId: string, awardId: string) {
  const [row] = await getDatabase()
    .select()
    .from(livePrizeAwards)
    .where(eq(livePrizeAwards.id, awardId))
    .limit(1);
  if (!row || row.organizationId !== organizationId) {
    throw new LiveError("NOT_FOUND", "This prize award was not found.");
  }
  return row;
}

/**
 * A person records that an award was paid, and how ("cash at the event"),
 * or takes that mark back. A record: nothing is paid by this.
 */
export async function markPrizeAward(
  input: LiveWriteContext & {
    readonly awardId: string;
    readonly paid: boolean;
    readonly how?: string;
  },
) {
  await ownedAward(input.organizationId, input.awardId);
  return getTransactionalDatabase().transaction(async (transaction) => {
    const tx: LiveTx = transaction;
    const [award] = await tx
      .select()
      .from(livePrizeAwards)
      .where(eq(livePrizeAwards.id, input.awardId))
      .limit(1);
    if (!award) {
      throw new LiveError("NOT_FOUND", "This prize award was not found.");
    }
    // The same lock `reopenResults` and `confirmResults` take: a reopen
    // cannot slip between this check and the write.
    await tx.execute(
      sql`select id from sessions where id = ${award.sessionId}::uuid for update`,
    );
    const [current] = await tx
      .select()
      .from(livePrizeAwards)
      .where(eq(livePrizeAwards.id, input.awardId))
      .limit(1);
    if (!current || current.status === "void") {
      throw new LiveError(
        "CONFLICT",
        "This award no longer stands: the results were confirmed again since.",
      );
    }
    const next = input.paid ? "marked_paid" : "owed";
    if (current.status === next) {
      return { awardId: input.awardId, status: next as "owed" | "marked_paid" };
    }
    if (input.paid) {
      // Reopened results put the standing awards on hold (FINDINGS F18,
      // Event.tla `FixReopenFreezesAwards`): only an award of the current,
      // confirmed results can be marked paid.
      const [state] = await tx
        .select({
          version: liveEventState.resultsVersion,
          confirmedAt: liveEventState.resultsConfirmedAt,
        })
        .from(liveEventState)
        .where(eq(liveEventState.sessionId, current.sessionId))
        .limit(1);
      if (prizeAwardOnHold(current, state)) {
        throw new LiveError("CONFLICT", PRIZE_ON_HOLD_WORDS);
      }
    }
    await tx
      .update(livePrizeAwards)
      .set({
        status: next,
        markedPaidByPersonId: input.paid ? (input.actorPersonId ?? null) : null,
        markedPaidAt: input.paid ? input.now : null,
        paidHow: input.paid ? (input.how ?? null) : null,
        updatedAt: input.now,
      })
      .where(eq(livePrizeAwards.id, input.awardId));
    await audit(tx, input, {
      action: input.paid
        ? "prize_award.marked_paid"
        : "prize_award.marked_owed",
      entityType: "prize-award",
      entityId: input.awardId,
      before: { status: current.status },
      after: { status: next },
      reason: input.paid
        ? "A person recorded that this prize was paid. Duna moved no money."
        : "A person took back the paid mark on this prize.",
    });
    return { awardId: input.awardId, status: next as "owed" | "marked_paid" };
  });
}

const PRIZE_ON_HOLD_WORDS =
  "This award is on hold: the results were reopened. Confirm the results again before marking it paid.";

/**
 * An owed award is on hold while its results are not the current, confirmed
 * ones: the results were reopened, or confirmed again since. Derived, not
 * stored, so a reopen writes nothing to the awards and a re-confirmation
 * voids or carries them over as before.
 */
export function prizeAwardOnHold(
  award: { readonly status: string; readonly resultsVersion: number },
  state:
    { readonly version: number; readonly confirmedAt: Date | null } | undefined,
): boolean {
  return (
    award.status === "owed" &&
    (!state?.confirmedAt || award.resultsVersion !== state.version)
  );
}

/** The club edits how an award is split between the team's players. */
export async function editPrizeSplit(
  input: LiveWriteContext & {
    readonly awardId: string;
    readonly split: readonly { personId: string; amountMinor: number }[];
  },
) {
  const award = await ownedAward(input.organizationId, input.awardId);
  if (award.status !== "owed") {
    throw new LiveError(
      "CONFLICT",
      award.status === "void"
        ? "This award no longer stands."
        : "This award is marked paid. Take that mark back before changing the split.",
    );
  }
  const members = await getDatabase()
    .select({ personId: teamMembers.personId })
    .from(teamMembers)
    .where(eq(teamMembers.teamId, award.teamId));
  const allowed = new Set(members.map((row) => row.personId));
  const ids = input.split.map((share) => share.personId);
  if (
    new Set(ids).size !== ids.length ||
    ids.some((id) => !allowed.has(id)) ||
    input.split.some(
      (share) =>
        !Number.isSafeInteger(share.amountMinor) || share.amountMinor < 0,
    )
  ) {
    throw new LiveError(
      "BAD_REQUEST",
      "Split the award between this team's players, each with an amount of zero or more.",
    );
  }
  const total = input.split.reduce((sum, share) => sum + share.amountMinor, 0);
  if (total !== award.amountMinor) {
    throw new LiveError(
      "BAD_REQUEST",
      "The players' amounts must add up to the award exactly.",
    );
  }
  const split = [...input.split].sort((left, right) =>
    left.personId.localeCompare(right.personId),
  );
  if (stableHash(split) !== stableHash(award.split)) {
    await getTransactionalDatabase().transaction(async (transaction) => {
      const tx: LiveTx = transaction;
      await tx
        .update(livePrizeAwards)
        .set({ split, splitEdited: true, updatedAt: input.now })
        .where(eq(livePrizeAwards.id, input.awardId));
      await audit(tx, input, {
        action: "prize_award.split_changed",
        entityType: "prize-award",
        entityId: input.awardId,
        before: award.split,
        after: split,
        reason: "A person changed how this prize is split between the players.",
      });
    });
  }
  return { awardId: input.awardId, split };
}
