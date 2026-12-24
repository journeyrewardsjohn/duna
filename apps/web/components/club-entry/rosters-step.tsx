"use client";

import type { ClubEntry, ClubEntryMyClubs, ClubRosterImport } from "@duna/api";
import { report } from "@duna/observability";
import {
  Button,
  ErrorState,
  Notice,
  type RosterImportView,
  RosterReview,
  Select,
  Skeleton,
  successToast,
  useAction,
  useDelayedLoading,
} from "@duna/ui/tideline";
import { useCallback, useEffect, useState } from "react";
import { type ActionResult } from "@/components/player/action-result";
import {
  addRosterSourceAction,
  getEntryAction,
  keepRosterAction,
  openRosterAction,
  saveRosterAction,
  submitRosterAction,
} from "./actions";
import { teamsWithoutRoster } from "./entry-model";
import { take, wordsOf } from "./take";

/** Sends one file to be read; the route answers like a server action. */
async function sendFile(importId: string, file: File) {
  const form = new FormData();
  form.set("importId", importId);
  form.set("file", file);
  const response = await fetch("/api/club-entries/roster-file", {
    method: "POST",
    body: form,
  });
  if (!response.ok) {
    throw Object.assign(new Error("Roster file refused"), {
      userMessage:
        response.status === 413
          ? "This file is too large to send. Paste the names instead."
          : "Duna couldn't read this. Try it again.",
    });
  }
  return take((await response.json()) as ActionResult<ClubRosterImport>);
}

/**
 * Every team in the tournament gets its players: from a team the club
 * already keeps on Duna, in one press, or from whatever files it has.
 */
export function RostersStep({
  entry,
  clubs,
  now,
  onEntry,
}: {
  readonly entry: ClubEntry;
  readonly clubs: ClubEntryMyClubs["clubs"];
  readonly now: Date;
  readonly onEntry: (entry: ClubEntry) => void;
}) {
  const waiting = teamsWithoutRoster(entry);
  // Teams the club already keeps here, less the ones playing this event.
  const playing = new Set(
    entry.teams
      .filter((team) => team.rosterSubmittedAt)
      .map((team) => team.clubTeamId),
  );
  const teams = (
    clubs.find((club) => club.id === entry.club?.id)?.teams ?? []
  ).filter((team) => team.players > 0 && !playing.has(team.id));
  const [review, setReview] = useState<RosterImportView>();
  const [failed, setFailed] = useState<unknown>();
  const slow = useDelayedLoading(!review && !failed);

  const open = useCallback(async () => {
    setFailed(undefined);
    try {
      setReview(take(await openRosterAction({ entryId: entry.id })));
    } catch (error) {
      setFailed(error);
      report(error, { event: "web.club_entry.open_roster" });
    }
  }, [entry.id]);
  useEffect(() => {
    void open();
  }, [open]);

  return (
    <>
      {teams.length ? (
        <div className="ck-rows">
          {waiting.map((place) => (
            <UseTeam
              key={place.id}
              onEntry={onEntry}
              place={place}
              suggested={
                place.clubTeamId ??
                teams.find(
                  (team) =>
                    team.name.toLowerCase() === place.name.toLowerCase(),
                )?.id
              }
              teams={teams}
            />
          ))}
        </div>
      ) : null}
      {failed ? (
        <ErrorState
          error={failed}
          message={wordsOf(failed, "Try again in a moment.")}
          onRetry={open}
          title="The roster review didn’t open"
        />
      ) : review ? (
        <RosterReview
          eventTitle={entry.event.title}
          now={now}
          onFile={(file) => sendFile(review.id, file)}
          onKeep={async (version) => {
            const kept = take(
              await keepRosterAction({
                importId: review.id,
                version,
                idempotencyKey: `keep-${review.id}-${version}`,
              }),
            );
            successToast(
              `${kept.teams} ${kept.teams === 1 ? "team" : "teams"} and ${kept.players} ${kept.players === 1 ? "player" : "players"} saved`,
            );
            onEntry(take(await getEntryAction({ entryId: entry.id })));
            // Another review may follow, for the teams still without one.
            setReview(undefined);
            void open();
          }}
          onSave={async (draft, version) =>
            take(
              await saveRosterAction({ importId: review.id, version, draft }),
            )
          }
          onText={async (text) =>
            take(
              await addRosterSourceAction({
                importId: review.id,
                source: { kind: "text", text },
              }),
            )
          }
          onWebsite={async (url, allowReading) =>
            take(
              await addRosterSourceAction({
                importId: review.id,
                source: { kind: "website", url, allowReading },
              }),
            )
          }
          places={waiting.map(({ id, name, divisionName }) => ({
            id,
            name,
            divisionName,
          }))}
          value={review}
          website={entry.clubWebsite}
        />
      ) : slow ? (
        <Skeleton kind="lines" lines={4} />
      ) : null}
    </>
  );
}

function UseTeam({
  place,
  teams,
  suggested,
  onEntry,
}: {
  readonly place: ClubEntry["teams"][number];
  readonly teams: ClubEntryMyClubs["clubs"][number]["teams"];
  readonly suggested: string | undefined;
  readonly onEntry: (entry: ClubEntry) => void;
}) {
  const [teamId, setTeamId] = useState(
    teams.some((team) => team.id === suggested) ? suggested : undefined,
  );
  const use = useAction(
    async ({ idempotencyKey }) =>
      take(
        await submitRosterAction({
          entryTeamId: place.id,
          clubTeamId: teamId!,
          idempotencyKey,
        }),
      ),
    {
      messages: { success: `${place.name}'s roster is in` },
      onSuccess: onEntry,
      report: (error) => report(error, { event: "web.club_entry.use_team" }),
    },
  );
  return (
    <div className="ce-useteam">
      <span className="ck-option__text">
        <strong>{place.name}</strong>
        <small>{place.divisionName}</small>
      </span>
      <Select
        aria-label={`Roster for ${place.name}`}
        onValueChange={(value) => setTeamId(value ?? undefined)}
        options={teams.map((team) => ({
          value: team.id,
          label: `${team.name} · ${team.players} ${team.players === 1 ? "player" : "players"}`,
        }))}
        placeholder="Choose a team"
        value={teamId ?? null}
      />
      <Button
        {...use.buttonProps}
        data-agent-confirm={`Hands in ${place.name}'s roster`}
        disabled={!teamId}
        variant="secondary"
      >
        Use this roster
      </Button>
      {use.status === "error" ? (
        <Notice role="alert" tone="danger">
          {wordsOf(use.error, "That roster wasn't handed in. Try again.")}
        </Notice>
      ) : null}
    </div>
  );
}
