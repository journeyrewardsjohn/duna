"use client";

import type { OperatorWorkspace } from "@duna/api";
import { formatMoney } from "@duna/core";
import { Icon } from "@duna/ui/icons";
import { report } from "@duna/observability";
import {
  Button,
  Chip,
  Choice,
  DatePicker,
  DateRangePicker,
  Field,
  IconButton,
  Input,
  MoneyInput,
  RadioGroup,
  RadioOption,
  SearchField,
  Segmented,
  Select,
  useAction,
  useConfirm,
  useLeaveGuard,
} from "@duna/ui/tideline";
import { useRouter } from "next/navigation";
import { useMemo, useState } from "react";
import { createRatePlanAction } from "./place-actions";
import { unwrap } from "./setup-result";

type RatePlan = OperatorWorkspace["ratePlans"][number];
type Person = OperatorWorkspace["people"][number];

const weekdayNames = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const unitOptions = [
  { value: "30", label: "Per 30 minutes" },
  { value: "60", label: "Per hour" },
  { value: "90", label: "Per 90 minutes" },
  { value: "120", label: "Per 2 hours" },
];

/** "$40.00 / 60 min": a plan's public price. */
export function ratePlanPrice(rate: RatePlan): string {
  return `${formatMoney(rate.nonMemberAmountMinor ?? rate.baseAmountMinor, rate.currency)} / ${rate.rateUnitMinutes} min`;
}

/** The prices that apply at a place: each plan, its courts and who it is for. */
export function RatePlanList({
  plans,
  courtNames,
}: {
  readonly plans: readonly RatePlan[];
  readonly courtNames: ReadonlyMap<string, string>;
}) {
  if (plans.length === 0) {
    return (
      <p className="setup-quiet">
        No court prices yet. A court needs a price before it can be booked.
      </p>
    );
  }
  return (
    <ul className="pl-rows" aria-label="Court prices">
      {plans.map((rate) => (
        <li className="pl-row" key={rate.id}>
          <span className="pl-row__main">
            <strong>{rate.name}</strong>
            <span className="td-meta">
              {rate.courtIds
                .map((id) => courtNames.get(id))
                .filter(Boolean)
                .join(", ") || "No courts here"}{" "}
              ·{" "}
              {rate.audience === "selected-users"
                ? `${rate.eligiblePersonIds.length} chosen people`
                : "Everyone"}
            </span>
          </span>
          <span className="pl-row__value td-num">{ratePlanPrice(rate)}</span>
          {rate.memberAmountMinor !== undefined &&
          rate.memberAmountMinor !== null ? (
            <Chip kind="taxonomy">
              {`Members ${formatMoney(rate.memberAmountMinor, rate.currency)}`}
            </Chip>
          ) : null}
        </li>
      ))}
    </ul>
  );
}

interface PlanDraft {
  name: string;
  unit: string;
  base: number | null;
  publicPrice: number | null;
  member: number | null;
  courtIds: string[];
  weekdays: number[];
  coverage: "ongoing" | "range" | "specific";
  range: [string, string] | null;
  dates: string[];
  dateDraft: string | null;
  audience: "everyone" | "selected-users";
  people: string[];
}

/** What still stops a plan from saving. Pure. */
export function planProblems(draft: PlanDraft): string[] {
  const problems: string[] = [];
  if (!draft.name.trim()) problems.push("Name the price.");
  if (draft.base === null || draft.base < 0)
    problems.push("Set the base price.");
  if (draft.courtIds.length === 0) problems.push("Choose at least one court.");
  if (draft.weekdays.length === 0) problems.push("Choose at least one day.");
  if (draft.coverage === "range" && !draft.range)
    problems.push("Choose the first and last date.");
  if (draft.coverage === "specific" && draft.dates.length === 0)
    problems.push("Add at least one date.");
  if (draft.audience === "selected-users" && draft.people.length === 0)
    problems.push("Choose who the price is for.");
  return problems;
}

/**
 * A new court price: name, prices (base, public, member), the courts, days
 * and dates it covers, and who qualifies. Saved after a confirmation that
 * restates it; when several prices apply, the player gets the lowest.
 */
export function RatePlanBuilder({
  courts,
  people,
  currency,
}: {
  readonly courts: readonly { readonly id: string; readonly name: string }[];
  readonly people: readonly Person[];
  readonly currency: string;
}) {
  const router = useRouter();
  const confirm = useConfirm();
  const empty: PlanDraft = {
    name: "",
    unit: "60",
    base: null,
    publicPrice: null,
    member: null,
    courtIds: courts.map((court) => court.id),
    weekdays: [0, 1, 2, 3, 4, 5, 6],
    coverage: "ongoing",
    range: null,
    dates: [],
    dateDraft: null,
    audience: "everyone",
    people: [],
  };
  const [draft, setDraft] = useState<PlanDraft>(empty);
  const [query, setQuery] = useState("");
  const [tried, setTried] = useState(false);
  const dirty = JSON.stringify(draft) !== JSON.stringify(empty);
  useLeaveGuard(dirty);
  const problems = planProblems(draft);
  const set = <K extends keyof PlanDraft>(key: K, value: PlanDraft[K]) =>
    setDraft((current) => ({ ...current, [key]: value }));
  const toggle = <T,>(list: readonly T[], value: T) =>
    list.includes(value)
      ? list.filter((item) => item !== value)
      : [...list, value];
  const shownPeople = useMemo(() => {
    const words = query.trim().toLowerCase();
    return people
      .filter(
        (person) =>
          person.status === "active" &&
          (!words ||
            person.displayName.toLowerCase().includes(words) ||
            person.email?.toLowerCase().includes(words)),
      )
      .slice(0, 12);
  }, [people, query]);
  const money = (minor: number | null) =>
    minor === null ? "" : formatMoney(minor, currency);

  const save = useAction(
    async ({ idempotencyKey }) => {
      const outcome = await confirm.run({
        tier: "confirm",
        title: `Add the price "${draft.name.trim()}"?`,
        description: `${money(draft.publicPrice ?? draft.base)} ${unitOptions.find((option) => option.value === draft.unit)?.label.toLowerCase()} on ${draft.courtIds.length} court${draft.courtIds.length === 1 ? "" : "s"}, for ${draft.audience === "everyone" ? "everyone" : `${draft.people.length} chosen people`}.`,
        affected:
          "Applies to new bookings. When several prices apply, each player gets the lowest they qualify for.",
        verb: "Add price",
        cancelLabel: "Keep editing",
        agentConfirm: `Adds the court price ${draft.name.trim()}`,
        perform: async () =>
          unwrap(
            await createRatePlanAction(
              {
                name: draft.name.trim(),
                baseAmountMinor: draft.base ?? 0,
                nonMemberAmountMinor: draft.publicPrice ?? undefined,
                memberAmountMinor: draft.member ?? undefined,
                rateUnitMinutes: Number(draft.unit),
                audience: draft.audience,
                weekdays: [...draft.weekdays].sort(),
                startsOn:
                  draft.coverage === "range" ? draft.range?.[0] : undefined,
                endsOn:
                  draft.coverage === "range" ? draft.range?.[1] : undefined,
                specificDates: draft.coverage === "specific" ? draft.dates : [],
                courtIds: draft.courtIds,
                eligiblePersonIds:
                  draft.audience === "selected-users" ? draft.people : [],
              },
              idempotencyKey,
            ),
          ),
        success: `${draft.name.trim()} added`,
        report,
      });
      return outcome.status;
    },
    {
      onSuccess: (status) => {
        if (status !== "done") return;
        setDraft(empty);
        setTried(false);
        router.refresh();
      },
    },
  );

  if (courts.length === 0) {
    return (
      <p className="setup-quiet">
        Add a court first, then give it a price here.
      </p>
    );
  }

  return (
    <form
      aria-label="New court price"
      className="pl-form pl-form--inset"
      noValidate
      onSubmit={(event) => {
        event.preventDefault();
        setTried(true);
        if (problems.length === 0) void save.run();
      }}
    >
      {confirm.dialog}
      <div className="pl-grid">
        <Field label="Name">
          <Input
            maxLength={80}
            onChange={(event) => set("name", event.currentTarget.value)}
            placeholder="Weekday mornings"
            value={draft.name}
          />
        </Field>
        <Field label="Charged">
          <Select
            onValueChange={(next) => set("unit", next ?? "60")}
            options={unitOptions}
            value={draft.unit}
          />
        </Field>
        <Field hint="Used whenever no other price applies" label="Base price">
          <MoneyInput
            currency={currency}
            onValueChange={(minor) => set("base", minor)}
            value={draft.base}
          />
        </Field>
        <Field
          hint="For people who aren't members"
          label="Public price"
          optional
        >
          <MoneyInput
            currency={currency}
            onValueChange={(minor) => set("publicPrice", minor)}
            value={draft.publicPrice}
          />
        </Field>
        <Field hint="For active members" label="Member price" optional>
          <MoneyInput
            currency={currency}
            onValueChange={(minor) => set("member", minor)}
            value={draft.member}
          />
        </Field>
      </div>
      <fieldset className="pl-fieldset">
        <legend className="td-label">Courts</legend>
        <div className="pl-checks">
          {courts.map((court) => (
            <Choice
              variant="row"
              checked={draft.courtIds.includes(court.id)}
              key={court.id}
              label={court.name}
              onCheckedChange={() =>
                set("courtIds", toggle(draft.courtIds, court.id))
              }
            />
          ))}
        </div>
      </fieldset>
      <fieldset className="pl-fieldset">
        <legend className="td-label">Days</legend>
        <div className="pl-days" role="group" aria-label="Days of the week">
          {weekdayNames.map((day, weekday) => (
            <Button
              aria-pressed={draft.weekdays.includes(weekday)}
              key={day}
              onClick={() => set("weekdays", toggle(draft.weekdays, weekday))}
              size="sm"
              variant={
                draft.weekdays.includes(weekday) ? "primary" : "secondary"
              }
            >
              {day}
            </Button>
          ))}
        </div>
      </fieldset>
      <Field label="Dates">
        <Segmented
          onValueChange={(next) =>
            set("coverage", (next ?? "ongoing") as PlanDraft["coverage"])
          }
          options={[
            { value: "ongoing", label: "Ongoing" },
            { value: "range", label: "Date range" },
            { value: "specific", label: "Certain dates" },
          ]}
          value={draft.coverage}
        />
      </Field>
      {draft.coverage === "range" ? (
        <DateRangePicker
          endLabel="Last date"
          onValueChange={(range) => set("range", range)}
          startLabel="First date"
          value={draft.range}
        />
      ) : null}
      {draft.coverage === "specific" ? (
        <div className="pl-dates">
          <div className="pl-actions">
            <DatePicker
              aria-label="Date to add"
              onValueChange={(date) => set("dateDraft", date)}
              value={draft.dateDraft}
            />
            <Button
              disabled={!draft.dateDraft}
              onClick={() => {
                if (!draft.dateDraft || draft.dates.includes(draft.dateDraft))
                  return;
                setDraft((current) => ({
                  ...current,
                  dates: [...current.dates, current.dateDraft!].sort(),
                  dateDraft: null,
                }));
              }}
              size="sm"
              variant="secondary"
            >
              Add date
            </Button>
          </div>
          {draft.dates.length > 0 ? (
            <ul className="pl-chips" aria-label="Chosen dates">
              {draft.dates.map((date) => (
                <li key={date}>
                  <Chip kind="taxonomy">{date}</Chip>
                  <IconButton
                    label={`Remove ${date}`}
                    onClick={() =>
                      set(
                        "dates",
                        draft.dates.filter((item) => item !== date),
                      )
                    }
                    size="sm"
                  >
                    <Icon name="close" size="inline" />
                  </IconButton>
                </li>
              ))}
            </ul>
          ) : null}
        </div>
      ) : null}
      <Field label="Who it's for">
        <RadioGroup
          onValueChange={(next) =>
            set("audience", next as PlanDraft["audience"])
          }
          value={draft.audience}
        >
          <RadioOption
            description="Anyone who can book the courts"
            label="Everyone"
            value="everyone"
          />
          <RadioOption
            description="Only the people you choose"
            label="Chosen people"
            value="selected-users"
          />
        </RadioGroup>
      </Field>
      {draft.audience === "selected-users" ? (
        <div className="pl-people">
          <SearchField
            label="Find people"
            onValueChange={setQuery}
            placeholder="Find players, members and staff"
            value={query}
          />
          <div className="pl-checks">
            {shownPeople.map((person) => (
              <Choice
                variant="row"
                checked={draft.people.includes(person.personId)}
                description={person.membershipName ?? undefined}
                key={person.personId}
                label={person.displayName}
                onCheckedChange={() =>
                  set("people", toggle(draft.people, person.personId))
                }
              />
            ))}
          </div>
          <p className="td-meta">{draft.people.length} chosen</p>
        </div>
      ) : null}
      {tried && problems.length > 0 ? (
        <ul className="pl-error" role="status">
          {problems.map((problem) => (
            <li key={problem}>{problem}</li>
          ))}
        </ul>
      ) : null}
      <div className="pl-submit">
        <span className="td-meta pl-submit__note">
          The lowest price a player qualifies for wins.
        </span>
        <Button loading={save.pending} type="submit" variant="primary">
          Add price
        </Button>
      </div>
    </form>
  );
}
