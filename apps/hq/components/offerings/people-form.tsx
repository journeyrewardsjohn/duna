"use client";

import { hqHref } from "@duna/core/hq-routes";
import {
  Button,
  Checkbox,
  Field,
  NumberInput,
  RadioGroup,
  RadioOption,
  Switch,
} from "@duna/ui/tideline";
import { useState } from "react";
import { saveOfferingAction } from "@/app/(next)/(hq)/offerings/actions";
import { AddGuestCoach } from "../team/guest-coach";
import { roleLabel, type StaffRole } from "../team/team-model";
import { SectionFooter, useSectionSave } from "./section-save";

/**
 * People › Coaches: who can run it (every coach, or chosen people), how many
 * a session needs, and whether players pick their coach. A director or
 * manager who also coaches is chosen by name, and so is a guest coach. With
 * nobody on the team who can run it, the fix is right here: add a guest coach
 * by name, or invite someone.
 */
export function CoachesForm({
  itemId,
  title,
  live,
  configuration,
  coaches,
  canWrite,
}: {
  readonly itemId: string;
  readonly title: string;
  readonly live: boolean;
  readonly configuration: Record<string, unknown>;
  /** Active coaches, directors and managers; `coaches` marks the coaches. */
  readonly coaches: readonly {
    readonly id: string;
    readonly name: string;
    readonly role: StaffRole;
    readonly coaches: boolean;
    readonly guest: boolean;
  }[];
  readonly canWrite: boolean;
}) {
  const everyCoach = coaches.filter((person) => person.coaches);
  // With nobody in the coach role, "every coach" would be nobody.
  const initialMode =
    configuration.coachAssignmentMode === "selected" || everyCoach.length === 0
      ? "selected"
      : "all";
  const initialIds = Array.isArray(configuration.coachPersonIds)
    ? configuration.coachPersonIds.filter(
        (id): id is string => typeof id === "string",
      )
    : [];
  const [mode, setMode] = useState(initialMode);
  const [ids, setIds] = useState<string[]>(
    initialMode === "selected"
      ? initialIds.filter((id) => coaches.some((person) => person.id === id))
      : [],
  );
  const [required, setRequired] = useState<number | null>(
    typeof configuration.requiredCoachCount === "number"
      ? configuration.requiredCoachCount
      : 1,
  );
  const [pick, setPick] = useState(
    configuration.customerCoachSelection !== false,
  );
  // A guest is there for the day: while every chosen coach runs each session,
  // choosing one more keeps it that way.
  const choose = (id: string, guest: boolean) => {
    if (ids.includes(id)) return;
    setIds([...ids, id]);
    if (guest && ids.length > 0 && required === ids.length) {
      setRequired(ids.length + 1);
    }
  };
  const unchoose = (id: string) => {
    const left = ids.filter((entry) => entry !== id);
    setIds(left);
    if (required !== null && required > left.length) {
      setRequired(Math.max(1, left.length));
    }
  };
  const addGuest = (
    <AddGuestCoach
      onAdded={(guest) => {
        setMode("selected");
        choose(guest.personId, true);
      }}
      size="sm"
    />
  );
  const problems: string[] = [];
  if (mode === "selected" && ids.length === 0)
    problems.push("Choose at least one coach.");
  const pool = mode === "selected" ? ids.length : everyCoach.length;
  if (required !== null && pool > 0 && required > pool) {
    problems.push("It can't need more coaches than can run it.");
  }
  const state = JSON.stringify({ mode, ids, required, pick });
  const [initial] = useState(state);
  const dirty = state !== initial;
  const { button, online, dialog } = useSectionSave({
    what: "Coaches",
    dirty: dirty && problems.length === 0,
    live,
    title,
    perform: (idempotencyKey) =>
      saveOfferingAction({
        itemId,
        configuration: {
          coachAssignmentMode: mode,
          coachPersonIds:
            mode === "selected" ? ids : everyCoach.map((coach) => coach.id),
          requiredCoachCount: required ?? 1,
          customerCoachSelection: pick,
        },
        idempotencyKey,
      }),
  });
  if (coaches.length === 0) {
    return (
      <div className="of-form">
        <p className="pt-quiet">
          No coach is on your team yet, so nobody can run it or be picked.
        </p>
        <div className="pt-actions">
          {canWrite ? addGuest : null}
          <Button href={hqHref("teamInvite")} size="sm" variant="secondary">
            Invite a coach
          </Button>
        </div>
      </div>
    );
  }
  const disabled = !canWrite;
  return (
    <form className="of-form" onSubmit={(event) => event.preventDefault()}>
      <RadioGroup
        aria-label="Who can run it"
        disabled={disabled}
        onValueChange={(value) =>
          setMode(value === "selected" ? "selected" : "all")
        }
        value={mode}
      >
        <RadioOption
          description={
            everyCoach.length === 0
              ? "Nobody has the coach role yet. Choose who runs it instead."
              : `${everyCoach.length} coach${everyCoach.length === 1 ? "" : "es"} today, and anyone who joins.`
          }
          disabled={everyCoach.length === 0}
          label="Every coach"
          value="all"
        />
        <RadioOption
          description="Pick by name, including a guest coach, director or manager."
          label="Chosen coaches"
          value="selected"
        />
      </RadioGroup>
      {mode === "selected" ? (
        <fieldset className="of-fieldset">
          <legend className="pt-label">Coaches</legend>
          {coaches.map((coach) => (
            <Checkbox
              checked={ids.includes(coach.id)}
              disabled={disabled}
              key={coach.id}
              label={
                coach.guest
                  ? `${coach.name} (Guest coach)`
                  : coach.role === "coach"
                    ? coach.name
                    : `${coach.name} (${roleLabel(coach.role)})`
              }
              onCheckedChange={(checked) =>
                checked ? choose(coach.id, coach.guest) : unchoose(coach.id)
              }
            />
          ))}
          {canWrite ? <div>{addGuest}</div> : null}
        </fieldset>
      ) : null}
      <Field
        hint="How many of them are on each session, and named on it."
        label="Coaches each session needs"
      >
        <NumberInput
          disabled={disabled}
          min={1}
          onValueChange={(value) =>
            setRequired(value === null ? null : Math.trunc(value))
          }
          value={required}
        />
      </Field>
      <Switch
        checked={pick}
        disabled={disabled}
        label="Players choose their coach"
        onCheckedChange={setPick}
      />
      {problems.length > 0 && dirty ? (
        <ul className="of-issues" role="alert">
          {problems.map((problem) => (
            <li key={problem}>{problem}</li>
          ))}
        </ul>
      ) : null}
      {canWrite ? (
        <SectionFooter online={online}>{button("Save coaches")}</SectionFooter>
      ) : null}
      {dialog}
    </form>
  );
}
