import "@/components/player/player.css";
import "@/components/player/health/health.css";

import { randomUUID } from "node:crypto";
import { buildHealthIntelligence, type HealthDashboard } from "@duna/api";
import { Button, EmptyState } from "@duna/ui/tideline";
import type { Metadata } from "next";
import { getAppSession } from "@/components/app-shell/session";
import type { CheckInOutcome } from "@/components/player/health/health-check-in";
import { PERIODS, type Period } from "@/components/player/health/health-model";
import { HealthView } from "@/components/player/health/health-view";
import { ReadFailed } from "@/components/player/states";
import { getServerCaller } from "@/lib/api";
import { settleServerRead } from "@/lib/server-read";

export const metadata: Metadata = {
  title: "Health",
  description: "How ready you are today, from your own readings.",
};

const TITLE = "How ready am I today?";

/** No database (a local preview): nothing connected and no readings. */
function baselineDashboard(now: Date): HealthDashboard {
  return {
    subject: {
      id: "41a181e8-8103-49f4-bdeb-a71e693295f2",
      displayName: "Duna player",
    },
    access: {
      owner: true,
      categories: ["heart", "recovery", "activity", "body"],
      scopes: ["summary", "timeline", "video-overlay"],
    },
    summary: {},
    daily: [],
    timeline: [],
    matches: [],
    correlations: [],
    intelligence: buildHealthIntelligence({
      samples: [],
      timezone: "UTC",
      now,
    }),
    disclaimer:
      "Duna Readiness and Strain are individualized performance context—not medical advice, diagnosis, injury prediction, or a direction to train. Wearable sleep stages are estimates. Correlations do not establish cause.",
    grants: [],
    candidates: [],
  };
}

function first(value: string | string[] | undefined): string | undefined {
  return typeof value === "string" ? value : undefined;
}

/** What a save made without script answered: an outcome word, never a value. */
function checkInOutcome(
  checkin: string | undefined,
  reference: string | undefined,
): CheckInOutcome | undefined {
  if (
    checkin === "saved" ||
    checkin === "busy" ||
    checkin === "incomplete" ||
    checkin === "refused"
  )
    return { kind: checkin };
  if (checkin === "failed")
    return { kind: "failed", reference: (reference ?? "").slice(0, 64) };
  return undefined;
}

/**
 * Health (`/app/health`): "How ready am I today?" from the person's own
 * readings (`player.healthDashboard`), the check-in
 * (`player.saveHealthCheckIn`) and who can see it. `?days=7|30|90` picks the
 * trend period.
 *
 * Health never leaves the person: the read is always the signed-in person's
 * own, so a guardian acting for a junior sees a plain "not here" instead of
 * their own numbers under the junior's name. When policy refuses (age,
 * consent, region) the API's own words are shown.
 */
export default async function HealthPage({
  searchParams,
}: {
  readonly searchParams: Promise<
    Readonly<Record<string, string | string[] | undefined>>
  >;
}) {
  const [query, session] = await Promise.all([searchParams, getAppSession()]);
  if (session.actingFor) {
    const name = session.actingFor.firstName;
    return (
      <div className="pp pp--narrow">
        <h1 className="td-display pp-title">{TITLE}</h1>
        <section className="pp-state">
          <EmptyState
            actions={
              <Button href="/app" variant="secondary">
                Back to Home
              </Button>
            }
            description={`${name}’s Health is not shown here, even to a parent or guardian. In Duna on your iPhone you see whether ${name}’s Duna Health is on and who it is shared with, never the readings. To see your own Health, switch back to your own account in the account menu.`}
            icon="eye"
            title="Health is private to each person"
          />
        </section>
      </div>
    );
  }

  const now = new Date();
  const loaded = await settleServerRead(async () => {
    if (!process.env.DATABASE_URL)
      return { dashboard: baselineDashboard(now) } as const;
    const caller = await getServerCaller();
    try {
      return { dashboard: await caller.player.healthDashboard() } as const;
    } catch (error) {
      // Policy said no (age, consent, region): its words, not a failure.
      if ((error as { code?: unknown })?.code === "FORBIDDEN")
        return {
          refused:
            error instanceof Error && error.message
              ? error.message
              : "Duna Health is not available for your account.",
        } as const;
      throw error;
    }
  }, "web.health.read_failed");

  if (!loaded.ok) {
    return (
      <div className="pp pp--narrow">
        <h1 className="td-display pp-title">{TITLE}</h1>
        <ReadFailed
          busy={loaded.busy}
          reference={loaded.reference}
          what="Your Health"
        />
      </div>
    );
  }
  if ("refused" in loaded.value) {
    return (
      <div className="pp pp--narrow">
        <h1 className="td-display pp-title">{TITLE}</h1>
        <section className="pp-state">
          <EmptyState
            actions={
              <Button href="/app" variant="secondary">
                Back to Home
              </Button>
            }
            description={
              session.junior
                ? `${loaded.value.refused} Duna Health needs your yes and a parent or guardian’s. Both are given in Duna on your iPhone; nothing is collected until then.`
                : loaded.value.refused
            }
            icon="heart-rate"
            title="Duna Health is not available for you yet."
          />
        </section>
      </div>
    );
  }

  const asked = Number(first(query.days));
  const days: Period = PERIODS.find((period) => period === asked) ?? 30;
  const outcome = checkInOutcome(first(query.checkin), first(query.ref));
  return (
    <HealthView
      dashboard={loaded.value.dashboard}
      days={days}
      idempotencyKey={randomUUID()}
      now={now.getTime()}
      {...(outcome ? { outcome } : {})}
    />
  );
}
