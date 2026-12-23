import "@/components/player/player.css";
import "@/components/player/teams/teams.css";
import "@/components/waiver/waiver.css";

import { Button, EmptyState } from "@duna/ui/tideline";
import type { Metadata } from "next";
import { ReadFailed } from "@/components/player/states";
import { loadTryout } from "@/components/player/teams/teams-data";
import { TEAMS_PATH } from "@/components/player/teams/teams-model";
import { TryoutRegister } from "@/components/player/teams/tryout-register";

export const metadata: Metadata = {
  title: "Register for a tryout",
};

function id(value: string | string[] | undefined): string | undefined {
  return typeof value === "string" && /^[0-9a-f-]{36}$/i.test(value)
    ? value
    : undefined;
}

/**
 * Registering for one tryout (`/app/teams/tryouts/[tryoutId]`). `?program=`
 * lets a family new to the club open it, `?for=` chooses the player, and
 * `?payment=` is how the payment page comes back.
 */
export default async function TryoutPage({
  params,
  searchParams,
}: {
  readonly params: Promise<{ readonly tryoutId: string }>;
  readonly searchParams: Promise<
    Readonly<Record<string, string | string[] | undefined>>
  >;
}) {
  const [{ tryoutId }, query] = await Promise.all([params, searchParams]);
  const loaded = await loadTryout(tryoutId, id(query.program));
  if (!loaded.ok) {
    return (
      <div className="pp">
        <h1 className="td-display pp-title">Register for a tryout</h1>
        <ReadFailed
          busy={loaded.busy}
          reference={loaded.reference}
          what="This tryout"
        />
      </div>
    );
  }
  const { session, tryout } = loaded.value;
  if (!tryout) {
    return (
      <div className="pp">
        <h1 className="td-display pp-title">Register for a tryout</h1>
        <section className="pp-state">
          <EmptyState
            actions={
              <Button href={TEAMS_PATH} variant="secondary">
                Back to tryouts and teams
              </Button>
            }
            description="It may be over, or the club may have cancelled it."
            icon="schedule"
            title="This tryout isn’t open"
          />
        </section>
      </div>
    );
  }
  const initialPersonId = id(query.for);
  const payment =
    query.payment === "done" || query.payment === "stopped"
      ? query.payment
      : undefined;
  return (
    <div className="pp">
      <TryoutRegister
        actingForPersonId={session.actingFor?.personId ?? null}
        {...(initialPersonId ? { initialPersonId } : {})}
        {...(payment ? { payment } : {})}
        tryout={tryout}
        viewerIsJunior={session.junior}
      />
    </div>
  );
}
