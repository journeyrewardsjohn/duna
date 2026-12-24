import type { Metadata } from "next";
import { PeopleBlockState } from "@/components/people/people-screen";
import { ClubBoard } from "@/components/recruiting/club-board";
import { CollegePlayers } from "@/components/recruiting/college-players";
import {
  loadRecruitingBoard,
  loadRecruits,
} from "@/components/recruiting/recruiting-data";
import {
  recruitingClasses,
  searchFromParams,
} from "@/components/recruiting/recruiting-model";
import { RecruitingScreen } from "@/components/recruiting/recruiting-screen";

export const metadata: Metadata = { title: "Recruiting" };

/** A club's players and who is looking at them, or a college's player search. */
export default async function RecruitingPage({
  searchParams,
}: {
  readonly searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const params = await searchParams;
  return (
    <RecruitingScreen
      askStarters={[
        "When can Division I coaches contact a 2028 player?",
        "What is a quiet period?",
        "Can a coach talk to our club about a sophomore?",
      ]}
      description={(account) =>
        account.kind === "college"
          ? "Players who put their page up for colleges"
          : "Your players, the colleges they want and the colleges looking at them"
      }
      tab="players"
      title={(account) =>
        account.kind === "college" ? "Find players" : "Recruiting"
      }
      waits
    >
      {async (account) => {
        if (account.kind === "club") {
          const board = await loadRecruitingBoard();
          return board.state === "ok" ? (
            <ClubBoard board={board.data} />
          ) : (
            <PeopleBlockState
              loaded={board}
              organization={account.organization.name}
              what="the recruiting board"
            />
          );
        }
        const search = searchFromParams(params);
        const results = await loadRecruits(search);
        return results.state === "ok" ? (
          <CollegePlayers
            classes={recruitingClasses(new Date())}
            programs={account.programs}
            results={results.data}
            search={search}
          />
        ) : (
          <PeopleBlockState
            loaded={results}
            organization={account.organization.name}
            what="players"
          />
        );
      }}
    </RecruitingScreen>
  );
}
