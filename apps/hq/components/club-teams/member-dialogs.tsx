"use client";

import type { ClubTeamsDetail, ClubTeamsMember } from "@duna/api";
import { report } from "@duna/observability";
import {
  Button,
  Dialog,
  DialogActions,
  DialogClose,
  DialogContent,
  Field,
  Notice,
  RadioGroup,
  RadioOption,
  SearchField,
  Select,
  useAction,
  useAsyncSearch,
} from "@duna/ui/tideline";
import { useState } from "react";
import {
  endMemberAction,
  findPeopleAction,
} from "@/app/(next)/(hq)/training/teams/actions";
import { unwrap } from "../money/money-action-result";
import { endReasonWords } from "./team-model";

export interface FoundPerson {
  readonly id: string;
  readonly name: string;
}

/** Who is joining: someone the club already has, or someone new to it. */
export function ChoosePerson({
  open,
  teamName,
  onTeam,
  onChoose,
  onClose,
}: {
  readonly open: boolean;
  readonly teamName: string;
  /** People on the team now. */
  readonly onTeam: ReadonlySet<string>;
  /** Without a person: someone new. */
  readonly onChoose: (person?: FoundPerson) => void;
  readonly onClose: () => void;
}) {
  const search = useAsyncSearch<FoundPerson>({
    minLength: 2,
    search: async (query) => [...unwrap(await findPeopleAction(query))],
  });
  return (
    <Dialog
      holdsInput={false}
      onOpenChange={(next) => {
        if (next) return;
        search.setQuery("");
        onClose();
      }}
      open={open}
    >
      <DialogContent title={`Add to ${teamName}`}>
        <div className="ct-form">
          <SearchField
            label="Find someone at your club"
            onSubmit={search.submit}
            onValueChange={search.setQuery}
            placeholder="Name"
            resultCount={search.results.length}
            stale={search.stale}
            status={search.status}
            value={search.query}
          >
            <ul aria-label="People" className="ct-found">
              {search.results.map((person) => (
                <li key={person.id}>
                  <button
                    disabled={onTeam.has(person.id)}
                    onClick={() => {
                      search.setQuery("");
                      onChoose(person);
                    }}
                    type="button"
                  >
                    {person.name}
                    {onTeam.has(person.id) ? (
                      <span className="tr-quiet">On this team</span>
                    ) : null}
                  </button>
                </li>
              ))}
            </ul>
          </SearchField>
          <DialogActions>
            <DialogClose>Cancel</DialogClose>
            <Button onClick={() => onChoose()} variant="secondary">
              Add someone new
            </Button>
          </DialogActions>
        </div>
      </DialogContent>
    </Dialog>
  );
}

const reasons = [
  "season-over",
  "moved-team",
  "left-club",
  "graduated",
  "added-by-mistake",
] as const;

/** Someone leaves this team. What they did on it stays in the record. */
export function EndMember({
  member,
  teamName,
  otherTeams,
  onClose,
  onDone,
}: {
  readonly member: ClubTeamsMember | undefined;
  readonly teamName: string;
  readonly otherTeams: readonly FoundPerson[];
  readonly onClose: () => void;
  readonly onDone: (detail: ClubTeamsDetail) => void;
}) {
  const [reason, setReason] = useState<(typeof reasons)[number]>("season-over");
  const [toTeam, setToTeam] = useState<string>();
  const moving = reason === "moved-team";
  const target = otherTeams.find((team) => team.id === toTeam);
  const end = useAction(
    async ({ idempotencyKey }) =>
      unwrap(
        await endMemberAction({
          memberId: member!.id,
          reason,
          ...(moving && target ? { moveToTeamId: target.id } : {}),
          idempotencyKey,
        }),
      ),
    {
      messages: {
        success: () =>
          moving && target
            ? `${member?.displayName} is on ${target.name}`
            : `${member?.displayName} is off ${teamName}`,
      },
      onSuccess: onDone,
      report: (error) => report(error, { event: "hq.club_teams.end_failed" }),
    },
  );
  return (
    <Dialog
      onOpenChange={(next) => {
        if (!next) onClose();
      }}
      open={Boolean(member)}
    >
      {member ? (
        <DialogContent
          description="Their time on this team stays in the club's history."
          title={`Take ${member.displayName} off ${teamName}`}
        >
          <div className="ct-form">
            <Field label="Why">
              <RadioGroup
                onValueChange={(value) => setReason(value as typeof reason)}
                value={reason}
              >
                {reasons
                  .filter((item) => item !== "moved-team" || otherTeams.length)
                  .map((item) => (
                    <RadioOption
                      key={item}
                      label={endReasonWords[item]}
                      value={item}
                    />
                  ))}
              </RadioGroup>
            </Field>
            {moving ? (
              <Field label="New team">
                <Select
                  onValueChange={(value) => setToTeam(value ?? undefined)}
                  options={otherTeams.map((team) => ({
                    value: team.id,
                    label: team.name,
                  }))}
                  placeholder="Choose a team"
                  value={toTeam ?? null}
                />
              </Field>
            ) : null}
            {end.status === "error" ? (
              <Notice role="alert" tone="danger">
                {end.error instanceof Error
                  ? end.error.message
                  : "Nothing was changed. Try that again."}
              </Notice>
            ) : null}
            <DialogActions>
              <DialogClose>Cancel</DialogClose>
              <Button
                {...end.buttonProps}
                data-agent-confirm={`Takes ${member.displayName} off ${teamName}`}
                disabled={moving && !target}
                variant="primary"
              >
                {moving ? "Move to this team" : "Take off the team"}
              </Button>
            </DialogActions>
          </div>
        </DialogContent>
      ) : null}
    </Dialog>
  );
}
