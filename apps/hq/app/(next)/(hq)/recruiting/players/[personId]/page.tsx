import { hqHref } from "@duna/core/hq-routes";
import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import { peopleContext } from "@/components/people/people-data";
import { PeopleBlockState } from "@/components/people/people-screen";
import { CollegePlayer } from "@/components/recruiting/college-player";
import {
  loadRecruit,
  loadRecruitingAccount,
} from "@/components/recruiting/recruiting-data";
import { RecruitingScreen } from "@/components/recruiting/recruiting-screen";

export const metadata: Metadata = { title: "Player" };

/** One player's recruiting page, for a confirmed college. */
export default async function RecruitPage({
  params,
}: {
  readonly params: Promise<{ personId: string }>;
}) {
  const { personId } = await params;
  const [context, account] = await Promise.all([
    peopleContext(),
    loadRecruitingAccount(),
  ]);
  // A club opens its own player in People.
  if (account.state === "ok" && account.data.kind === "club") {
    redirect(hqHref("member", { personId }));
  }
  const player =
    account.state === "ok" && account.data.status === "verified"
      ? await loadRecruit(personId)
      : undefined;
  if (player?.state === "not-found") notFound();
  return (
    <RecruitingScreen
      askStarters={[
        "May I write to this class yet?",
        "When does the next dead period start?",
      ]}
      back={{ href: hqHref("recruiting"), label: "Players" }}
      description={() =>
        player?.state === "ok"
          ? [
              player.data.gradYear && `Class of ${player.data.gradYear}`,
              player.data.schoolYear,
            ]
              .filter(Boolean)
              .join(" · ")
          : undefined
      }
      tab="players"
      title={() =>
        player?.state === "ok" ? player.data.person.displayName : "Player"
      }
      waits
    >
      {async () =>
        player?.state === "ok" ? (
          <CollegePlayer player={player.data} timeZone={context.timeZone} />
        ) : player ? (
          <PeopleBlockState
            loaded={player}
            organization={context.organization}
            what="this player"
          />
        ) : null
      }
    </RecruitingScreen>
  );
}
