"use client";

import type { ClubEntry, ClubInvitationList } from "@duna/api";
import { report } from "@duna/observability";
import {
  ErrorState,
  InviteList,
  Skeleton,
  useDelayedLoading,
} from "@duna/ui/tideline";
import { useCallback, useEffect, useState } from "react";
import {
  getEntryAction,
  listInvitationsAction,
  saveInvitationAddressAction,
  sendInvitationsAction,
} from "./actions";
import { take, wordsOf } from "./take";

/** Everyone on the rosters, and the one email each family gets. */
export function InviteStep({
  entry,
  onEntry,
}: {
  readonly entry: ClubEntry;
  readonly onEntry: (entry: ClubEntry) => void;
}) {
  const scope = { entryId: entry.id };
  const [list, setList] = useState<ClubInvitationList>();
  const [failed, setFailed] = useState<unknown>();
  const slow = useDelayedLoading(!list && !failed);
  // Another roster came in: its players belong on this list.
  const rosters = entry.teams.map((team) => team.rosterSubmittedAt).join();

  const load = useCallback(async () => {
    setFailed(undefined);
    try {
      setList(take(await listInvitationsAction({ entryId: entry.id })));
    } catch (error) {
      setFailed(error);
      report(error, { event: "web.club_entry.list_invitations" });
    }
  }, [entry.id]);
  useEffect(() => {
    void load();
  }, [load, rosters]);

  if (failed) {
    return (
      <ErrorState
        error={failed}
        message={wordsOf(failed, "Try again in a moment.")}
        onRetry={load}
        title="The invitations didn’t load"
      />
    );
  }
  if (!list) return slow ? <Skeleton kind="lines" lines={5} /> : null;
  return (
    <InviteList
      emailReady={list.emailReady}
      onAddress={async (address) => {
        setList(
          take(await saveInvitationAddressAction({ ...scope, ...address })),
        );
      }}
      onSend={async (personIds, idempotencyKey) => {
        const result = take(
          await sendInvitationsAction({ ...scope, personIds, idempotencyKey }),
        );
        await load();
        const latest = await getEntryAction(scope);
        if (latest.ok) onEntry(latest.value);
        return result;
      }}
      people={list.people}
      preview={list.preview}
      report={(error) =>
        report(error, { event: "web.club_entry.send_invitations" })
      }
    />
  );
}
