import { hqHref } from "@duna/core/hq-routes";
import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { PeopleBlockState } from "@/components/people/people-screen";
import { CollegeTrips } from "@/components/recruiting/college-trips";
import {
  loadRecruitingTrips,
  loadRecruits,
} from "@/components/recruiting/recruiting-data";
import { RecruitingScreen } from "@/components/recruiting/recruiting-screen";

export const metadata: Metadata = { title: "Recruiting trips" };

/** Where a college's favorites play next, best trip first. */
export default async function RecruitingTripsPage({
  searchParams,
}: {
  readonly searchParams: Promise<{ list?: string }>;
}) {
  const { list } = await searchParams;
  return (
    <RecruitingScreen
      askStarters={[
        "Is this weekend a dead period for Division I?",
        "What may I do at a tournament in an evaluation period?",
      ]}
      description={() =>
        "The tournaments where you see the most of your players"
      }
      tab="trips"
      title={() => "Trips"}
      waits
    >
      {async (account) => {
        if (account.kind === "club") redirect(hqHref("recruiting"));
        const found = await loadRecruits({});
        const lists = found.state === "ok" ? found.data.lists : [];
        const listId = lists.find((item) => item.id === list)?.id;
        const trips = await loadRecruitingTrips(listId);
        return trips.state === "ok" ? (
          <CollegeTrips listId={listId} lists={lists} trips={trips.data} />
        ) : (
          <PeopleBlockState
            loaded={trips}
            organization={account.organization.name}
            what="tournaments"
          />
        );
      }}
    </RecruitingScreen>
  );
}
