"use client";

import type {
  ClubInvitationList,
  ClubTeamsDetail,
  ClubTeamsMember,
} from "@duna/api";
import { hqHref } from "@duna/core/hq-routes";
import { report } from "@duna/observability";
import {
  Button,
  Chip,
  errorToast,
  InviteList,
  RosterPersonDialog,
  RosterPersonRow,
  type RosterPersonValue,
  successToast,
  useConfirm,
} from "@duna/ui/tideline";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import {
  addMemberAction,
  archiveTeamAction,
  saveAddressAction,
  sendInvitationsAction,
  updateMemberAction,
} from "@/app/(next)/(hq)/training/teams/actions";
import { unwrap } from "../money/money-action-result";
import { PageSection } from "../shell/page-header";
import { ChoosePerson, EndMember, type FoundPerson } from "./member-dialogs";
import { TeamForm } from "./team-form";
import { endReasonWords, plural, spellWords } from "./team-model";

const personOf = (member: ClubTeamsMember): RosterPersonValue => ({
  id: member.id,
  name: member.displayName,
  role: member.role,
  isCaptain: member.isCaptain,
  jerseyNumber: member.jerseyNumber,
  position: member.position,
  graduationYear: member.graduationYear,
  highSchool: member.highSchool,
  commitment: member.commitment,
  college: member.college,
});
const factsOf = (person: RosterPersonValue) => ({
  role: person.role,
  jerseyNumber: person.jerseyNumber,
  position: person.position,
  isCaptain: person.isCaptain,
  graduationYear: person.graduationYear,
  highSchool: person.highSchool,
  commitment: person.commitment,
  college: person.college,
});

/** Edit and archive, in the team's header. */
export function TeamActions({
  detail,
  programs,
}: {
  readonly detail: ClubTeamsDetail;
  readonly programs: readonly FoundPerson[];
}) {
  const router = useRouter();
  const confirm = useConfirm();
  const [editing, setEditing] = useState(false);
  const { team } = detail;
  const archived = team.status === "archived";
  const move = (to: boolean) => async (context: { idempotencyKey: string }) =>
    unwrap(
      await archiveTeamAction({
        teamId: team.id,
        archived: to,
        idempotencyKey: context.idempotencyKey,
      }),
    );
  const archive = async () => {
    await confirm.run({
      tier: "undo",
      title: archived ? `${team.name} is back` : `${team.name} is archived`,
      perform: move(!archived),
      reverse: (_result, context) => move(archived)(context),
      errorMessage: "The team wasn't changed. Try that again.",
      onUndone: () => router.refresh(),
      report: (error) =>
        report(error, { event: "hq.club_teams.archive_failed" }),
    });
    router.refresh();
  };
  return (
    <>
      <Button onClick={() => void archive()} variant="ghost">
        {archived ? "Bring back" : "Archive"}
      </Button>
      <Button onClick={() => setEditing(true)} variant="secondary">
        Edit team
      </Button>
      <TeamForm
        onClose={() => setEditing(false)}
        onSaved={() => {
          setEditing(false);
          router.refresh();
        }}
        open={editing}
        programs={programs}
        team={team}
      />
      {confirm.dialog}
    </>
  );
}

/**
 * One team: who is on it now, who to invite, where it plays, and everyone
 * who was on it before. A place on a team has a start and an end; leaving
 * one never deletes anything.
 */
export function TeamPage({
  detail: initial,
  otherTeams,
  invitations: initialInvitations,
  canWrite,
}: {
  readonly detail: ClubTeamsDetail;
  readonly otherTeams: readonly FoundPerson[];
  readonly invitations?: ClubInvitationList;
  readonly canWrite: boolean;
}) {
  const router = useRouter();
  const [detail, setDetail] = useState(initial);
  const [invitations, setInvitations] = useState(initialInvitations);
  const [choosing, setChoosing] = useState(false);
  const [adding, setAdding] = useState<{ person?: FoundPerson }>();
  const [editing, setEditing] = useState<ClubTeamsMember>();
  const [ending, setEnding] = useState<ClubTeamsMember>();
  // The page was read again (after a change here or elsewhere).
  const [seen, setSeen] = useState({ initial, initialInvitations });
  if (
    seen.initial !== initial ||
    seen.initialInvitations !== initialInvitations
  ) {
    setSeen({ initial, initialInvitations });
    setDetail(initial);
    setInvitations(initialInvitations);
  }
  const { team, roster, former, events } = detail;
  const junior = team.kind === "junior" || team.kind === "school";
  const changed = (next: ClubTeamsDetail) => {
    setDetail(next);
    router.refresh();
  };

  const save = async (person: RosterPersonValue) => {
    try {
      const idempotencyKey = crypto.randomUUID();
      if (editing) {
        changed(
          unwrap(
            await updateMemberAction({
              memberId: editing.id,
              ...factsOf(person),
              idempotencyKey,
            }),
          ),
        );
        successToast(`${editing.displayName} is saved`);
        return;
      }
      changed(
        unwrap(
          await addMemberAction({
            teamId: team.id,
            person: adding?.person
              ? { kind: "existing", personId: adding.person.id }
              : { kind: "new", name: person.name },
            ...factsOf(person),
            idempotencyKey,
          }),
        ),
      );
      successToast(`${person.name} is on ${team.name}`);
    } catch (error) {
      report(error, { event: "hq.club_teams.member_failed" });
      errorToast(error instanceof Error ? error.message : "That wasn't saved.");
      throw error;
    }
  };

  return (
    <>
      <PageSection
        aside={
          canWrite && team.status === "active" ? (
            <Button
              onClick={() => setChoosing(true)}
              size="sm"
              variant="secondary"
            >
              Add a person
            </Button>
          ) : null
        }
        id="team-roster"
        title="Roster"
      >
        {roster.length ? (
          <ul className="td-rosterlist">
            {roster.map((member) => (
              <RosterPersonRow
                key={member.id}
                onDuna={member.onDuna}
                onOpen={canWrite ? () => setEditing(member) : undefined}
                person={personOf(member)}
              />
            ))}
          </ul>
        ) : (
          <p className="tr-body">
            Nobody is on this team yet. Add people one by one, or import a
            roster.
          </p>
        )}
      </PageSection>

      {canWrite && invitations?.people.length ? (
        <PageSection id="team-invites" title="Invite to Duna">
          <InviteList
            emailReady={invitations.emailReady}
            onAddress={async (address) => {
              setInvitations(
                unwrap(
                  await saveAddressAction({ clubTeamId: team.id, ...address }),
                ),
              );
            }}
            onSend={async (personIds, idempotencyKey) => {
              const result = unwrap(
                await sendInvitationsAction({
                  clubTeamId: team.id,
                  personIds,
                  idempotencyKey,
                }),
              );
              router.refresh();
              return result;
            }}
            people={invitations.people}
            preview={invitations.preview}
            report={(error) =>
              report(error, { event: "hq.club_teams.invite_failed" })
            }
          />
        </PageSection>
      ) : null}

      {events.length ? (
        <PageSection id="team-events" title="Tournaments">
          <ul className="tr-rows">
            {events.map((event) => (
              <li className="tr-row" key={`${event.entryId}-${event.slug}`}>
                <div className="tr-row__main">
                  <span className="tr-row__name">{event.title}</span>
                  <span className="tr-quiet">
                    {[
                      new Date(event.startsAt).toLocaleDateString("en-US", {
                        month: "short",
                        day: "numeric",
                        year: "numeric",
                        timeZone: event.timezone,
                      }),
                      event.divisionName,
                      event.venue,
                    ]
                      .filter(Boolean)
                      .join(" · ")}
                  </span>
                </div>
                <div className="tr-row__side">
                  <Chip
                    kind="status"
                    tone={event.status === "entered" ? "positive" : "neutral"}
                  >
                    {
                      {
                        held: "Not paid yet",
                        entered: "Entered",
                        waitlisted: "Waitlisted",
                        withdrawn: "Withdrawn",
                      }[event.status]
                    }
                  </Chip>
                  {event.status !== "withdrawn" && !event.rosterSubmitted ? (
                    <span className="tr-quiet">Roster not handed in</span>
                  ) : null}
                </div>
              </li>
            ))}
          </ul>
        </PageSection>
      ) : null}

      {former.length ? (
        <PageSection id="team-former" title="Former players">
          <ul className="tr-rows">
            {former.map((member) => (
              <li className="tr-row" key={member.id}>
                <div className="tr-row__main">
                  <Link
                    className="tr-row__name"
                    href={hqHref("member", { personId: member.personId })}
                  >
                    {member.displayName}
                  </Link>
                  <span className="tr-quiet">
                    {spellWords(member.startedOn, member.endedOn)}
                  </span>
                </div>
                {member.endReason ? (
                  <span className="tr-quiet">
                    {endReasonWords[member.endReason]}
                  </span>
                ) : null}
              </li>
            ))}
          </ul>
        </PageSection>
      ) : null}

      <ChoosePerson
        onChoose={(person) => {
          setChoosing(false);
          setAdding({ person });
        }}
        onClose={() => setChoosing(false)}
        onTeam={new Set(roster.map((member) => member.personId))}
        open={choosing}
        teamName={team.name}
      />
      <RosterPersonDialog
        hideContact
        junior={junior}
        lockName={Boolean(editing ?? adding?.person)}
        newId={() => crypto.randomUUID()}
        onClose={() => {
          setEditing(undefined);
          setAdding(undefined);
        }}
        onRemove={
          editing
            ? () => {
                setEnding(editing);
                setEditing(undefined);
              }
            : undefined
        }
        onSave={save}
        open={Boolean(editing ?? adding)}
        person={
          editing
            ? personOf(editing)
            : adding?.person
              ? {
                  id: adding.person.id,
                  name: adding.person.name,
                  role: "player",
                  isCaptain: false,
                }
              : undefined
        }
        teamName={`${team.name}, ${plural(team.players, "player")}`}
      />
      <EndMember
        key={ending?.id ?? "none"}
        member={ending}
        onClose={() => setEnding(undefined)}
        onDone={(next) => {
          setEnding(undefined);
          changed(next);
        }}
        otherTeams={otherTeams}
        teamName={team.name}
      />
    </>
  );
}
