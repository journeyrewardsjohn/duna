"use client";

import { type FormEvent, useState, useEffect } from "react";
import { Button } from "../button/button";
import {
  Dialog,
  DialogActions,
  DialogClose,
  DialogContent,
} from "../dialog/dialog";
import { Field, Input } from "../field/field";
import { Select } from "../select/select";
import { Checkbox } from "../toggles/toggles";
import {
  formOf,
  formProblems,
  type PersonForm,
  personFrom,
  type RosterPersonValue,
  rosterRoles,
} from "./roster-core";

const commitments = [
  { value: "", label: "Not said" },
  { value: "uncommitted", label: "Not committed" },
  { value: "committed", label: "Committed" },
  { value: "signed", label: "Signed" },
];

export interface RosterPersonDialogProps {
  open: boolean;
  /** Absent: someone new. */
  person?: RosterPersonValue;
  teamName: string;
  /** A junior's invitation goes to a parent, never to them. */
  junior: boolean;
  /** Email is asked for somewhere else, such as in an invitation. */
  hideContact?: boolean;
  /** Someone the club already has: their name is theirs to change. */
  lockName?: boolean;
  newId: () => string;
  /** May return a promise: the dialog closes once it settles. */
  onSave: (person: RosterPersonValue) => unknown;
  onRemove?: () => void;
  onClose: () => void;
}

/** One person on a roster: everything a club tracks about them, one form. */
export function RosterPersonDialog({
  open,
  ...props
}: RosterPersonDialogProps) {
  // Asks before closing only once something was changed.
  const [changed, setChanged] = useState(false);
  useEffect(() => {
    if (!open) setChanged(false);
  }, [open]);
  return (
    <Dialog
      holdsInput={changed}
      onOpenChange={(next) => {
        if (!next) props.onClose();
      }}
      open={open}
    >
      {open ? (
        <PersonFormContent
          key={props.person?.id ?? "new"}
          {...props}
          onChanged={() => setChanged(true)}
        />
      ) : null}
    </Dialog>
  );
}

function PersonFormContent({
  person,
  teamName,
  junior,
  hideContact = false,
  lockName = false,
  newId,
  onSave,
  onRemove,
  onClose,
  onChanged,
}: Omit<RosterPersonDialogProps, "open"> & { onChanged: () => void }) {
  const [form, setForm] = useState<PersonForm>(() => formOf(person));
  const [tried, setTried] = useState(false);
  const [saving, setSaving] = useState(false);
  const errors = tried ? formProblems(form) : {};
  const set = (change: Partial<PersonForm>) => {
    onChanged();
    setForm((current) => ({ ...current, ...change }));
  };
  const text = (field: keyof PersonForm) => ({
    autoComplete: "off",
    onChange: (event: { currentTarget: { value: string } }) =>
      set({ [field]: event.currentTarget.value }),
    value: form[field] as string,
  });
  const player = form.role === "player";
  const committed =
    form.commitment === "committed" || form.commitment === "signed";

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setTried(true);
    if (Object.keys(formProblems(form)).length || saving) return;
    setSaving(true);
    try {
      await onSave(personFrom(form, person ?? { id: newId() }));
      onClose();
    } catch {
      // The caller said what went wrong; what was typed stays.
      setSaving(false);
    }
  };

  return (
    <DialogContent
      description={teamName}
      title={person ? person.name : "Add a person"}
    >
      <form className="td-rosterform" noValidate onSubmit={submit}>
        <div className="td-rosterform__grid">
          {lockName ? null : (
            <Field
              className="td-rosterform__wide"
              error={errors.name}
              label="Name"
            >
              <Input required {...text("name")} />
            </Field>
          )}
          <Field label="Role">
            <Select
              onValueChange={(role) =>
                set({ role: (role ?? "player") as PersonForm["role"] })
              }
              options={rosterRoles}
              value={form.role}
            />
          </Field>
          {player ? (
            <>
              <Field error={errors.jersey} label="Jersey number" optional>
                <Input inputMode="numeric" maxLength={2} {...text("jersey")} />
              </Field>
              <Field label="Position" optional>
                <Input
                  maxLength={40}
                  placeholder="Setter"
                  {...text("position")}
                />
              </Field>
              <Field
                error={errors.graduationYear}
                label="High school class"
                optional
              >
                <Input
                  inputMode="numeric"
                  maxLength={4}
                  placeholder="2029"
                  {...text("graduationYear")}
                />
              </Field>
              <Field label="High school" optional>
                <Input maxLength={160} {...text("highSchool")} />
              </Field>
              <Field label="College" optional>
                <Select
                  onValueChange={(commitment) =>
                    set({ commitment: commitment ?? "" })
                  }
                  options={commitments}
                  value={form.commitment}
                />
              </Field>
              {committed ? (
                <Field label="Which college">
                  <Input maxLength={160} {...text("college")} />
                </Field>
              ) : null}
            </>
          ) : null}
        </div>
        {hideContact ? null : (
          <div className="td-rosterform__grid">
            {player && junior ? (
              <>
                <Field label="Parent or guardian" optional>
                  <Input maxLength={120} {...text("parentName")} />
                </Field>
                <Field
                  error={errors.parentEmail}
                  hint="Their invitation goes here"
                  info="Players under 18 are invited through a parent or guardian. Duna never emails a junior for a club."
                  label="Parent email"
                  optional
                >
                  <Input type="email" {...text("parentEmail")} />
                </Field>
              </>
            ) : (
              <Field
                className="td-rosterform__wide"
                error={errors.playerEmail}
                label="Email"
                optional
              >
                <Input type="email" {...text("playerEmail")} />
              </Field>
            )}
          </div>
        )}
        {player ? (
          <Checkbox
            checked={form.isCaptain}
            label="Team captain"
            onCheckedChange={(checked) => set({ isCaptain: checked === true })}
          />
        ) : null}
        <DialogActions>
          {onRemove ? (
            <Button
              className="td-rosterform__remove"
              onClick={onRemove}
              variant="ghost"
            >
              Remove from team
            </Button>
          ) : null}
          <DialogClose>Cancel</DialogClose>
          <Button loading={saving} type="submit" variant="primary">
            {person ? "Save changes" : "Add person"}
          </Button>
        </DialogActions>
      </form>
    </DialogContent>
  );
}
