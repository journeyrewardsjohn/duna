"use client";

import {
  Field,
  Input,
  Notice,
  NumberInput,
  Segmented,
  Select,
  Textarea,
} from "@duna/ui/tideline";
import Link from "next/link";
import { useRef, type KeyboardEvent, type ReactNode } from "react";
import {
  choiceOf,
  FORMAT_CHOICES,
  formatPreview,
  sharedChoice,
  withChoice,
  type FormatChoice,
} from "./studio-format";
import {
  withFormat,
  withKobEntry,
  type CompetitionFormat,
  type StudioDivision,
  type StudioKind,
} from "./studio-model";
import {
  CoverPicker,
  Extras,
  Group,
  Spot,
  type StepProps,
} from "./studio-parts";

/* ───────────────────────── The four diagrams ───────────────────────── */

const line = {
  fill: "none",
  stroke: "currentColor",
  strokeWidth: 1.75,
  strokeLinecap: "square",
  strokeLinejoin: "miter",
} as const;

/** A tiny picture of each format: groups into a bracket, a tree, two trees, a rotation. */
function FormatDiagram({ choice }: { readonly choice: FormatChoice }) {
  const frame = (children: ReactNode) => (
    <svg
      aria-hidden
      className="ev-setup__diagram"
      focusable="false"
      viewBox="0 0 96 48"
    >
      {children}
    </svg>
  );
  if (choice === "pools") {
    return frame(
      <>
        <rect {...line} height="18" rx="3" width="22" x="3" y="4" />
        <path {...line} d="M3 10h22M3 16h22" />
        <rect {...line} height="18" rx="3" width="22" x="3" y="27" />
        <path {...line} d="M3 33h22M3 39h22" />
        <path {...line} d="M30 13h10v22H30M40 24h10" />
        <path {...line} d="M56 14h12v20H56M68 24h12" />
        <circle cx="86" cy="24" fill="currentColor" r="3.5" />
      </>,
    );
  }
  if (choice === "single") {
    return frame(
      <>
        <path {...line} d="M6 6h18v10H6M6 32h18v10H6" />
        <path {...line} d="M24 11h18v26H24" />
        <path {...line} d="M42 24h20" />
        <circle cx="70" cy="24" fill="currentColor" r="3.5" />
      </>,
    );
  }
  if (choice === "double") {
    return frame(
      <>
        <path {...line} d="M6 5h16v8H6M22 9h16" />
        <path {...line} d="M38 9h14v15H66" />
        <path {...line} d="M6 35h16v8H6M22 39h16" />
        <path {...line} d="M38 39h14V24" />
        <path {...line} d="M14 13v22" strokeDasharray="2 4" />
        <circle cx="74" cy="24" fill="currentColor" r="3.5" />
      </>,
    );
  }
  return frame(
    <>
      <circle {...line} cx="34" cy="12" r="5" />
      <circle {...line} cx="62" cy="12" r="5" />
      <circle {...line} cx="34" cy="36" r="5" />
      <circle {...line} cx="62" cy="36" r="5" />
      <path {...line} d="M42 12h12M42 36h12" />
      <path {...line} d="M34 20v8M62 20v8" strokeDasharray="2 4" />
      <path {...line} d="M41 18l14 12M55 18L41 30" strokeDasharray="2 4" />
    </>,
  );
}

/* ───────────────────────────── The cards ───────────────────────────── */

function FormatCards({
  value,
  disabled,
  label,
  onChoose,
}: {
  readonly value: FormatChoice | "mixed" | undefined;
  readonly disabled: boolean;
  readonly label: string;
  readonly onChoose: (choice: FormatChoice) => void;
}) {
  const group = useRef<HTMLDivElement>(null);
  const move = (event: KeyboardEvent<HTMLButtonElement>, index: number) => {
    const step =
      event.key === "ArrowRight" || event.key === "ArrowDown"
        ? 1
        : event.key === "ArrowLeft" || event.key === "ArrowUp"
          ? -1
          : 0;
    if (!step) return;
    event.preventDefault();
    const count = FORMAT_CHOICES.length;
    const next = FORMAT_CHOICES[(index + step + count) % count]!;
    onChoose(next.id);
    group.current
      ?.querySelector<HTMLButtonElement>(`[data-choice="${next.id}"]`)
      ?.focus();
  };
  const chosen = FORMAT_CHOICES.some((choice) => choice.id === value);
  return (
    <div
      aria-label={label}
      className="ev-setup__formats"
      data-field="format"
      ref={group}
      role="radiogroup"
    >
      {FORMAT_CHOICES.map((choice, index) => {
        const checked = value === choice.id;
        return (
          <button
            aria-checked={checked}
            className="ev-setup__format"
            data-choice={choice.id}
            disabled={disabled}
            key={choice.id}
            onClick={() => onChoose(choice.id)}
            onKeyDown={(event) => move(event, index)}
            role="radio"
            tabIndex={checked || (!chosen && index === 0) ? 0 : -1}
            type="button"
          >
            <FormatDiagram choice={choice.id} />
            <span className="ev-setup__format-title">{choice.title}</span>
            <span className="ev-quiet">{choice.words}</span>
          </button>
        );
      })}
    </div>
  );
}

const BRACKETS: readonly { value: CompetitionFormat; label: string }[] = [
  { value: "single-elimination", label: "Single elimination" },
  { value: "double-elimination-true", label: "Double elimination" },
  {
    value: "double-elimination-crossover",
    label: "Double elimination, crossover final",
  },
];

/** The one or two settings that matter for the chosen format. */
export function FormatSettings({
  division,
  onChange,
  errorOf,
}: {
  readonly division: StudioDivision;
  readonly onChange: (change: (d: StudioDivision) => StudioDivision) => void;
  readonly errorOf?: (field: string) => string | undefined;
}) {
  const choice = choiceOf(division);
  const locked = division.competitionLocked;
  if (choice === "single") return null;
  if (choice === "kob") {
    return (
      <div className="ev-form__row">
        <Field
          hint="Each round's points, pool size and who goes through are in Divisions, under More."
          label="Who registers"
        >
          <Segmented
            disabled={locked}
            onValueChange={(value) =>
              onChange((current) =>
                withKobEntry(current, value as "individual" | "team"),
              )
            }
            options={[
              { value: "individual", label: "Individuals" },
              { value: "team", label: "Fixed teams" },
            ]}
            value={division.kob?.entryMode ?? "individual"}
          />
        </Field>
      </div>
    );
  }
  if (choice === "double") {
    return (
      <div className="ev-form__row">
        <Field label="The final">
          <Segmented
            disabled={locked}
            onValueChange={(value) =>
              onChange((current) =>
                withFormat(current, value as CompetitionFormat),
              )
            }
            options={[
              {
                value: "double-elimination-true",
                label: "Decider if needed",
              },
              { value: "double-elimination-crossover", label: "Crossover" },
            ]}
            value={division.format}
          />
        </Field>
      </div>
    );
  }
  return (
    <div className="ev-form__row">
      <Field label="Teams in each pool">
        <NumberInput
          disabled={locked}
          max={64}
          min={2}
          onValueChange={(value) =>
            onChange((current) => ({
              ...current,
              poolPlay: { ...current.poolPlay, teamsPerPool: value ?? 2 },
            }))
          }
          value={division.poolPlay.teamsPerPool}
        />
      </Field>
      <Field error={errorOf?.("pools")} label="Go through from each pool">
        <NumberInput
          disabled={locked}
          max={64}
          min={1}
          onValueChange={(value) =>
            onChange((current) => ({
              ...current,
              poolPlay: { ...current.poolPlay, teamsAdvancing: value ?? 1 },
            }))
          }
          value={division.poolPlay.teamsAdvancing}
        />
      </Field>
      <Field label="Then they play">
        <Select
          disabled={locked}
          onValueChange={(value) =>
            value &&
            onChange((current) => ({
              ...withFormat(current, value as CompetitionFormat),
              poolPlay: current.poolPlay,
            }))
          }
          options={BRACKETS}
          value={division.format}
        />
      </Field>
      <Field label="Pool shape">
        <Select
          disabled={locked}
          onValueChange={(value) =>
            value &&
            onChange((current) => ({
              ...current,
              poolPlay: {
                ...current.poolPlay,
                format: value as "full" | "olympic-crossover",
              },
            }))
          }
          options={[
            { value: "full", label: "Everyone plays everyone" },
            { value: "olympic-crossover", label: "Olympic crossover" },
          ]}
          value={division.poolPlay.format}
        />
      </Field>
    </div>
  );
}

/* ───────────────────────────── The step ───────────────────────────── */

/**
 * Step 1: what kind of event, its name, how it is played (a format card
 * with a live preview of a full field) and what the public page says.
 */
export function KindStep(props: StepProps) {
  const { draft, update, errorOf } = props;
  const first = draft.divisions[0];
  const shared = sharedChoice(draft.divisions);
  const allLocked =
    draft.divisions.length > 0 &&
    draft.divisions.every((division) => division.competitionLocked);
  /** The format is the event's default: it applies to every division still open to change. */
  const setAll = (change: (division: StudioDivision) => StudioDivision) =>
    update((current) => ({
      ...current,
      divisions: current.divisions.map((division) =>
        division.competitionLocked ? division : change(division),
      ),
    }));
  const preview = first ? formatPreview(first) : undefined;
  return (
    <div className="ev-studio__fields">
      <Group title="The event">
        <Field
          hint={
            draft.kindLocked
              ? "People have entered, so the kind stays as it is."
              : undefined
          }
          label="Kind of event"
        >
          <Segmented
            disabled={draft.kindLocked}
            onValueChange={(value) =>
              update((current) => ({
                ...current,
                kind: value as StudioKind,
              }))
            }
            options={[
              { value: "tournament", label: "Tournament" },
              { value: "league", label: "League" },
            ]}
            value={draft.kind}
          />
        </Field>
        <p className="ev-quiet">
          Clinics, camps, classes and open play are made in{" "}
          <Link className="ev-link" href="/offerings/create">
            Offerings
          </Link>
          .
        </p>
        <Spot field="title">
          <Field error={errorOf("title")} label="Event name">
            <Input
              maxLength={140}
              name="title"
              onChange={(event) => {
                const title = event.currentTarget.value;
                update((current) => ({ ...current, title }));
              }}
              value={draft.title}
            />
          </Field>
        </Spot>
      </Group>

      <Group
        description={
          draft.divisions.length > 1
            ? "Applies to every division. A division can play differently: set it in Divisions, under More."
            : undefined
        }
        title={draft.kind === "league" ? "How playoffs are played" : "Format"}
      >
        {shared === "mixed" ? (
          <Notice title="Your divisions play different formats" tone="info">
            Each is set in Divisions. Choosing one here sets them all.
          </Notice>
        ) : null}
        <FormatCards
          disabled={allLocked}
          label={draft.kind === "league" ? "Playoff format" : "Format"}
          onChoose={(choice) =>
            setAll((division) => withChoice(division, choice))
          }
          value={shared}
        />
        {allLocked ? (
          <p className="ev-quiet">The draw exists, so the format stays.</p>
        ) : null}
        {first && shared !== "mixed" ? (
          <>
            <FormatSettings
              division={first}
              onChange={(change) => setAll(change)}
            />
            {preview ? (
              <div className="ev-setup__preview">
                <span className="ev-label">
                  {`A full field${draft.divisions.length > 1 ? ` in ${first.name.trim() || "the first division"}` : ""}`}
                </span>
                <p aria-live="polite" className="ev-setup__sentence">
                  {preview.sentence}
                </p>
              </div>
            ) : null}
          </>
        ) : null}
      </Group>

      <Group
        description="What people read before they enter."
        title="On the public page"
      >
        <Spot field="shortSummary">
          <Field
            error={errorOf("shortSummary")}
            hint="The line under the name on the public page and in search."
            label="One-line summary"
          >
            <Input
              maxLength={180}
              name="shortSummary"
              onChange={(event) => {
                const shortSummary = event.currentTarget.value;
                update((current) => ({ ...current, shortSummary }));
              }}
              value={draft.shortSummary}
            />
          </Field>
        </Spot>
        <Field
          hint="Format, prizes, parking, what to bring."
          label="Description"
          optional
        >
          <Textarea
            autoResize
            maxLength={10_000}
            onChange={(event) => {
              const description = event.currentTarget.value;
              update((current) => ({ ...current, description }));
            }}
            rows={3}
            value={draft.description}
          />
        </Field>
      </Group>

      <CoverPicker context={props.context} draft={draft} update={update} />
      <Extras {...props} />
    </div>
  );
}
