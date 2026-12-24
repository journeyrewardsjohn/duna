import "@/components/player/player.css";
import "@/components/player/clubs/clubs.css";

import { Button, EmptyState } from "@duna/ui/tideline";
import type { Metadata } from "next";
import { getAppSession } from "@/components/app-shell/session";
import { ClubProfileView } from "@/components/player/clubs/club-profile-view";
import { loadMyClubProfile } from "@/components/player/clubs/clubs-data";
import { ReadFailed } from "@/components/player/states";

export const metadata: Metadata = { title: "Club profile" };

const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

/**
 * A club's own page about a player (`/app/profile/clubs/[organizationId]`):
 * `?for=` names the junior when a guardian opens it (the API checks they may).
 */
export default async function ClubProfilePage({
  params,
  searchParams,
}: {
  readonly params: Promise<{ readonly organizationId: string }>;
  readonly searchParams: Promise<
    Readonly<Record<string, string | string[] | undefined>>
  >;
}) {
  const [{ organizationId }, query, session] = await Promise.all([
    params,
    searchParams,
    getAppSession(),
  ]);
  const personId =
    typeof query.for === "string" && UUID.test(query.for)
      ? query.for
      : undefined;
  const loaded = UUID.test(organizationId)
    ? await loadMyClubProfile({
        organizationId,
        ...(personId ? { personId } : {}),
      })
    : { ok: true as const, value: undefined };
  if (loaded.ok && loaded.value) {
    const isSelf = !personId || personId === session.person?.id;
    return (
      <div className="pp">
        <ClubProfileView
          initial={loaded.value}
          isSelf={isSelf}
          key={`${organizationId}:${personId ?? ""}`}
        />
      </div>
    );
  }
  return (
    <div className="pp pp--narrow">
      <h1 className="td-display pp-title">Club profile</h1>
      {loaded.ok ? (
        <section className="pp-state">
          <EmptyState
            actions={
              <Button href="/app/profile" variant="secondary">
                Back to your profile
              </Button>
            }
            description="A club’s page about a player is shown to that player, their parent or guardian and the club’s staff."
            icon="users"
            title="There’s no page for you here"
          />
        </section>
      ) : (
        <ReadFailed
          busy={loaded.busy}
          reference={loaded.reference}
          what="This club profile"
        />
      )}
    </div>
  );
}
