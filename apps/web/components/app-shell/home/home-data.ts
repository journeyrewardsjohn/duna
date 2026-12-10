import type { RingLevelUp } from "@/components/player/moments/moments-model";
import { pendingLevelUp } from "@/components/player/moments/pending";
import "server-only";

import { isWorkOSAuthKitConfigured } from "@duna/api/workos-environment";
import { log, report } from "@duna/observability";
import { cookies, headers } from "next/headers";
import type { EventSummary } from "@duna/api";
import { clock, opponentOf, sideName } from "@/components/live/live-model";
import { getServerCaller } from "@/lib/api";
import { getAppSession, loadDashboard, loadSettings } from "../session";
import type { AppSession } from "../session-types";
import {
  buildHomeModel,
  type HomeCatalogBooking,
  type HomeClubWallet,
  type HomeModel,
} from "./home-model";

/** One source Home reads: its data, or why it is missing. */
export type Loaded<T> =
  | { readonly state: "ok"; readonly data: T }
  | { readonly state: "not-configured" }
  | { readonly state: "error"; readonly reference: string };

async function load<T>(
  read: () => Promise<T>,
  block: string,
): Promise<Loaded<T>> {
  try {
    return { state: "ok", data: await read() };
  } catch (error) {
    const code = (error as { code?: unknown })?.code;
    if (code === "NOT_IMPLEMENTED") {
      log.info("web.home.block_not_configured", { block });
      return { state: "not-configured" };
    }
    const reference = report(error, {
      event: "web.home.block_failed",
      tags: { block },
    });
    return { state: "error", reference };
  }
}

/** The persona suite's "brand-new player" (demo only, the persona switch's guard). */
export const DEMO_PLAYER_COOKIE = "duna-demo-player";

async function demoFirstDayRequested(
  env: Readonly<Record<string, string | undefined>> = process.env,
): Promise<boolean> {
  if (
    isWorkOSAuthKitConfigured(env) ||
    env.DUNA_DEMO_PERSONAS !== "enabled" ||
    env.NEXT_PUBLIC_DEMO_MODE === "false" ||
    env.VERCEL_ENV === "production"
  ) {
    return false;
  }
  return (await cookies()).get(DEMO_PLAYER_COOKIE)?.value === "first-day";
}

/** An event of the person's that is in play or today, with their court. */
export interface HomeEventDay {
  readonly slug: string;
  readonly title: string;
  readonly live: boolean;
  /** "Court 7, 10:40 AM, against Haas / Brandt", or what is left of it. */
  readonly answer: string;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * The events the person plays in that are live or start today, each with
 * the answer to "which court?" (`player.live.eventDay`). At most three are
 * asked; an event they are not entered in, or one that fails, adds nothing.
 */
async function loadEventDays(
  events: readonly EventSummary[],
  actingFor: string | undefined,
  now: number,
): Promise<readonly HomeEventDay[]> {
  const today = events
    .filter(
      (event) =>
        event.kind === "tournament" &&
        UUID.test(event.id) &&
        event.lifecycleStatus !== "cancelled" &&
        (event.live ||
          (Date.parse(event.startsAt) > now &&
            Date.parse(event.startsAt) - now < 18 * 3_600_000)),
    )
    .slice(0, 3);
  if (today.length === 0) return [];
  const caller = await getServerCaller();
  const days = await Promise.all(
    today.map(async (event) => {
      const day = await caller.player.live
        .eventDay({
          sessionId: event.id,
          ...(actingFor ? { personId: actingFor } : {}),
        })
        .catch(() => undefined);
      if (!day || day.entries.length === 0) return undefined;
      const next = day.next;
      const entry = day.entries.find((candidate) =>
        candidate.matches.some((match) => match.id === next?.id),
      );
      const against = next ? opponentOf(next, entry?.team?.id) : undefined;
      const answer = next
        ? [
            next.court?.name,
            clock(next.scheduledAt, day.event.timezone),
            against ? `against ${sideName(against)}` : next.label,
          ]
            .filter(Boolean)
            .join(", ")
        : "No more matches to play today";
      return {
        slug: day.event.slug,
        title: day.event.title,
        live: Boolean(event.live),
        answer,
      } satisfies HomeEventDay;
    }),
  );
  return days.filter((day): day is HomeEventDay => day !== undefined);
}

export interface HomeData {
  /** Events of theirs in play or today (Duna Live). */
  readonly eventDays: readonly HomeEventDay[];
  readonly session: AppSession;
  readonly model: HomeModel;
  readonly catalog: Loaded<readonly HomeCatalogBooking[]>;
  readonly wallets: Loaded<readonly HomeClubWallet[]>;
  readonly onboarding:
    "not-started" | "in-progress" | "guardian-required" | "complete";
  /** Duna Rating onboarding has never been opened: Home sends them there. */
  readonly onboardingDue: boolean;
  readonly firstDayDemo: boolean;
  /** A level the person has not seen yet: the ring celebrates it once. */
  readonly levelUp: RingLevelUp | null;
}

/**
 * Everything Home shows, from queries the old Home and the shell already
 * make plus the existing player reads (catalog session bookings, payment
 * schedules, club wallets). No new API. A failed source becomes that block's
 * error with a reference; the rest of Home still renders.
 */
export async function loadHome(): Promise<HomeData> {
  const session = await getAppSession();
  const caller = await getServerCaller();
  const firstDay = await demoFirstDayRequested();
  const [dashboard, settings, catalog, schedules, wallets, levelUp] =
    await Promise.all([
      loadDashboard(),
      load(() => loadSettings(), "settings"),
      load(
        () =>
          caller.player.catalogSessionBookings({
            scope: "upcoming",
            includeDependents: true,
            limit: 50,
          }),
        "catalog-bookings",
      ),
      load(() => caller.player.paymentSchedules(), "payment-schedules"),
      load(() => caller.player.organizationWallets(), "club-wallets"),
      // Their own level-ups only: never while acting for a junior.
      firstDay || session.actingFor
        ? Promise.resolve(null)
        : pendingLevelUp(session.person?.id),
    ]);
  const incoming = await headers();
  const timeZone =
    incoming.get("x-vercel-ip-timezone") ?? "America/Los_Angeles";
  const activeClub = session.clubs.find((club) => club.isActive);
  const person = session.person!;
  const empty = firstDay;
  const model = buildHomeModel({
    person: {
      id: dashboard.player.id,
      displayName: dashboard.player.displayName,
      firstName: person.firstName,
      rating: empty
        ? { ...dashboard.player.rating, confidence: "Provisional", delta: 0 }
        : dashboard.player.rating,
    },
    actingFor: session.actingFor,
    dependents: session.dependents,
    bookings: empty ? [] : dashboard.bookings,
    events: dashboard.events,
    catalogBookings: !empty && catalog.state === "ok" ? catalog.data : [],
    recentMatches: empty ? [] : dashboard.recentMatches,
    paymentSchedules: !empty && schedules.state === "ok" ? schedules.data : [],
    region: activeClub?.name ?? person.homeMarket.split(",")[0],
    now: Date.now(),
    timeZone,
  });
  const eventDays = empty
    ? []
    : await loadEventDays(
        dashboard.events,
        session.actingFor?.personId,
        Date.now(),
      );
  return {
    session,
    levelUp: firstDay ? null : levelUp,
    model,
    eventDays,
    catalog: empty ? { state: "ok", data: [] } : catalog,
    wallets: empty ? { state: "ok", data: [] } : wallets,
    onboarding: empty
      ? "not-started"
      : settings.state === "ok"
        ? settings.data.profile.onboardingStatus
        : "complete",
    // A new player who has not seen Duna Rating onboarding yet goes there
    // first (skipping it moves the status on, so this happens once).
    onboardingDue:
      !empty &&
      settings.state === "ok" &&
      settings.data.profile.onboardingStatus === "not-started",
    firstDayDemo: firstDay,
  };
}
