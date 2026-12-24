"use client";

import type {
  RecruitingMine,
  RecruitingProfileFields,
  RecruitingVideo,
} from "@duna/api";
import {
  BEACH_POSITIONS,
  INDOOR_POSITIONS,
  RECRUITING_COUNTRIES,
  RECRUITING_PROGRAMS,
  RECRUITING_STATES,
  type RecruitingPosition,
  type RecruitingProgram,
} from "@duna/core/recruiting";
import { report } from "@duna/observability";
import {
  Button,
  CountryInput,
  feetInches,
  Field,
  FilterChip,
  Input,
  Notice,
  parseLength,
  Select,
  Textarea,
  useAction,
} from "@duna/ui/tideline";
import { useState } from "react";
import { unwrap } from "../action-result";
import { saveRecruitingFieldsAction } from "./actions";
import { FilmField, filmProblem, isBlankFilm, MOST_FILMS } from "./film-field";
import type { Whose } from "./recruiting-view";

const LENGTHS = [
  {
    key: "heightMm",
    label: "Height",
    placeholder: "6'1\"",
    least: 1000,
    most: 2600,
  },
  {
    key: "standingReachMm",
    label: "Standing reach",
    placeholder: "7'10\"",
    least: 1000,
    most: 4500,
  },
  {
    key: "attackTouchMm",
    label: "Attack touch",
    placeholder: "9'8\"",
    least: 1000,
    most: 4500,
  },
  {
    key: "blockTouchMm",
    label: "Block touch",
    placeholder: "9'4\"",
    least: 1000,
    most: 4500,
  },
] as const;
type LengthKey = (typeof LENGTHS)[number]["key"];
const none = "none";

/** Everything a college reads on the page, in one form. */
export function PageFields({
  page,
  name,
  isSelf,
  senior,
  videos,
  addVideo,
  whose,
  onSaved,
}: {
  readonly page: RecruitingMine;
  readonly name: string;
  readonly isSelf: boolean;
  readonly senior: number;
  readonly videos?: readonly RecruitingVideo[];
  readonly addVideo?: string;
  readonly whose: Whose;
  readonly onSaved: (next: RecruitingMine) => void;
}) {
  const { person } = page;
  // A recording sent here from Film joins the page, ready to be saved.
  const [added] = useState(() =>
    page.fields.films.length < MOST_FILMS &&
    !page.fields.films.some(
      (film) => "videoId" in film && film.videoId === addVideo,
    )
      ? videos?.find((video) => video.id === addVideo)
      : undefined,
  );
  const [fields, setFields] = useState(() =>
    added
      ? {
          ...page.fields,
          films: [
            ...page.fields.films,
            {
              title: (added.context ?? added.title).slice(0, 80),
              videoId: added.id,
            },
          ],
        }
      : page.fields,
  );
  const [gpa, setGpa] = useState(
    page.fields.gpa === null ? "" : String(page.fields.gpa),
  );
  const [lengths, setLengths] = useState<Record<LengthKey, string>>(
    () =>
      Object.fromEntries(
        LENGTHS.map(({ key }) => [
          key,
          page.fields[key] === null ? "" : feetInches(page.fields[key]),
        ]),
      ) as Record<LengthKey, string>,
  );
  const [tried, setTried] = useState(false);
  const set = (part: Partial<RecruitingProfileFields>) =>
    setFields((current) => ({ ...current, ...part }));

  const lengthOf = ({ key, least, most }: (typeof LENGTHS)[number]) => {
    const text = lengths[key].trim();
    if (!text) return { value: null };
    // Unchanged text keeps the stored length, which may be finer than inches.
    const stored = page.fields[key];
    if (stored !== null && text === feetInches(stored)) {
      return { value: stored };
    }
    const value = parseLength(text);
    return value !== undefined && value >= least && value <= most
      ? { value }
      : { value: null, error: "Write it like 6'1\" or 185 cm." };
  };
  const gpaValue = gpa.trim() ? Number(gpa.trim()) : null;
  const gpaError =
    gpaValue !== null && !(gpaValue >= 0 && gpaValue <= 5)
      ? "Write it like 3.8."
      : undefined;
  const written = fields.films.filter((film) => !isBlankFilm(film));
  const invalid =
    Boolean(gpaError) ||
    LENGTHS.some((item) => lengthOf(item).error) ||
    written.some(filmProblem);

  const save = useAction(
    async ({ idempotencyKey }: { idempotencyKey: string }) =>
      unwrap(
        await saveRecruitingFieldsAction({
          ...whose,
          fields: {
            ...fields,
            gpa: gpaValue,
            ...(Object.fromEntries(
              LENGTHS.map((item) => [item.key, lengthOf(item).value]),
            ) as Record<LengthKey, number | null>),
            films: written.map((film) => ({
              ...film,
              title: film.title.trim(),
              ...("url" in film ? { url: film.url.trim() } : {}),
            })),
          },
          idempotencyKey,
        }),
      ),
    {
      messages: {
        success: "Page saved",
        error: (error) =>
          error instanceof Error ? error.message : "That didn’t save.",
      },
      onSuccess: onSaved,
      report: (error) =>
        report(error, { event: "web.recruiting.fields_failed" }),
    },
  );

  const beach = fields.programs.includes("womens-beach");
  const indoor =
    !fields.programs.length ||
    fields.programs.some((program) => program !== "womens-beach");
  const positions = [
    ...(indoor ? INDOOR_POSITIONS : []),
    ...(beach ? BEACH_POSITIONS : []),
  ];
  const toggleProgram = (program: RecruitingProgram, on: boolean) => {
    const programs = RECRUITING_PROGRAMS.map((item) => item.value).filter(
      (value) => (value === program ? on : fields.programs.includes(value)),
    );
    set({ programs });
  };
  const togglePosition = (position: RecruitingPosition, on: boolean) =>
    set({
      positions: on
        ? [...fields.positions, position].slice(0, 4)
        : fields.positions.filter((value) => value !== position),
    });
  const classes = [
    ...new Set([
      ...(fields.gradYear ? [fields.gradYear] : []),
      ...[0, 1, 2, 3, 4, 5].map((step) => senior + step),
    ]),
  ].sort();
  const commitTo = page.colleges.map((row) => ({
    value: row.college.id,
    label: row.college.name,
  }));
  const saved = page.commitment;
  if (
    fields.commitment &&
    !commitTo.some((item) => item.value === fields.commitment!.collegeId)
  ) {
    commitTo.unshift({
      value: fields.commitment.collegeId,
      label: saved?.collegeName ?? "Your college",
    });
  }

  return (
    <section aria-labelledby="pr-page" className="pp-section">
      <h2 className="pp-h2" id="pr-page">
        {isSelf ? "Your page" : `${name}'s page`}
      </h2>
      <form
        className="pp-form pr-card pr-form"
        noValidate
        onSubmit={(event) => {
          event.preventDefault();
          setTried(true);
          if (!invalid) void save.run();
        }}
      >
        <div className="pr-grid">
          <Field label="High school class">
            <Select
              onValueChange={(value) =>
                set({ gradYear: value ? Number(value) : null })
              }
              options={classes.map((year) => ({
                value: String(year),
                label: `Class of ${year}`,
              }))}
              placeholder="Graduation year"
              value={fields.gradYear ? String(fields.gradYear) : null}
            />
          </Field>
          <Field label="Home country">
            <CountryInput
              onValueChange={(country) =>
                // A state belongs to its country.
                set(country === fields.country ? {} : { country, state: "" })
              }
              options={RECRUITING_COUNTRIES}
              value={fields.country}
            />
          </Field>
          {fields.country === "US" ? (
            <Field label="Home state" optional>
              <Select
                onValueChange={(value) =>
                  set({ state: value && value !== none ? value : "" })
                }
                options={[
                  { value: none, label: "Not shown" },
                  ...RECRUITING_STATES,
                ]}
                value={fields.state || none}
              />
            </Field>
          ) : fields.country ? (
            <Field label="Province, state or region" optional>
              <Input
                autoComplete="off"
                maxLength={60}
                onChange={(event) => set({ state: event.target.value })}
                value={fields.state}
              />
            </Field>
          ) : null}
        </div>
        <fieldset className="pr-set">
          <legend className="pp-label">Programs</legend>
          <div className="pp-chips">
            {RECRUITING_PROGRAMS.map((item) => (
              <FilterChip
                key={item.value}
                onPressedChange={(on) => toggleProgram(item.value, on)}
                pressed={fields.programs.includes(item.value)}
              >
                {item.label}
              </FilterChip>
            ))}
          </div>
        </fieldset>
        <fieldset className="pr-set">
          <legend className="pp-label">Positions, up to four</legend>
          <div className="pp-chips">
            {positions.map((item) => {
              const on = fields.positions.includes(item.value);
              return (
                <FilterChip
                  disabled={!on && fields.positions.length >= 4}
                  key={item.value}
                  onPressedChange={(next) => togglePosition(item.value, next)}
                  pressed={on}
                >
                  {item.label}
                </FilterChip>
              );
            })}
          </div>
        </fieldset>
        <div className="pr-grid">
          {LENGTHS.map((item) => (
            <Field
              error={
                lengths[item.key] && tried ? lengthOf(item).error : undefined
              }
              key={item.key}
              label={item.label}
              optional
            >
              <Input
                autoComplete="off"
                onChange={(event) =>
                  setLengths((current) => ({
                    ...current,
                    [item.key]: event.target.value,
                  }))
                }
                placeholder={item.placeholder}
                value={lengths[item.key]}
              />
            </Field>
          ))}
        </div>
        <div className="pr-grid">
          <Field label="High school" optional>
            <Input
              autoComplete="off"
              maxLength={120}
              onChange={(event) => set({ highSchool: event.target.value })}
              value={fields.highSchool}
            />
          </Field>
          <Field
            error={tried ? gpaError : undefined}
            label="Grade average (GPA)"
            optional
          >
            <Input
              autoComplete="off"
              inputMode="decimal"
              maxLength={4}
              onChange={(event) => setGpa(event.target.value)}
              placeholder="3.8"
              value={gpa}
            />
          </Field>
        </div>
        <Field label="What you want to study" optional>
          <Input
            autoComplete="off"
            maxLength={160}
            onChange={(event) => set({ academicInterests: event.target.value })}
            placeholder="Biology, nursing"
            value={fields.academicInterests}
          />
        </Field>
        <Field
          hint="How you play, and what you want from a college. Leave out phone numbers and addresses."
          label={isSelf ? "About you" : `About ${name}`}
          optional
        >
          <Textarea
            maxLength={1000}
            onChange={(event) => set({ about: event.target.value })}
            rows={4}
            value={fields.about}
          />
        </Field>
        {added && !save.buttonProps.done ? (
          <Notice title={`“${added.title}” is ready to add`} tone="info">
            Save the page to put it up.
          </Notice>
        ) : null}
        <FilmField
          films={fields.films}
          isSelf={isSelf}
          known={videos}
          name={name}
          onChange={(films) => set({ films })}
          tried={tried}
          whose={whose}
        />
        <div className="pr-grid">
          <Field
            hint={
              commitTo.length
                ? undefined
                : "Add the college to the list above first."
            }
            label="Commitment"
          >
            <Select
              disabled={!commitTo.length}
              onValueChange={(value) =>
                set({
                  commitment:
                    value && value !== none
                      ? {
                          status: value as "committed" | "signed",
                          collegeId:
                            fields.commitment?.collegeId ?? commitTo[0]!.value,
                        }
                      : null,
                })
              }
              options={[
                { value: none, label: "Open to colleges" },
                { value: "committed", label: "Committed" },
                { value: "signed", label: "Signed" },
              ]}
              value={fields.commitment?.status ?? none}
            />
          </Field>
          {fields.commitment ? (
            <Field label="College">
              <Select
                onValueChange={(value) =>
                  value &&
                  set({
                    commitment: { ...fields.commitment!, collegeId: value },
                  })
                }
                options={commitTo}
                value={fields.commitment.collegeId}
              />
            </Field>
          ) : null}
        </div>
        {tried && invalid ? (
          <p className="pp-error" role="alert">
            Check the marked answers, then save again.
          </p>
        ) : null}
        <div className="pp-row-actions">
          <Button
            done={save.buttonProps.done}
            loading={save.buttonProps.loading}
            type="submit"
            variant={page.status === "live" ? "primary" : "secondary"}
          >
            Save {person.isJunior && !isSelf ? `${name}'s` : "your"} page
          </Button>
        </div>
      </form>
    </section>
  );
}
