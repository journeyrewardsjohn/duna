"use server";

import type { AppRouter } from "@duna/api";
import type { inferRouterInputs, inferRouterOutputs } from "@trpc/server";
import { runClubTeams } from "@/components/club-teams/run";
import type { MoneyActionResult } from "@/components/money/money-action-result";
import { getServerCaller } from "@/lib/api";

/**
 * The club's teams (CLUB-TEAMS): every change a person makes to a team, its
 * roster, a roster import and its invitations. Each answers a result, so the
 * screen says what happened. Files go through `api/club-teams/roster-file`.
 */
type In = inferRouterInputs<AppRouter>["operator"]["clubTeams"];
type Out = inferRouterOutputs<AppRouter>["operator"]["clubTeams"];
type Answer<T> = Promise<MoneyActionResult<T>>;

const teams = async () => (await getServerCaller()).operator.clubTeams;

export async function saveTeamAction(input: In["save"]): Answer<Out["save"]> {
  return runClubTeams("save", async () => (await teams()).save(input));
}

export async function archiveTeamAction(
  input: In["archive"],
): Answer<Out["archive"]> {
  return runClubTeams("archive", async () => (await teams()).archive(input));
}

export async function addMemberAction(
  input: In["addMember"],
): Answer<Out["addMember"]> {
  return runClubTeams("add_member", async () =>
    (await teams()).addMember(input),
  );
}

export async function updateMemberAction(
  input: In["updateMember"],
): Answer<Out["updateMember"]> {
  return runClubTeams("update_member", async () =>
    (await teams()).updateMember(input),
  );
}

export async function endMemberAction(
  input: In["endMember"],
): Answer<Out["endMember"]> {
  return runClubTeams("end_member", async () =>
    (await teams()).endMember(input),
  );
}

export async function openImportAction(): Answer<Out["rosters"]["open"]> {
  return runClubTeams(
    "open_import",
    async () => (await teams()).rosters.open(),
    { read: true },
  );
}

export async function addSourceAction(
  input: In["rosters"]["addSource"],
): Answer<Out["rosters"]["addSource"]> {
  return runClubTeams(
    "add_source",
    async () => (await teams()).rosters.addSource(input),
    { read: true },
  );
}

export async function saveImportAction(
  input: In["rosters"]["save"],
): Answer<Out["rosters"]["save"]> {
  return runClubTeams(
    "save_import",
    async () => (await teams()).rosters.save(input),
    { read: true },
  );
}

export async function keepImportAction(
  input: In["rosters"]["keep"],
): Answer<Out["rosters"]["keep"]> {
  return runClubTeams("keep_import", async () =>
    (await teams()).rosters.keep(input),
  );
}

export async function listInvitationsAction(
  input: In["invitations"]["list"],
): Answer<Out["invitations"]["list"]> {
  return runClubTeams(
    "list_invitations",
    async () => (await teams()).invitations.list(input),
    { read: true },
  );
}

export async function saveAddressAction(
  input: In["invitations"]["saveAddress"],
): Answer<Out["invitations"]["saveAddress"]> {
  return runClubTeams(
    "save_address",
    async () => (await teams()).invitations.saveAddress(input),
    { read: true },
  );
}

export async function sendInvitationsAction(
  input: In["invitations"]["send"],
): Answer<Out["invitations"]["send"]> {
  return runClubTeams("send_invitations", async () =>
    (await teams()).invitations.send(input),
  );
}

/** The club's own people by name, so nobody is added twice. */
export async function findPeopleAction(
  query: string,
): Answer<readonly { readonly id: string; readonly name: string }[]> {
  return runClubTeams(
    "find_people",
    async () => {
      const words = query.trim().toLowerCase();
      if (words.length < 2) return [];
      const { people } = await (await getServerCaller()).operator.workspace();
      return people
        .filter((person) => person.displayName.toLowerCase().includes(words))
        .slice(0, 8)
        .map((person) => ({ id: person.personId, name: person.displayName }));
    },
    { read: true },
  );
}
