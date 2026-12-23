import { hqHref } from "@duna/core/hq-routes";
import type { Metadata } from "next";
import {
  loadProfileFields,
  peopleContext,
} from "@/components/people/people-data";
import {
  PeopleBlockState,
  PeopleScreen,
} from "@/components/people/people-screen";
import { ProfileFields } from "@/components/people/profile-fields";

export const metadata: Metadata = { title: "Profile fields" };

/**
 * The fields this club adds to its player profiles: who fills each one in
 * and who may see it. A player's own Duna profile is not changed here.
 */
export default async function ProfileFieldsPage() {
  const context = await peopleContext();
  const fields = await loadProfileFields();
  return (
    <PeopleScreen
      area="Profile fields"
      askLabel="Profile fields"
      askStarters={["What do volleyball clubs put on a player profile?"]}
      back={{ href: hqHref("people"), label: "People" }}
      crumb="Profile fields"
      description="Every player has a number, a position, a photo and a film here. Add what else your club wants on the page."
      parentHref={hqHref("people")}
      title="Profile fields"
    >
      {fields.state === "ok" ? (
        <ProfileFields initial={fields.data} />
      ) : (
        <PeopleBlockState
          loaded={fields}
          organization={context.organization}
          what="the profile fields"
        />
      )}
    </PeopleScreen>
  );
}
