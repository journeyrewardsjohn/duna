"use client";

import { report } from "@duna/observability";
import { Button, Field, Input, Select, useConfirm } from "@duna/ui/tideline";
import { useRouter } from "next/navigation";
import { useState } from "react";
import {
  updateLegalAddressAction,
  updateTimeZoneAction,
} from "@/app/(next)/(hq)/settings/actions";
import {
  addressLine,
  type AddressProblems,
  addressProblems,
  type LegalAddress,
  timeZoneLabel,
  timeZoneOptions,
} from "./settings-model";
import { unwrap } from "./settings-result";

/**
 * The club's time zone: the value now, a choice, ONE save. Saving asks
 * first (it moves how every time in HQ reads) and is confirmed in place.
 */
export function TimeZoneForm({
  value,
  canChange,
  organization,
}: {
  readonly value: string;
  readonly canChange: boolean;
  readonly organization: string;
}) {
  const router = useRouter();
  const confirm = useConfirm();
  const [zone, setZone] = useState(value);
  const [saved, setSaved] = useState(value);
  const changed = zone !== saved;

  const save = () =>
    void confirm
      .run({
        tier: "confirm",
        title: `Use ${timeZoneLabel(zone)} for ${organization}?`,
        description:
          "Schedules, bookings and messages in HQ show times in this zone. Each place keeps its own time zone for its sessions.",
        verb: "Change time zone",
        cancelLabel: `Keep ${timeZoneLabel(saved)}`,
        agentConfirm: `Changes the club's time zone to ${zone}`,
        perform: async ({ idempotencyKey }) =>
          unwrap(
            await updateTimeZoneAction({ timeZone: zone, idempotencyKey }),
          ),
        success: `Time zone changed to ${timeZoneLabel(zone)}`,
        report,
      })
      .then((outcome) => {
        if (outcome.status === "done") {
          setSaved(zone);
          router.refresh();
        }
      });

  return (
    <form
      aria-label="Time zone"
      className="st-form"
      onSubmit={(event) => {
        event.preventDefault();
        if (changed) save();
      }}
    >
      <p className="st-value">
        <span className="st-value__label">Now</span>
        {timeZoneLabel(saved)}
      </p>
      {canChange ? (
        <>
          <Field label="Time zone">
            <Select
              onValueChange={(next) => next && setZone(next)}
              options={timeZoneOptions(saved).map((option) => ({
                value: option,
                label: timeZoneLabel(option),
              }))}
              value={zone}
            />
          </Field>
          <div className="st-actions">
            <Button disabled={!changed} type="submit" variant="primary">
              Save time zone
            </Button>
          </div>
        </>
      ) : (
        <p className="st-quiet">
          Only an owner or manager of {organization} can change the time zone.
        </p>
      )}
      {confirm.dialog}
    </form>
  );
}

const fields: readonly {
  readonly key: keyof LegalAddress;
  readonly label: string;
  readonly optional?: boolean;
  readonly autoComplete: string;
  readonly hint?: string;
}[] = [
  {
    key: "legalName",
    label: "Legal business name",
    optional: true,
    autoComplete: "organization",
    hint: "As registered, if it differs from the club's name.",
  },
  {
    key: "addressLine1",
    label: "Street address",
    autoComplete: "address-line1",
  },
  {
    key: "addressLine2",
    label: "Suite, unit or floor",
    optional: true,
    autoComplete: "address-line2",
  },
  { key: "locality", label: "City or town", autoComplete: "address-level2" },
  {
    key: "administrativeArea",
    label: "State or region",
    autoComplete: "address-level1",
  },
  { key: "postalCode", label: "Postal code", autoComplete: "postal-code" },
  {
    key: "countryCode",
    label: "Country",
    autoComplete: "country",
    hint: "Two letters, like US or CA.",
  },
];

/**
 * The legal name and address: shown as they are, edited in one form with
 * ONE save, confirmed first (it prints on receipts and decides sales tax).
 */
export function LegalAddressForm({
  value,
  canChange,
  organization,
}: {
  readonly value: LegalAddress;
  readonly canChange: boolean;
  readonly organization: string;
}) {
  const router = useRouter();
  const confirm = useConfirm();
  const [saved, setSaved] = useState(value);
  const [draft, setDraft] = useState(value);
  const [editing, setEditing] = useState(false);
  const [problems, setProblems] = useState<AddressProblems>({});
  const current = addressLine(saved);
  const changed = (Object.keys(draft) as (keyof LegalAddress)[]).some(
    (key) => draft[key].trim() !== saved[key].trim(),
  );

  const save = () => {
    const found = addressProblems(draft);
    setProblems(found);
    if (Object.keys(found).length) return;
    const next = addressLine(draft) ?? "";
    void confirm
      .run({
        tier: "confirm",
        title: "Save the legal name and address?",
        description: `Receipts show ${
          draft.legalName.trim() || organization
        }, ${next}. Duna uses this address for sales tax where a sale has no place of its own.`,
        verb: "Save legal address",
        cancelLabel: "Keep editing",
        agentConfirm: "Saves the club's legal name and address",
        perform: async ({ idempotencyKey }) =>
          unwrap(
            await updateLegalAddressAction({ address: draft, idempotencyKey }),
          ),
        success: "Legal name and address saved",
        report,
      })
      .then((outcome) => {
        if (outcome.status === "done") {
          setSaved(draft);
          setEditing(false);
          router.refresh();
        }
      });
  };

  return (
    <form
      aria-label="Legal name and address"
      className="st-form"
      noValidate
      onSubmit={(event) => {
        event.preventDefault();
        if (changed) save();
      }}
    >
      <p className="st-value">
        <span className="st-value__label">Now</span>
        {current ? (
          <>
            {saved.legalName ? <span>{saved.legalName}</span> : null}
            <span>{current}</span>
          </>
        ) : (
          "Not added yet. Receipts and sales tax need it."
        )}
      </p>
      {!canChange ? (
        <p className="st-quiet">
          Only an owner of {organization} can change the legal address.
        </p>
      ) : !editing ? (
        <div className="st-actions">
          <Button onClick={() => setEditing(true)} variant="secondary">
            {current ? "Change legal address" : "Add legal address"}
          </Button>
        </div>
      ) : (
        <>
          <div className="st-grid">
            {fields.map((field) => (
              <Field
                className={
                  field.key === "legalName" || field.key === "addressLine1"
                    ? "st-grid__wide"
                    : undefined
                }
                error={problems[field.key]}
                hint={field.hint}
                key={field.key}
                label={field.label}
                optional={field.optional}
              >
                <Input
                  autoComplete={field.autoComplete}
                  maxLength={field.key === "countryCode" ? 2 : 180}
                  onValueChange={(next) => {
                    setDraft((before) => ({
                      ...before,
                      [field.key]: String(next ?? ""),
                    }));
                    if (problems[field.key]) {
                      setProblems((before) => ({
                        ...before,
                        [field.key]: undefined,
                      }));
                    }
                  }}
                  value={draft[field.key]}
                />
              </Field>
            ))}
          </div>
          <div className="st-actions">
            <Button
              onClick={() => {
                setDraft(saved);
                setProblems({});
                setEditing(false);
              }}
              variant="ghost"
            >
              Cancel
            </Button>
            <Button disabled={!changed} type="submit" variant="primary">
              Save legal address
            </Button>
          </div>
        </>
      )}
      {confirm.dialog}
    </form>
  );
}
