/**
 * Showcase demos: the demo copy of one real club, so its own website can show
 * every Duna flow (members, memberships, court bookings, leagues with
 * results, tournaments, coaches and checkout) before the club has run any of
 * it on Duna.
 *
 * A showcase is a demo club like any other (`organizations.demo_kind =
 * 'showcase'`, ../demo-workspaces.ts): hidden from discovery, silent, and
 * paid with simulated payments only. It carries the real club's name, brand
 * and location (`demo_source_organization_id`), and the names, prices,
 * coaches and venue the person who opened it supplied
 * (./profile.ts, `demoProfileInputSchema`). One per real club; opening it
 * again rebuilds it from empty under the same id and address.
 */
import {
  demoDataSets,
  getDatabase,
  organizationMemberships,
  organizations,
  organizationThemes,
} from "@duna/db";
import { log } from "@duna/observability";
import { and, eq } from "drizzle-orm";
import { organizationSlug } from "../context";
import { clearDemoWorkspaceCache } from "../demo-workspaces";
import {
  applyDemoProfileInput,
  type DemoClubProfile,
  type DemoProfileInput,
  demoProfileInputSchema,
  harborSandsProfile,
} from "./profile";
import {
  DEMO_DATA_SET_KEY,
  type DemoClubSummary,
  deleteDemoClub,
  markDemoClubReady,
  stateOf,
} from "./workspace";

export const SHOWCASE_KIND = "showcase" as const;
/** A showcase nobody has opened for this long is deleted. */
export const SHOWCASE_IDLE_DAYS = 90;
export const SHOWCASE_SEED_JOB = "demo.showcase.seed";

export interface ShowcaseSummary extends DemoClubSummary {
  readonly sourceOrganizationId: string;
}

function expiry(now: Date): Date {
  return new Date(now.getTime() + SHOWCASE_IDLE_DAYS * 86_400_000);
}

async function findShowcase(sourceOrganizationId: string) {
  const [row] = await getDatabase()
    .select({ organization: organizations, dataSet: demoDataSets })
    .from(organizations)
    .leftJoin(
      demoDataSets,
      and(
        eq(demoDataSets.organizationId, organizations.id),
        eq(demoDataSets.key, DEMO_DATA_SET_KEY),
      ),
    )
    .where(
      and(
        eq(organizations.demoSourceOrganizationId, sourceOrganizationId),
        eq(organizations.demoKind, SHOWCASE_KIND),
      ),
    )
    .limit(1);
  return row;
}

function summary(
  row: NonNullable<Awaited<ReturnType<typeof findShowcase>>>,
  now: Date,
): ShowcaseSummary {
  return {
    organizationId: row.organization.id,
    sourceOrganizationId: row.organization.demoSourceOrganizationId!,
    slug: row.organization.slug,
    name: row.organization.name,
    state: stateOf(row.dataSet, now),
    expiresAt: (row.organization.demoExpiresAt ?? expiry(now)).toISOString(),
    ...(row.dataSet?.enabledAt
      ? { seededAt: row.dataSet.enabledAt.toISOString() }
      : {}),
  };
}

export async function showcaseStatus(input: {
  readonly sourceOrganizationId: string;
  readonly now: Date;
}): Promise<ShowcaseSummary | undefined> {
  const row = await findShowcase(input.sourceOrganizationId);
  return row ? summary(row, input.now) : undefined;
}

async function sourceClub(sourceOrganizationId: string) {
  const database = getDatabase();
  const source = await database.query.organizations.findFirst({
    where: eq(organizations.id, sourceOrganizationId),
  });
  if (!source || source.demoKind || source.systemKey) {
    throw new Error("Only a real club can have a showcase demo.");
  }
  const theme = await database.query.organizationThemes.findFirst({
    where: eq(organizationThemes.organizationId, sourceOrganizationId),
  });
  return { source, theme };
}

/** The sample club, renamed and relocated to the real club. */
export function showcaseProfile(
  source: Pick<
    typeof organizations.$inferSelect,
    | "name"
    | "timezone"
    | "countryCode"
    | "addressLine1"
    | "locality"
    | "administrativeArea"
    | "postalCode"
    | "latitude"
    | "longitude"
  >,
  input: DemoProfileInput | undefined,
): DemoClubProfile {
  const name = source.name;
  const base: DemoClubProfile = {
    ...harborSandsProfile,
    timezone: source.timezone,
    venue: {
      ...harborSandsProfile.venue,
      name,
      description: `${name}'s courts.`,
      amenities: [],
      countryCode: source.countryCode,
      addressLine1: source.addressLine1 ?? undefined,
      locality: source.locality ?? undefined,
      administrativeArea: source.administrativeArea ?? undefined,
      postalCode: source.postalCode ?? undefined,
      latitude: source.latitude ?? undefined,
      longitude: source.longitude ?? undefined,
    },
    coachProfiles: true,
    names: {
      // The sample club's own names and its seaside weather.
      "Harbor Sands Winter Classic": `${name} Winter Classic`,
      "Harbor Sands King of the Beach": `${name} King of the Beach`,
      "Pier Open": `${name} Open`,
      "Cancelled: high surf and lightning forecast. Fully refunded.":
        "Cancelled: severe weather forecast. Fully refunded.",
    },
  };
  return applyDemoProfileInput(base, input);
}

/**
 * The club's showcase, created when there is none, with the real club's
 * name, place and brand. The caller becomes its Owner.
 */
async function ensureShowcase(input: {
  readonly sourceOrganizationId: string;
  readonly personId: string;
  readonly now: Date;
  readonly organizationId?: string;
}): Promise<{ readonly club: ShowcaseSummary; readonly claimed: boolean }> {
  const database = getDatabase();
  const { source, theme } = await sourceClub(input.sourceOrganizationId);
  let row = await findShowcase(input.sourceOrganizationId);
  if (!row) {
    const id = input.organizationId ?? crypto.randomUUID();
    await database
      .insert(organizations)
      .values({
        id,
        slug: organizationSlug(`${source.name} Demo`, id),
        name: source.name,
        legalName: `${source.name} (demo)`,
        plan: "club",
        volleyballTypes: source.volleyballTypes,
        timezone: source.timezone,
        currency: source.currency,
        countryCode: source.countryCode,
        addressLine1: source.addressLine1,
        addressLine2: source.addressLine2,
        locality: source.locality,
        administrativeArea: source.administrativeArea,
        postalCode: source.postalCode,
        latitude: source.latitude,
        longitude: source.longitude,
        marketLaunchEnabled: false,
        demoKind: SHOWCASE_KIND,
        demoSourceOrganizationId: source.id,
        demoOwnerPersonId: input.personId,
        demoExpiresAt: expiry(input.now),
      })
      .onConflictDoNothing();
    row = await findShowcase(input.sourceOrganizationId);
    if (!row) throw new Error("The showcase demo could not be created.");
  }
  const organizationId = row.organization.id;
  if (theme) {
    const { organizationId: _source, createdAt, updatedAt, ...copy } = theme;
    void _source;
    void createdAt;
    void updatedAt;
    await database
      .insert(organizationThemes)
      .values({ ...copy, organizationId })
      .onConflictDoUpdate({
        target: organizationThemes.organizationId,
        set: { ...copy, updatedAt: input.now },
      });
  }
  const claimed = await database
    .insert(demoDataSets)
    .values({
      organizationId,
      key: DEMO_DATA_SET_KEY,
      label: `${source.name} showcase`,
      enabled: false,
      createdByPersonId: input.personId,
      createdAt: input.now,
      updatedAt: input.now,
    })
    .onConflictDoNothing()
    .returning({ id: demoDataSets.id });
  await database.batch([
    database
      .insert(organizationMemberships)
      .values({
        organizationId,
        personId: input.personId,
        role: "owner",
        scopes: [],
        active: true,
      })
      .onConflictDoUpdate({
        target: [
          organizationMemberships.organizationId,
          organizationMemberships.personId,
          organizationMemberships.role,
        ],
        set: { active: true, updatedAt: input.now },
      }),
    database
      .update(organizations)
      .set({ demoExpiresAt: expiry(input.now), updatedAt: input.now })
      .where(eq(organizations.id, organizationId)),
  ]);
  clearDemoWorkspaceCache();
  row = (await findShowcase(input.sourceOrganizationId))!;
  return { club: summary(row, input.now), claimed: claimed.length > 0 };
}

interface ShowcaseSeedPayload {
  readonly sourceOrganizationId: string;
  readonly organizationId: string;
  readonly personId: string;
  readonly profile?: DemoProfileInput;
}

export interface ShowcaseOpened {
  readonly club: ShowcaseSummary;
  /** The build job: HQ (or the caller) runs it right away. */
  readonly jobId: string;
}

/**
 * Opens (or rebuilds) the showcase of a real club: always a fresh build, so
 * a changed profile takes effect. The caller must own the real club or be a
 * Super Admin (checked by the router).
 */
export async function openShowcase(input: {
  readonly sourceOrganizationId: string;
  readonly personId: string;
  readonly profile?: DemoProfileInput;
  readonly now: Date;
}): Promise<ShowcaseOpened> {
  const { club } = await ensureShowcase(input);
  await getDatabase()
    .update(demoDataSets)
    .set({ enabled: false, updatedAt: input.now })
    .where(
      and(
        eq(demoDataSets.organizationId, club.organizationId),
        eq(demoDataSets.key, DEMO_DATA_SET_KEY),
      ),
    );
  const { workflowJobs } = await import("@duna/db");
  const payload: ShowcaseSeedPayload = {
    sourceOrganizationId: input.sourceOrganizationId,
    organizationId: club.organizationId,
    personId: input.personId,
    ...(input.profile ? { profile: input.profile } : {}),
  };
  const [job] = await getDatabase()
    .insert(workflowJobs)
    .values({
      kind: SHOWCASE_SEED_JOB,
      idempotencyKey: `demo-showcase:${club.organizationId}:${crypto.randomUUID()}`,
      personId: input.personId,
      payload: { ...payload },
      status: "queued",
      maximumAttempts: 3,
      availableAt: input.now,
      createdAt: input.now,
      updatedAt: input.now,
    })
    .returning({ id: workflowJobs.id });
  return { club: { ...club, state: "building" }, jobId: job!.id };
}

/** Builds the showcase from empty under its id and address. */
export async function runShowcaseSeedJob(
  payload: Readonly<Record<string, unknown>>,
  now: Date,
): Promise<void> {
  const sourceOrganizationId = String(payload.sourceOrganizationId ?? "");
  const personId = String(payload.personId ?? "");
  const current = await showcaseStatus({ sourceOrganizationId, now });
  if (!current || current.organizationId !== payload.organizationId) return;
  // Built since this job was queued (opening again queues a fresh build).
  if (current.state === "ready") return;
  const { source } = await sourceClub(sourceOrganizationId);
  await deleteDemoClub(current.organizationId);
  const { club } = await ensureShowcase({
    sourceOrganizationId,
    personId,
    now,
    organizationId: current.organizationId,
  });
  const { seedDemoClub } = await import("./seed");
  const result = await seedDemoClub({
    organizationId: club.organizationId,
    slug: club.slug,
    ownerPersonId: personId,
    now,
    profile: showcaseProfile(
      source,
      payload.profile === undefined
        ? undefined
        : demoProfileInputSchema.parse(payload.profile),
    ),
  });
  await markDemoClubReady({
    organizationId: club.organizationId,
    personas: result.personas,
    now: new Date(),
  });
  log.info("demo.showcase.seeded", {
    organizationId: club.organizationId,
    sourceOrganizationId,
    milliseconds: result.milliseconds,
  });
}
