/**
 * The rules for moving a player between two teams of a division, with no
 * database in them (docs/product/team-board.md; model: TeamMoves.tla).
 *
 * What a move never does: change what anyone paid, charge or refund
 * anything, or tell anyone. A player's own payment travels with them. A team
 * paid as one by its captain keeps that payment; a player who leaves it is
 * still covered, and one who joins it must be in the same state.
 */

export interface RosterSlot {
  readonly personId?: string;
  readonly inviteTarget?: string;
  readonly displayName?: string;
  readonly status: "selected" | "invited" | "claimed";
  readonly deliveryChannel?: "email" | "sms" | "in-app";
  readonly deliveryStatus?: "queued" | "sent" | "failed";
  readonly providerMessageId?: string;
  readonly paidAt?: string;
  readonly orderId?: string;
}

/** A registration a teammate holds of their own (they paid for themselves). */
export interface OwnRegistration {
  readonly id: string;
  /** In this division, active, and not already the registration of a team. */
  readonly usable: boolean;
}

export interface BoardTeam {
  readonly entryId: string;
  /** What to call the team in a refusal. */
  readonly name: string;
  readonly paymentMode: "self" | "team";
  readonly expectedTeamSize: number;
  readonly status: "assembling" | "ready" | "confirmed";
  readonly registrationId: string;
  readonly registrationStatus:
    "pending" | "confirmed" | "waitlisted" | "checked-in";
  readonly registrationOrderId?: string;
  readonly captainId: string;
  readonly captainName: string;
  readonly captainPaid: boolean;
  readonly roster: readonly RosterSlot[];
  readonly positions: Readonly<Record<string, string>>;
}

export interface MoveRequest {
  readonly personId: string;
  /** Drop on a player: the two change places. */
  readonly swapWithPersonId?: string;
  /** Who should captain each team afterwards (an undo puts them back). */
  readonly fromCaptainId?: string;
  readonly toCaptainId?: string;
}

/** What the registration row of a team must become. */
export interface CaptainChange {
  /** The registration the team stands on now. */
  readonly registrationId: string;
  /** Set when the row itself is given to the new captain. */
  readonly rewritePersonId?: string;
  /** The order on the row; undefined: none. */
  readonly orderId?: string;
  /**
   * How the row says whether the new captain has paid: by its order, or in
   * words when there is no paid order. Undefined for a team paid as one: its
   * payment stays as it is.
   */
  readonly payment?: "order" | "complimentary" | "to-be-paid";
}

export interface TeamAfter {
  readonly entryId: string;
  readonly captainId: string;
  readonly captainName: string;
  readonly registrationId: string;
  readonly registrationOrderId?: string;
  readonly captainPaid: boolean;
  /** In the order they must be written; almost always none or one. */
  readonly captainChanges: readonly CaptainChange[];
  readonly roster: readonly RosterSlot[];
  readonly positions: Readonly<Record<string, string>>;
  readonly status: "assembling" | "ready" | "confirmed";
  readonly fullyPaid: boolean;
}

export type MoveRefusal =
  | "SAME_TEAM"
  | "MOVED_MEANWHILE"
  | "ALREADY_THERE"
  | "TEAM_FULL"
  | "ONLY_PLAYER"
  | "NO_CAPTAIN"
  | "PAYMENT_DIFFERS";

export class RosterMoveRefused extends Error {
  constructor(
    readonly refusal: MoveRefusal,
    message: string,
  ) {
    super(message);
    this.name = "RosterMoveRefused";
  }
}

/** Pairs and singles are exact; bigger teams may carry substitutes, up to 6. */
export function rosterLimit(teamSize: number): number {
  return teamSize <= 2 ? teamSize : 6;
}

const nameOf = (team: BoardTeam, personId: string): string =>
  personId === team.captainId
    ? team.captainName
    : (team.roster.find((slot) => slot.personId === personId)?.displayName ??
      "This player");

const on = (team: BoardTeam, personId: string): boolean =>
  team.captainId === personId ||
  team.roster.some((slot) => slot.personId === personId);

const paidOn = (team: BoardTeam, slot: RosterSlot): boolean =>
  team.paymentMode === "team" ? team.captainPaid : Boolean(slot.paidAt);

/**
 * Gives a team another captain from its own roster. The old captain takes a
 * place on the roster with their own payment; the new one's payment becomes
 * the registration's.
 */
export function handOver(
  team: BoardTeam,
  successorId: string,
  registrations: ReadonlyMap<string, OwnRegistration>,
  now: Date,
): { readonly team: BoardTeam; readonly change?: CaptainChange } {
  if (team.captainId === successorId) return { team };
  const successor = team.roster.find((slot) => slot.personId === successorId);
  if (!successor || !canCaptain(team, successor, registrations)) {
    throw new RosterMoveRefused(
      "NO_CAPTAIN",
      `${nameOf(team, successorId)} can't captain ${team.name}.`,
    );
  }
  const own = registrations.get(successorId);
  const successorPaid = paidOn(team, successor);
  const teamPays = team.paymentMode === "team";
  // A teammate who paid for themselves already has a registration: the team
  // stands on that one, and the old captain keeps theirs.
  const adopts = Boolean(own?.usable);
  const outgoing: RosterSlot = {
    personId: team.captainId,
    displayName: team.captainName,
    status: "claimed",
    ...(team.captainPaid ? { paidAt: now.toISOString() } : {}),
    ...(!teamPays && team.registrationOrderId
      ? { orderId: team.registrationOrderId }
      : {}),
  };
  const nextOrderId = teamPays ? team.registrationOrderId : successor.orderId;
  return {
    team: {
      ...team,
      captainId: successorId,
      captainName: successor.displayName ?? "Player",
      captainPaid: successorPaid,
      registrationId: adopts ? own!.id : team.registrationId,
      registrationOrderId: nextOrderId,
      roster: [
        outgoing,
        ...team.roster.filter((slot) => slot.personId !== successorId),
      ],
    },
    change: {
      registrationId: adopts ? own!.id : team.registrationId,
      ...(adopts ? {} : { rewritePersonId: successorId }),
      orderId: nextOrderId,
      ...(teamPays
        ? {}
        : {
            payment: !successorPaid
              ? ("to-be-paid" as const)
              : nextOrderId
                ? ("order" as const)
                : ("complimentary" as const),
          }),
    },
  };
}

function canCaptain(
  team: BoardTeam,
  slot: RosterSlot,
  registrations: ReadonlyMap<string, OwnRegistration>,
): boolean {
  if (!slot.personId || slot.status !== "claimed") return false;
  const own = registrations.get(slot.personId);
  if (own) return own.usable && team.paymentMode === "self";
  // A pending registration must keep an order (registration_pending_hold_required).
  return (
    team.registrationStatus !== "pending" ||
    team.paymentMode === "team" ||
    Boolean(slot.orderId)
  );
}

/** Takes a player off a team, handing the captaincy over first if needed. */
function release(
  team: BoardTeam,
  personId: string,
  preferredCaptainId: string | undefined,
  registrations: ReadonlyMap<string, OwnRegistration>,
  now: Date,
): {
  readonly team: BoardTeam;
  readonly slot: RosterSlot;
  readonly position?: string;
  readonly change?: CaptainChange;
} {
  let current = team;
  let change: CaptainChange | undefined;
  if (team.captainId === personId) {
    if (!team.roster.some((slot) => slot.personId)) {
      throw new RosterMoveRefused(
        "ONLY_PLAYER",
        `${team.captainName} is the only player on ${team.name}. Move someone in first, or withdraw the team.`,
      );
    }
    const successor =
      team.roster.find(
        (slot) =>
          slot.personId === preferredCaptainId &&
          canCaptain(team, slot, registrations),
      ) ?? team.roster.find((slot) => canCaptain(team, slot, registrations));
    if (!successor) {
      throw new RosterMoveRefused(
        "NO_CAPTAIN",
        `${team.captainName} captains ${team.name}, and nobody else on it can take over yet. Move another player instead.`,
      );
    }
    const handed = handOver(team, successor.personId!, registrations, now);
    current = handed.team;
    change = handed.change;
  }
  const slot = current.roster.find((entry) => entry.personId === personId)!;
  const paid = paidOn(team, slot);
  const { orderId, paidAt, ...rest } = slot;
  // The one payment for a whole team stays with that team.
  const ownOrder =
    orderId !== current.registrationOrderId ? orderId : undefined;
  const { [personId]: position, ...positions } = current.positions;
  return {
    team: {
      ...current,
      roster: current.roster.filter((entry) => entry.personId !== personId),
      positions,
    },
    slot: {
      ...rest,
      ...(ownOrder ? { orderId: ownOrder } : {}),
      ...(paid ? { paidAt: paidAt ?? now.toISOString() } : {}),
    },
    position,
    change,
  };
}

function receive(
  team: BoardTeam,
  slot: RosterSlot,
  position: string | undefined,
  free: boolean,
): BoardTeam {
  if (
    !free &&
    team.paymentMode === "team" &&
    Boolean(slot.paidAt) !== team.captainPaid
  ) {
    const name = slot.displayName ?? "This player";
    throw new RosterMoveRefused(
      "PAYMENT_DIFFERS",
      team.captainPaid
        ? `${team.name} is paid for as one team, and ${name} hasn't paid. Settle ${name}'s entry first.`
        : `${name} has paid, and ${team.name} hasn't paid for its team yet. Settle ${team.name}'s entry first.`,
    );
  }
  return {
    ...team,
    roster: [...team.roster, slot],
    positions: position
      ? { ...team.positions, [slot.personId!]: position }
      : team.positions,
  };
}

function settle(
  team: BoardTeam,
  changes: readonly (CaptainChange | undefined)[],
): TeamAfter {
  const claimed =
    1 + team.roster.filter((slot) => slot.status === "claimed").length;
  const paid =
    team.paymentMode === "team" && team.captainPaid
      ? team.expectedTeamSize
      : (team.captainPaid ? 1 : 0) +
        team.roster.filter((slot) => slot.paidAt).length;
  // Only ever upwards: a team left short by the organizer keeps its place,
  // and the deadline sweep (assembling teams only) never withdraws it.
  const fullyPaid = paid >= team.expectedTeamSize;
  const complete = claimed >= team.expectedTeamSize && fullyPaid;
  return {
    entryId: team.entryId,
    captainId: team.captainId,
    captainName: team.captainName,
    captainPaid: team.captainPaid,
    registrationId: team.registrationId,
    registrationOrderId: team.registrationOrderId,
    captainChanges: changes.filter((change) => change !== undefined),
    roster: team.roster,
    positions: team.positions,
    fullyPaid,
    status: team.status === "assembling" && complete ? "ready" : team.status,
  };
}

export function planMove(input: {
  readonly from: BoardTeam;
  readonly to: BoardTeam;
  readonly request: MoveRequest;
  readonly registrations: ReadonlyMap<string, OwnRegistration>;
  /** The division costs nothing: no payment to compare. */
  readonly free: boolean;
  readonly now: Date;
}): { readonly from: TeamAfter; readonly to: TeamAfter } {
  const { request, registrations, free, now } = input;
  if (input.from.entryId === input.to.entryId) {
    throw new RosterMoveRefused(
      "SAME_TEAM",
      "That player is already on this team.",
    );
  }
  if (
    !on(input.from, request.personId) ||
    (request.swapWithPersonId && !on(input.to, request.swapWithPersonId))
  ) {
    throw new RosterMoveRefused(
      "MOVED_MEANWHILE",
      "The teams changed while you were looking. Refresh to see them as they are now.",
    );
  }
  if (
    on(input.to, request.personId) ||
    (request.swapWithPersonId && on(input.from, request.swapWithPersonId))
  ) {
    throw new RosterMoveRefused(
      "ALREADY_THERE",
      `${nameOf(input.from, request.personId)} is already on ${input.to.name}.`,
    );
  }
  let from = input.from;
  let to = input.to;
  const fromChanges: (CaptainChange | undefined)[] = [];
  const toChanges: (CaptainChange | undefined)[] = [];

  if (request.swapWithPersonId) {
    // Both leave first, so a full team never counts as over its limit.
    const out = release(
      from,
      request.personId,
      request.fromCaptainId,
      registrations,
      now,
    );
    const back = release(
      to,
      request.swapWithPersonId,
      request.toCaptainId,
      registrations,
      now,
    );
    from = receive(out.team, back.slot, back.position, free);
    to = receive(back.team, out.slot, out.position, free);
    fromChanges.push(out.change);
    toChanges.push(back.change);
  } else {
    const out = release(
      from,
      request.personId,
      request.fromCaptainId,
      registrations,
      now,
    );
    if (1 + to.roster.length >= rosterLimit(to.expectedTeamSize)) {
      throw new RosterMoveRefused(
        "TEAM_FULL",
        `${to.name} is full. Drop on one of its players to swap them instead.`,
      );
    }
    from = out.team;
    fromChanges.push(out.change);
    to = receive(to, out.slot, out.position, free);
  }
  // An undo also puts the captains back.
  if (request.fromCaptainId && request.fromCaptainId !== from.captainId) {
    const handed = handOver(from, request.fromCaptainId, registrations, now);
    from = handed.team;
    fromChanges.push(handed.change);
  }
  if (request.toCaptainId && request.toCaptainId !== to.captainId) {
    const handed = handOver(to, request.toCaptainId, registrations, now);
    to = handed.team;
    toChanges.push(handed.change);
  }
  return { from: settle(from, fromChanges), to: settle(to, toChanges) };
}
