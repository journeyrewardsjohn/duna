/**
 * Building a demo club takes longer than a page request (measured in
 * ../demo/demo-club.integration.test.ts: about 6,800 database statements),
 * so it runs as a workflow job (`demo.seed`), picked up by the workflows
 * cron and, to start at once, by HQ right after it answers. HQ shows
 * "Building your demo club" until the club is ready.
 *
 * The job always builds from empty: it deletes whatever the club holds and
 * recreates it under the same id (so the HQ cookie that selects it keeps
 * working), then seeds and marks it ready. A retry is therefore safe.
 */
import { getDatabase, workflowJobs } from "@duna/db";
import { log } from "@duna/observability";
import {
  deleteDemoClub,
  demoClubStatus,
  type DemoClubSummary,
  ensureDemoClub,
  markDemoClubReady,
  touchDemoBuild,
} from "./workspace";

export const DEMO_SEED_JOB = "demo.seed";

interface DemoSeedPayload {
  readonly organizationId: string;
  readonly personId: string;
  readonly reset: boolean;
}

async function enqueue(payload: DemoSeedPayload, now: Date) {
  const [job] = await getDatabase()
    .insert(workflowJobs)
    .values({
      kind: DEMO_SEED_JOB,
      idempotencyKey: `demo-seed:${payload.organizationId}:${crypto.randomUUID()}`,
      // Not tied to the club: the job deletes and recreates it.
      personId: payload.personId,
      payload: { ...payload },
      status: "queued",
      maximumAttempts: 3,
      availableAt: now,
      createdAt: now,
      updatedAt: now,
    })
    .returning({ id: workflowJobs.id });
  return job!.id;
}

export interface DemoClubOpened {
  readonly club: DemoClubSummary;
  /** The build job, when one was started: HQ runs it right away. */
  readonly jobId?: string;
}

/** Creates or reuses the caller's demo club; starts its build if needed. */
export async function openDemoClub(input: {
  readonly personId: string;
  readonly now: Date;
}): Promise<DemoClubOpened> {
  const { club, needsSeed } = await ensureDemoClub(input);
  if (!needsSeed) return { club };
  await touchDemoBuild(club.organizationId, input.now);
  const jobId = await enqueue(
    {
      organizationId: club.organizationId,
      personId: input.personId,
      reset: false,
    },
    input.now,
  );
  return { club: { ...club, state: "building" }, jobId };
}

/** Throws the caller's demo club away and builds it again. */
export async function resetDemoClub(input: {
  readonly personId: string;
  readonly now: Date;
}): Promise<DemoClubOpened | undefined> {
  const club = await demoClubStatus(input);
  if (!club) return undefined;
  await touchDemoBuild(club.organizationId, input.now);
  const jobId = await enqueue(
    {
      organizationId: club.organizationId,
      personId: input.personId,
      reset: true,
    },
    input.now,
  );
  return { club: { ...club, state: "building" }, jobId };
}

export async function runDemoSeedJob(
  payload: Readonly<Record<string, unknown>>,
  now: Date,
): Promise<void> {
  const organizationId = String(payload.organizationId ?? "");
  const personId = String(payload.personId ?? "");
  const current = await demoClubStatus({ personId, now });
  // Left or reaped since, or already built by another run.
  if (!current || current.organizationId !== organizationId) return;
  if (current.state === "ready" && payload.reset !== true) return;
  await deleteDemoClub(organizationId);
  const { club } = await ensureDemoClub({ personId, now, organizationId });
  // Loaded here: the seeder drives the whole router, which mounts this seam.
  const { seedDemoClub } = await import("./seed");
  const result = await seedDemoClub({
    organizationId: club.organizationId,
    slug: club.slug,
    ownerPersonId: personId,
    now,
  });
  await markDemoClubReady({
    organizationId: club.organizationId,
    personas: result.personas,
    now: new Date(),
  });
  log.info("demo.seeded", {
    organizationId: club.organizationId,
    milliseconds: result.milliseconds,
  });
}
