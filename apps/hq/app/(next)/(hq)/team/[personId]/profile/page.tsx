import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { MemberProfile } from "@/components/team/member-profile";
import { loadShowcase } from "@/components/team/team-data";
import {
  classificationLabel,
  firstName,
  roleLabel,
} from "@/components/team/team-model";
import {
  MemberScreen,
  memberPage,
  TeamBlockState,
} from "@/components/team/team-screen";

export const metadata: Metadata = { title: "Team member profile" };

/**
 * A team member › Profile: their photo (cropped to a square), the Duna
 * player profile they connected, and their playing and coaching gallery,
 * which also fills the club media library. The member, an owner or a
 * manager changes it; the server checks each change.
 */
export default async function TeamMemberProfilePage({
  params,
}: {
  readonly params: Promise<{ personId: string }>;
}) {
  const { personId } = await params;
  const found = await memberPage(personId);
  if (found.kind === "missing") notFound();
  if (found.kind === "state") return found.node;
  const { page } = found;
  const { member, context } = page;
  const showcase = await loadShowcase(member.personId);
  const first = firstName(member.displayName);
  const role = roleLabel(member.role, member.isOwner);
  const roleLine =
    member.workerClassification === "not-set"
      ? role
      : `${role} · ${classificationLabel(member.workerClassification)}`;
  return (
    <MemberScreen
      askStarters={[
        `Write a short coach bio for ${first}`,
        `Which of ${first}'s photos would suit the club site?`,
      ]}
      page={page}
      tab="profile"
    >
      {showcase.state === "ok" ? (
        <MemberProfile
          name={member.displayName}
          roleLine={roleLine}
          showcase={showcase.data}
        />
      ) : (
        <TeamBlockState
          loaded={showcase}
          organization={context.organization}
          what={`${first}'s profile`}
        />
      )}
    </MemberScreen>
  );
}
