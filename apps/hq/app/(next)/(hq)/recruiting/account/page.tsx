import { hqHref } from "@duna/core/hq-routes";
import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { CollegeAccount } from "@/components/recruiting/college-account";
import { RecruitingScreen } from "@/components/recruiting/recruiting-screen";

export const metadata: Metadata = { title: "College account" };

/** The school behind a college's account. */
export default async function RecruitingAccountPage() {
  return (
    <RecruitingScreen
      askStarters={["Which rules apply to our beach program?"]}
      description={() => "Your school, your programs and who can join"}
      tab="account"
      title={() => "College account"}
    >
      {async (account) => {
        if (account.kind === "club") redirect(hqHref("recruiting"));
        return <CollegeAccount account={account} />;
      }}
    </RecruitingScreen>
  );
}
