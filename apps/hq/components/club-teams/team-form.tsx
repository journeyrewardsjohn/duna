"use client";

import type { ClubTeamsDetail, ClubTeamsTeam } from "@duna/api";
import { report } from "@duna/observability";
import {
  Button,
  Dialog,
  DialogActions,
  DialogClose,
  DialogContent,
  Field,
  Input,
  Notice,
  Select,
  useAction,
} from "@duna/ui/tideline";
import { type FormEvent, useState } from "react";
import { saveTeamAction } from "@/app/(next)/(hq)/training/teams/actions";
import { unwrap } from "../money/money-action-result";
import { disciplineWords, genderWords, kindWords } from "./team-model";

const options = <Value extends string>(words: Record<Value, string>) =>
  (Object.entries(words) as [Value, string][]).map(([value, label]) => ({
    value,
    label,
  }));

/** Name, who it's for, and (only if the club wants one) a program. */
export function TeamForm({
  open,
  team,
  programs,
  onClose,
  onSaved,
}: {
  readonly open: boolean;
  readonly team?: ClubTeamsTeam;
  readonly programs: readonly { readonly id: string; readonly name: string }[];
  readonly onClose: () => void;
  readonly onSaved: (detail: ClubTeamsDetail) => void;
}) {
  return (
    <Dialog onOpenChange={(next) => !next && onClose()} open={open}>
      {open ? (
        <TeamFormContent onSaved={onSaved} programs={programs} team={team} />
      ) : null}
    </Dialog>
  );
}

function TeamFormContent({
  team,
  programs,
  onSaved,
}: {
  readonly team: ClubTeamsTeam | undefined;
  readonly programs: readonly { readonly id: string; readonly name: string }[];
  readonly onSaved: (detail: ClubTeamsDetail) => void;
}) {
  const [form, setForm] = useState({
    name: team?.name ?? "",
    kind: team?.kind ?? ("junior" as ClubTeamsTeam["kind"]),
    discipline: team?.discipline ?? ("indoor" as ClubTeamsTeam["discipline"]),
    gender: team?.gender ?? "",
    age: team?.ageLimit ? String(team.ageLimit) : "",
    level: team?.level ?? "",
    code: team?.externalCode ?? "",
    programId: team?.program?.id ?? "",
  });
  const [tried, setTried] = useState(false);
  const set = (change: Partial<typeof form>) =>
    setForm((current) => ({ ...current, ...change }));
  const age = Number(form.age);
  const errors = {
    name: form.name.trim() ? undefined : "Name the team.",
    age:
      form.age && !(Number.isInteger(age) && age >= 6 && age <= 23)
        ? "Use an age from 6 to 23."
        : undefined,
  };
  const save = useAction(
    async ({ idempotencyKey }) =>
      unwrap(
        await saveTeamAction({
          ...(team ? { teamId: team.id } : {}),
          name: form.name.trim(),
          kind: form.kind,
          discipline: form.discipline,
          ...(form.gender
            ? { gender: form.gender as NonNullable<ClubTeamsTeam["gender"]> }
            : {}),
          ...(form.age ? { ageLimit: age } : {}),
          level: form.level,
          externalCode: form.code,
          ...(form.programId ? { programId: form.programId } : {}),
          idempotencyKey,
        }),
      ),
    {
      messages: { success: team ? "Team saved" : "Team added" },
      onSuccess: onSaved,
      report: (error) => report(error, { event: "hq.club_teams.save_failed" }),
    },
  );
  const submit = (event: FormEvent) => {
    event.preventDefault();
    setTried(true);
    if (!errors.name && !errors.age) void save.run();
  };
  return (
    <DialogContent title={team ? `Edit ${team.name}` : "Add a team"}>
      <form className="ct-form" noValidate onSubmit={submit}>
        <div className="ct-form__grid">
          <Field error={tried ? errors.name : undefined} label="Team name">
            <Input
              autoComplete="off"
              maxLength={80}
              onChange={(event) => set({ name: event.currentTarget.value })}
              placeholder="15 Gold"
              required
              value={form.name}
            />
          </Field>
          <Field label="Kind">
            <Select
              onValueChange={(kind) =>
                set({ kind: (kind ?? "junior") as ClubTeamsTeam["kind"] })
              }
              options={options(kindWords)}
              value={form.kind}
            />
          </Field>
          <Field
            error={tried ? errors.age : undefined}
            label="Age limit"
            optional
          >
            <Input
              autoComplete="off"
              inputMode="numeric"
              maxLength={2}
              onChange={(event) =>
                set({ age: event.currentTarget.value.replaceAll(/\D/g, "") })
              }
              placeholder="15"
              value={form.age}
            />
          </Field>
          <Field label="Players" optional>
            <Select
              onValueChange={(gender) => set({ gender: gender ?? "" })}
              options={[
                { value: "", label: "Not said" },
                ...options(genderWords),
              ]}
              value={form.gender}
            />
          </Field>
          <Field label="Plays">
            <Select
              onValueChange={(discipline) =>
                set({
                  discipline: (discipline ??
                    "indoor") as ClubTeamsTeam["discipline"],
                })
              }
              options={options(disciplineWords)}
              value={form.discipline}
            />
          </Field>
          <Field label="Level" optional>
            <Input
              autoComplete="off"
              maxLength={40}
              onChange={(event) => set({ level: event.currentTarget.value })}
              placeholder="Elite"
              value={form.level}
            />
          </Field>
          <Field
            info="Your governing body's code for this team, if it has one."
            label="Team code"
            optional
          >
            <Input
              autoComplete="off"
              maxLength={32}
              onChange={(event) => set({ code: event.currentTarget.value })}
              value={form.code}
            />
          </Field>
          {programs.length ? (
            <Field
              info="A team doesn't need a program. Following one ties it to that program's practices."
              label="Program"
              optional
            >
              <Select
                onValueChange={(programId) =>
                  set({ programId: programId ?? "" })
                }
                options={[
                  { value: "", label: "No program" },
                  ...programs.map(({ id, name }) => ({
                    value: id,
                    label: name,
                  })),
                ]}
                value={form.programId}
              />
            </Field>
          ) : null}
        </div>
        {save.status === "error" ? (
          <Notice role="alert" tone="danger">
            {save.error instanceof Error
              ? save.error.message
              : "The team wasn't saved. Try that again."}
          </Notice>
        ) : null}
        <DialogActions>
          <DialogClose>Cancel</DialogClose>
          <Button loading={save.pending} type="submit" variant="primary">
            {team ? "Save team" : "Add team"}
          </Button>
        </DialogActions>
      </form>
    </DialogContent>
  );
}
