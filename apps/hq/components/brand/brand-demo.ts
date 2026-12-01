import "server-only";

import type { BrandStudio, CardBackground } from "@duna/api";
import { usesDemoData } from "@duna/api";
import { isWorkOSAuthKitConfigured } from "@duna/api/workos-environment";
import { brandDemoLoop } from "@duna/core/demo/brand";
import { cookies } from "next/headers";

/**
 * The brand tools on demo data (no database, no storage, no video service).
 * `operator.brand.studio` answers an empty studio there, so the demo club
 * can still be walked end to end, this keeps the demo's own progress in a
 * cookie: a request walks queued → making → ready over a few seconds and
 * finishes as the bundled loop (made in code, see
 * scripts/brand/make-demo-card-loop.mjs); publishing, discarding and going
 * back are remembered. Only ever used when the API serves demo data.
 *
 * Test servers may pick a scenario with the `duna-demo-brand` cookie:
 * `not-configured` (the video service is not set up), `fail` (the next
 * request fails with a reference), `spent` (no allowance left).
 */
export const DEMO_BRAND_COOKIE = "duna-demo-brand";
const STATE_COOKIE = "duna-demo-brand-state";

const QUEUED_MS = 1_500;
const MAKING_MS = 3_500;

interface DemoJob {
  readonly id: string;
  readonly started: number;
  readonly style: CardBackground["motionStyle"];
  readonly prompt?: string;
  readonly fails?: boolean;
}

interface DemoState {
  readonly jobs?: readonly DemoJob[];
  readonly published?: string;
  readonly previous?: string;
}

export function isDemoBrand(): boolean {
  return usesDemoData();
}

function testServer(env = process.env): boolean {
  return (
    !isWorkOSAuthKitConfigured(env) &&
    env.DUNA_DEMO_PERSONAS === "enabled" &&
    env.NEXT_PUBLIC_DEMO_MODE !== "false" &&
    env.VERCEL_ENV !== "production"
  );
}

async function scenario(): Promise<string | undefined> {
  if (!isDemoBrand() || !testServer()) return undefined;
  return (await cookies()).get(DEMO_BRAND_COOKIE)?.value;
}

async function readState(): Promise<DemoState> {
  const raw = (await cookies()).get(STATE_COOKIE)?.value;
  if (!raw) return {};
  try {
    const parsed = JSON.parse(raw) as unknown;
    return parsed && typeof parsed === "object" ? (parsed as DemoState) : {};
  } catch {
    return {};
  }
}

async function writeState(state: DemoState): Promise<void> {
  (await cookies()).set(STATE_COOKIE, JSON.stringify(state), {
    path: "/",
    httpOnly: true,
    sameSite: "lax",
    maxAge: 60 * 60 * 6,
  });
}

function staged(job: DemoJob, state: DemoState, now: number): CardBackground {
  const elapsed = now - job.started;
  const status =
    elapsed < QUEUED_MS
      ? "queued"
      : elapsed < QUEUED_MS + MAKING_MS
        ? "making"
        : job.fails
          ? "failed"
          : "ready";
  const ready = status === "ready";
  return {
    id: job.id,
    status,
    motionStyle: job.style,
    prompt: job.prompt ?? null,
    requestedAt: new Date(job.started).toISOString(),
    completedAt: ready
      ? new Date(job.started + QUEUED_MS + MAKING_MS).toISOString()
      : null,
    failure:
      status === "failed"
        ? {
            reference: `CB-${job.id.slice(0, 8).toUpperCase()}`,
            reason:
              "The video couldn't be made this time. Try again in a few minutes.",
          }
        : null,
    loopUrl: ready ? brandDemoLoop.loopUrl : null,
    loopBytes: ready ? brandDemoLoop.loopBytes : null,
    posterUrl: ready ? brandDemoLoop.posterUrl : null,
    stillUrl: ready ? brandDemoLoop.stillUrl : null,
    contrast: null,
    published: ready && state.published === job.id,
  };
}

/** The studio on demo data: the fixture with this browser's progress on top. */
export async function demoStudio(studio: BrandStudio): Promise<BrandStudio> {
  const [state, chosen] = await Promise.all([readState(), scenario()]);
  const now = Date.now();
  const results = [...(state.jobs ?? [])]
    .reverse()
    .map((job) => staged(job, state, now));
  const counted = results.filter((job) => job.status !== "failed").length;
  const base = studio.cardBackground.allowance;
  const used = chosen === "spent" ? base.limit : base.used + counted;
  const find = (id: string | undefined) =>
    results.find((job) => job.id === id && job.status === "ready") ?? null;
  return {
    ...studio,
    logo: { ...studio.logo, improveAvailable: chosen !== "not-configured" },
    cardBackground: {
      ...studio.cardBackground,
      configured: chosen !== "not-configured",
      allowance: { ...base, used, left: Math.max(0, base.limit - used) },
      results,
      published: find(state.published),
      previous: find(state.previous),
    },
  };
}

export async function demoRequest(input: {
  readonly motionStyle: CardBackground["motionStyle"];
  readonly prompt?: string;
}): Promise<void> {
  const [state, chosen] = await Promise.all([readState(), scenario()]);
  await writeState({
    ...state,
    jobs: [
      ...(state.jobs ?? []).slice(-5),
      {
        id: crypto.randomUUID(),
        started: Date.now(),
        style: input.motionStyle,
        ...(input.prompt ? { prompt: input.prompt.slice(0, 120) } : {}),
        ...(chosen === "fail" ? { fails: true } : {}),
      },
    ],
  });
}

export async function demoPublish(id: string): Promise<void> {
  const state = await readState();
  if (state.published === id) return;
  await writeState({ ...state, published: id, previous: state.published });
}

export async function demoDiscard(id: string): Promise<void> {
  const state = await readState();
  await writeState({
    ...state,
    jobs: (state.jobs ?? []).filter((job) => job.id !== id),
    previous: state.previous === id ? undefined : state.previous,
  });
}

export async function demoRestore(to: "previous" | "none"): Promise<void> {
  const state = await readState();
  await writeState({
    ...state,
    published: to === "previous" ? state.previous : undefined,
    previous: state.published,
  });
}
