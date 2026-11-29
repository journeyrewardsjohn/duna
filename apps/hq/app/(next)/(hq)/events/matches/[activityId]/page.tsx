import { ErrorState } from "@duna/ui/tideline";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { EventPlayerMatch } from "@/components/events/event-player-match";
import { loadMatch } from "@/components/events/events-data";
import { getHqSession } from "@/components/shell/hq-session";
import { AccessDeniedState } from "@/lib/access-state";

export const metadata: Metadata = { title: "Player match" };

/** A player-hosted match: who is coming, check-in and its court booking. */
export default async function PlayerMatchPage({
  params,
}: {
  readonly params: Promise<{ activityId: string }>;
}) {
  const { activityId } = await params;
  const session = await getHqSession();
  if (session.access !== "operator") return null; // the shell says why
  if (!/^[0-9a-f-]{36}$/i.test(activityId)) notFound();
  const load = await loadMatch(activityId);
  if (load.state === "missing") notFound();
  if (load.state === "denied") {
    return (
      <div className="ev">
        <AccessDeniedState area="Player matches" />
      </div>
    );
  }
  if (load.state === "error") {
    return (
      <div className="ev">
        <ErrorState
          message="The match didn't load. Nothing was changed."
          reference={load.reference}
          title="The match is unavailable"
        />
      </div>
    );
  }
  return (
    <EventPlayerMatch
      detail={load.detail}
      permissions={load.context.permissions}
    />
  );
}
