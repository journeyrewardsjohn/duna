import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { ClubProfileEditor } from "@/components/people/club-profile-editor";
import { loadClubProfile } from "@/components/people/people-data";
import { firstName } from "@/components/people/people-model";
import {
  PeopleBlockState,
  PersonScreen,
  personPage,
} from "@/components/people/people-screen";

export const metadata: Metadata = { title: "Club profile" };

/**
 * A person › Club profile: this club's own page about its player. Their Duna
 * profile stays theirs; this one stays with the club when they leave. The
 * website shows a player only after they, or a junior's guardian, said yes.
 */
export default async function PersonClubProfilePage({
  params,
}: {
  readonly params: Promise<{ personId: string }>;
}) {
  const { personId } = await params;
  const found = await personPage(personId);
  if (found.kind === "missing") notFound();
  if (found.kind === "state") return found.node;
  const { page } = found;
  const { record, context } = page;
  const first = firstName(record.row.name);
  const profile = await loadClubProfile(record.row.id);
  return (
    <PersonScreen
      askStarters={[`What is missing on ${first}'s club profile?`]}
      page={page}
      tab="club-profile"
    >
      {profile.state === "ok" ? (
        <ClubProfileEditor
          canManage={context.canWrite}
          firstName={first}
          initial={profile.data}
          isJunior={record.row.isJunior}
          timeZone={context.timeZone}
        />
      ) : (
        <PeopleBlockState
          loaded={profile}
          organization={context.organization}
          what={`${first}'s club profile`}
        />
      )}
    </PersonScreen>
  );
}
