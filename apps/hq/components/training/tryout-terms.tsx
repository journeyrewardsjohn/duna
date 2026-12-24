"use client";

import { Checkbox, DatePicker, Field, Input, Select } from "@duna/ui/tideline";
import type { ProgramChoice, TermsForm, TryoutChoices } from "./tryout-model";

/**
 * What a tryout asks of a family besides turning up (TEAMS-HQ): who it is
 * for by birth date, how many places, the programs they can hope for, the
 * fee and the waiver. Everything here is optional; with none of it a player
 * signs up in one tap.
 */
export function TryoutTermsFields({
  value,
  onChange,
  choices,
  programId,
}: {
  readonly value: TermsForm;
  readonly onChange: (next: Partial<TermsForm>) => void;
  readonly choices: TryoutChoices;
  /** The tryout's own program, always a choice for the family. */
  readonly programId: string;
}) {
  const others = choices.programs.filter((item) => item.id !== programId);
  const toggle = (program: ProgramChoice, on: boolean) =>
    onChange({
      programIds: on
        ? [...value.programIds, program.id]
        : value.programIds.filter((id) => id !== program.id),
    });
  return (
    <>
      <fieldset className="tt-terms">
        <legend className="tt-terms__title">Who it&apos;s for</legend>
        <div className="tt-form__pair">
          <Field
            hint="The oldest player's birth date."
            label="Born on or after"
            optional
          >
            <DatePicker
              onValueChange={(bornFrom) => onChange({ bornFrom })}
              value={value.bornFrom}
            />
          </Field>
          <Field
            hint="The youngest player's birth date."
            label="Born on or before"
            optional
          >
            <DatePicker
              onValueChange={(bornTo) => onChange({ bornTo })}
              value={value.bornTo}
            />
          </Field>
        </div>
        <Field
          hint="Sign-up stops when they are taken. Leave empty for no limit."
          label="Places"
          optional
        >
          <Input
            inputMode="numeric"
            max={2000}
            min={1}
            onChange={(event) =>
              onChange({ capacity: event.currentTarget.value })
            }
            type="number"
            value={value.capacity}
          />
        </Field>
        {others.length > 0 ? (
          <div
            aria-labelledby="tt-interest"
            className="tt-interests"
            role="group"
          >
            <span className="tt-interests__title" id="tt-interest">
              Programs they can choose
            </span>
            <span className="tr-quiet">
              Families say which one they hope for. This program is always on
              the list.
            </span>
            {others.map((program) => (
              <Checkbox
                checked={value.programIds.includes(program.id)}
                key={program.id}
                label={program.title}
                onCheckedChange={(on) => toggle(program, on === true)}
              />
            ))}
          </div>
        ) : null}
      </fieldset>

      <fieldset className="tt-terms">
        <legend className="tt-terms__title">To register</legend>
        <div className="tt-form__pair">
          <Field
            hint="Leave empty for a free tryout."
            info="Families pay by card when they register. Their place is held while they pay. You refund from Money if they can't come."
            label={choices.currency ? `Fee (${choices.currency})` : "Fee"}
            optional
          >
            <Input
              inputMode="decimal"
              min={0}
              onChange={(event) => onChange({ fee: event.currentTarget.value })}
              placeholder="0.00"
              step="0.01"
              type="number"
              value={value.fee}
            />
          </Field>
          <Field
            hint={
              choices.waivers.length > 0
                ? "A parent or guardian signs for a junior."
                : "Add a waiver in Settings to ask for one here."
            }
            label="Waiver"
            optional
          >
            <Select
              disabled={choices.waivers.length === 0}
              onValueChange={(next) =>
                onChange({ waiverDocumentId: next ?? "none" })
              }
              options={[
                { value: "none", label: "No waiver" },
                ...choices.waivers.map((waiver) => ({
                  value: waiver.id,
                  label: waiver.title,
                })),
              ]}
              value={value.waiverDocumentId}
            />
          </Field>
        </div>
      </fieldset>
    </>
  );
}
