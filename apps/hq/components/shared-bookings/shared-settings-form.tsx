"use client";

/**
 * Settings › Shared bookings and open matches: the switch for shared
 * payment, the time an owner has after a failed charge, the three open-match
 * timers, what Duna fixes for every club (read-only), and the rule as
 * players will read it with these values, redrawn as they change. ONE save,
 * confirmed first. A role without `payments:write` reads the same facts and
 * is told who can change them.
 */
import { SHARED_BOOKING_RULES_PATH } from "@duna/core";
import { report } from "@duna/observability";
import {
  Button,
  Field,
  Notice,
  NumberInput,
  Switch,
  useConfirm,
} from "@duna/ui/tideline";
import { useRouter } from "next/navigation";
import { useMemo, useState } from "react";
import { unwrap } from "../money/money-action-result";
import { saveSharedSettingsAction } from "./actions";
import {
  adjustments,
  changedSettings,
  draftOf,
  draftProblems,
  graceField,
  openMatchFields,
  rulePreview,
  settingsOf,
  timerHint,
  type SettingsDraft,
  type SharedSettings,
  type TimerField,
} from "./shared-model";
import "./shared-bookings.css";

const hours = (count: number) => `${count} ${count === 1 ? "hour" : "hours"}`;

export function SharedSettingsForm({
  value,
  canChange,
  organization,
  publicOrigin,
}: {
  readonly value: SharedSettings;
  readonly canChange: boolean;
  readonly organization: string;
  /** Where the public rules page lives (duna.coach). */
  readonly publicOrigin: string;
}) {
  const router = useRouter();
  const confirm = useConfirm();
  const [saved, setSaved] = useState(value);
  const [draft, setDraft] = useState<SettingsDraft>(() => draftOf(value));
  const [touched, setTouched] = useState(false);
  const problems = draftProblems(draft);
  const next = useMemo(() => settingsOf(draft, saved), [draft, saved]);
  const changes = changedSettings(next, saved);
  const changed = Object.keys(changes).length > 0;
  const blocked = Object.keys(problems).length > 0;
  const preview = rulePreview(next);
  const notes = adjustments(draft, next);

  const set = <Key extends keyof SettingsDraft>(
    key: Key,
    entry: SettingsDraft[Key],
  ) => setDraft((current) => ({ ...current, [key]: entry }));

  const save = () => {
    setTouched(true);
    if (blocked || !changed) return;
    void confirm
      .run({
        tier: "confirm",
        title: `Change how shared bookings work at ${organization}?`,
        description:
          "New bookings and open matches follow these values from now on. Bookings already made keep the terms their owner agreed to.",
        affected: next.sharedPaymentEnabled
          ? "Players can share the cost of a court."
          : "Players can no longer share the cost of a court; the person who books pays in full.",
        verb: "Save these settings",
        cancelLabel: "Keep the current ones",
        agentConfirm: `Changes ${organization}'s shared-booking settings`,
        perform: async ({ idempotencyKey }) =>
          unwrap(await saveSharedSettingsAction({ changes, idempotencyKey })),
        success: "Shared booking settings saved",
        report,
      })
      .then((outcome) => {
        if (outcome.status === "done") {
          setSaved(outcome.result);
          setDraft(draftOf(outcome.result));
          setTouched(false);
          router.refresh();
        }
      });
  };

  const timer = (field: TimerField) => (
    <Field
      error={touched ? problems[field.key] : undefined}
      hint={`${field.help} ${timerHint(field, saved.defaults)}`}
      key={field.key}
      label={field.label}
    >
      <NumberInput
        decrementLabel={`One hour less: ${field.label}`}
        disabled={!canChange}
        incrementLabel={`One hour more: ${field.label}`}
        max={field.max}
        min={field.min}
        onValueChange={(entry) =>
          set(field.key, entry === null ? null : Math.trunc(entry))
        }
        step={1}
        value={draft[field.key]}
      />
    </Field>
  );

  return (
    <form
      aria-label="Shared bookings and open matches"
      className="st-form sbk-settings"
      data-testid="shared-settings"
      onSubmit={(event) => {
        event.preventDefault();
        save();
      }}
    >
      {canChange ? null : (
        <Notice tone="info">
          You can read these settings. Only a person whose role manages payments
          for {organization} can change them.
        </Notice>
      )}

      <div className="sbk-settings__group">
        <h3 className="sbk-h3">Sharing the cost of a court</h3>
        <Switch
          checked={draft.sharedPaymentEnabled}
          description={`Players can share a court's cost; the person who books agrees to cover any share still unpaid at the deadline. Duna's default is ${saved.defaults.sharedPaymentEnabled ? "on" : "off"}.`}
          disabled={!canChange}
          label="Offer shared payment"
          onCheckedChange={(checked) =>
            set("sharedPaymentEnabled", checked === true)
          }
        />
        {timer(graceField)}
      </div>

      <div className="sbk-settings__group">
        <h3 className="sbk-h3">Open matches: holding a court</h3>
        <div className="sbk-settings__grid">{openMatchFields.map(timer)}</div>
        {notes.map((note) => (
          <p className="st-quiet" key={note} role="status">
            {note}
          </p>
        ))}
      </div>

      <div className="sbk-settings__group">
        <h3 className="sbk-h3">The same at every club</h3>
        <dl className="sbk-fixed">
          <div>
            <dt>Players pay their share by</dt>
            <dd>
              {hours(saved.fixed.shareDeadlineHoursAfterEnd)} after the booking
              ends
            </dd>
          </div>
          <div>
            <dt>A share can still be paid late for</dt>
            <dd>{saved.fixed.lateShareWindowDays} days</dd>
          </div>
          <div>
            <dt>Final reminder</dt>
            <dd>
              {saved.fixed.finalReminderMinutesBeforeDeadline} minutes before
              the deadline
            </dd>
          </div>
        </dl>
        <p className="st-quiet">Duna sets these; a club cannot change them.</p>
      </div>

      <section aria-labelledby="sbk-preview" className="sbk-preview">
        <h3 className="sbk-h3" id="sbk-preview">
          What players will read
        </h3>
        <p aria-live="polite" className="sbk-preview__state">
          {next.sharedPaymentEnabled
            ? "Shared payment is offered at checkout."
            : "Shared payment is not offered: checkout says the club does not offer it, and the person who books pays in full."}
        </p>
        <dl
          className="sbk-preview__rules"
          data-testid="shared-settings-preview"
        >
          {preview.map((entry) => (
            <div key={entry.question}>
              <dt>{entry.question}</dt>
              <dd>{entry.answer}</dd>
            </div>
          ))}
        </dl>
        <a
          className="sbk-link"
          href={`${publicOrigin}${SHARED_BOOKING_RULES_PATH}`}
          rel="noreferrer"
          target="_blank"
        >
          Read all the rules players see
        </a>
      </section>

      {canChange ? (
        <div className="st-actions st-actions--bar">
          {changed ? (
            <Button
              onClick={() => {
                setDraft(draftOf(saved));
                setTouched(false);
              }}
              variant="ghost"
            >
              Discard changes
            </Button>
          ) : null}
          <Button disabled={!changed} type="submit" variant="primary">
            Save shared booking settings
          </Button>
        </div>
      ) : null}
      {confirm.dialog}
    </form>
  );
}
