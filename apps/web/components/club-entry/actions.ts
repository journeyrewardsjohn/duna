"use server";

/**
 * What the club entry pages do on the server. Each call is one procedure of
 * `player.clubEntries`: the API decides who may do it and answers in words.
 */
import type { AppRouter } from "@duna/api";
import type { inferRouterInputs, inferRouterOutputs } from "@trpc/server";
import type { ActionResult } from "@/components/player/action-result";
import { runAction } from "@/components/player/server-action";
import { getServerCaller } from "@/lib/api";
import { publicSiteOrigin } from "@/lib/pro-seo";

type In = inferRouterInputs<AppRouter>["player"]["clubEntries"];
type Out = inferRouterOutputs<AppRouter>["player"]["clubEntries"];
type Answer<T> = Promise<ActionResult<T>>;

const entries = async () => (await getServerCaller()).player.clubEntries;

export async function quoteAction(input: In["quote"]): Answer<Out["quote"]> {
  return runAction("web.club_entry.quote_failed", async () =>
    (await entries()).quote(input),
  );
}

export async function startAction(
  input: Omit<In["start"], "origin">,
): Answer<Out["start"]> {
  return runAction("web.club_entry.start_failed", async () =>
    (await entries()).start({ ...input, origin: publicSiteOrigin() }),
  );
}

export async function payAction(input: In["pay"]): Answer<Out["pay"]> {
  return runAction("web.club_entry.pay_failed", async () =>
    (await entries()).pay(input),
  );
}

export async function cancelAction(input: In["cancel"]): Answer<null> {
  return runAction("web.club_entry.cancel_failed", async () => {
    await (await entries()).cancel(input);
    return null;
  });
}

export async function getEntryAction(input: In["get"]): Answer<Out["get"]> {
  return runAction("web.club_entry.read_failed", async () =>
    (await entries()).get(input),
  );
}

export async function createClubAction(
  input: In["createClub"],
): Answer<Out["createClub"]> {
  return runAction("web.club_entry.create_club_failed", async () =>
    (await entries()).createClub(input),
  );
}

export async function linkClubAction(
  input: In["linkClub"],
): Answer<Out["linkClub"]> {
  return runAction("web.club_entry.link_club_failed", async () =>
    (await entries()).linkClub(input),
  );
}

export async function submitRosterAction(
  input: In["submitRoster"],
): Answer<Out["submitRoster"]> {
  return runAction("web.club_entry.submit_roster_failed", async () =>
    (await entries()).submitRoster(input),
  );
}

export async function findLookAction(
  input: In["look"]["find"],
): Answer<Out["look"]["find"]> {
  return runAction("web.club_entry.look_failed", async () =>
    (await entries()).look.find(input),
  );
}

export async function readLookAction(
  input: In["look"]["get"],
): Answer<Out["look"]["get"]> {
  return runAction("web.club_entry.look_failed", async () =>
    (await entries()).look.get(input),
  );
}

export async function keepLookAction(
  input: In["look"]["keep"],
): Answer<Out["look"]["keep"]> {
  return runAction("web.club_entry.keep_look_failed", async () =>
    (await entries()).look.keep(input),
  );
}

export async function openRosterAction(
  input: In["rosters"]["open"],
): Answer<Out["rosters"]["open"]> {
  return runAction("web.club_entry.roster_failed", async () =>
    (await entries()).rosters.open(input),
  );
}

export async function addRosterSourceAction(
  input: In["rosters"]["addSource"],
): Answer<Out["rosters"]["addSource"]> {
  return runAction("web.club_entry.roster_read_failed", async () =>
    (await entries()).rosters.addSource(input),
  );
}

export async function saveRosterAction(
  input: In["rosters"]["save"],
): Answer<Out["rosters"]["save"]> {
  return runAction("web.club_entry.roster_save_failed", async () =>
    (await entries()).rosters.save(input),
  );
}

export async function closeRosterAction(
  input: In["rosters"]["close"],
): Answer<null> {
  return runAction("web.club_entry.roster_close_failed", async () => {
    await (await entries()).rosters.close(input);
    return null;
  });
}

export async function keepRosterAction(
  input: In["rosters"]["keep"],
): Answer<Out["rosters"]["keep"]> {
  return runAction("web.club_entry.roster_keep_failed", async () =>
    (await entries()).rosters.keep(input),
  );
}

export async function listInvitationsAction(
  input: In["invitations"]["list"],
): Answer<Out["invitations"]["list"]> {
  return runAction("web.club_entry.invitations_failed", async () =>
    (await entries()).invitations.list(input),
  );
}

export async function saveInvitationAddressAction(
  input: In["invitations"]["saveAddress"],
): Answer<Out["invitations"]["saveAddress"]> {
  return runAction("web.club_entry.invitation_address_failed", async () =>
    (await entries()).invitations.saveAddress(input),
  );
}

export async function sendInvitationsAction(
  input: In["invitations"]["send"],
): Answer<Out["invitations"]["send"]> {
  return runAction("web.club_entry.invitations_send_failed", async () =>
    (await entries()).invitations.send(input),
  );
}

export async function claimInvitationAction(
  input: In["invitations"]["claim"],
): Answer<Out["invitations"]["claim"]> {
  return runAction("web.join.club_claim_failed", async () =>
    (await entries()).invitations.claim(input),
  );
}
