"use client";

import { Icon } from "@duna/ui/icons";
import {
  Button,
  Field,
  IconButton,
  Input,
  MoneyInput,
  Notice,
  NumberInput,
  Select,
  Switch,
} from "@duna/ui/tideline";
import { useEffect, useRef, useState } from "react";
import {
  choiceOf,
  DIVISION_TEMPLATES,
  divisionFromTemplate,
  FORMAT_CHOICES,
  formatPreview,
  limitsWords,
  withChoice,
  withFormatOf,
  type FormatChoice,
} from "./studio-format";
import {
  entryWord,
  fitKobToField,
  GENDER_WORDS,
  newDivision,
  SEEDING_WORDS,
  SURFACE_WORDS,
  TEAM_FORMAT_WORDS,
  type Gender,
  type Seeding,
  type StudioDivision,
  type StudioDraft,
  type Surface,
  type TeamFormat,
} from "./studio-model";
import {
  divisionLive,
  entryRuleOf,
  entryRuleWords,
  isJuniorDivision,
  liveOf,
  prizeOf,
  prizeProblem,
  withDivisionLive,
  type StudioLive,
  type StudioLiveDivision,
} from "./studio-live";
import {
  EntryRuleEditor,
  LiveInfoNotice,
  PrizeEditor,
  PrizePoolTotal,
} from "./studio-live-parts";
import {
  KobRounds,
  options,
  type StepProps,
  type StudioLiveInfo,
} from "./studio-parts";
import { FormatSettings } from "./studio-step-kind";

/** Fields that live under a row's "More": a fix-it for one of them opens it. */
const MORE_FIELDS = new Set([
  "rating",
  "age",
  "pools",
  "kob",
  "entry",
  "prize",
]);

/** A division nobody touched yet: the first template takes its place. */
const untouched = (division: StudioDivision) =>
  !division.id &&
  division.entered === 0 &&
  division.name === "Open" &&
  division.feeMinor === null &&
  !division.description &&
  !division.rating.enabled &&
  !division.age.enabled;

/**
 * Step 2: divisions, several at once from templates. A compact table on a
 * wide screen and a card each on a phone; team size, capacity, the entry
 * fee and who pays it are on the row, everything else under "More".
 */
export function DivisionsStep({
  draft,
  update,
  context,
  errorOf,
  liveInfo,
  target,
}: StepProps & { readonly target?: string }) {
  const [open, setOpen] = useState<ReadonlySet<string>>(new Set());
  const live = liveOf(draft);
  const setLive = (
    key: string,
    change: (current: StudioLiveDivision) => StudioLiveDivision,
  ) =>
    update((current) => ({
      ...current,
      live: withDivisionLive(liveOf(current), key, change),
    }));
  const divisions = useRef(draft.divisions);
  divisions.current = draft.divisions;
  // A fix-it for a field under "More" opens that row first.
  useEffect(() => {
    const match = /^divisions\.(\d+)\.(\w+)$/.exec(target ?? "");
    if (!match || !MORE_FIELDS.has(match[2]!)) return;
    const key = divisions.current[Number(match[1])]?.key;
    if (key) setOpen((current) => new Set([...current, key]));
  }, [target]);

  const setDivision = (key: string, next: StudioDivision) =>
    update((current) => ({
      ...current,
      divisions: current.divisions.map((division) =>
        division.key === key ? next : division,
      ),
    }));
  const add = (make: (current: StudioDraft) => StudioDivision) =>
    update((current) => {
      const next = make(current);
      const [only] = current.divisions;
      return {
        ...current,
        divisions:
          current.divisions.length === 1 && only && untouched(only)
            ? [next]
            : [...current.divisions, next],
      };
    });
  const protectedCount = draft.divisions.reduce(
    (total, division) => total + division.paid,
    0,
  );
  const names = new Set(
    draft.divisions.map((division) => division.name.trim().toLowerCase()),
  );
  return (
    <div className="ev-studio__fields">
      {protectedCount > 0 ? (
        <Notice title="People have paid" tone="info">
          {`${protectedCount} paid ${protectedCount === 1 ? "entry keeps" : "entries keep"} the price they paid. A new fee applies to new entries only.`}
        </Notice>
      ) : null}
      <section aria-label="Add a division" className="ev-setup__templates">
        <span className="ev-label">Add a division</span>
        <div className="ev-setup__template-list">
          {DIVISION_TEMPLATES.map((template) => (
            <Button
              disabled={names.has(template.name.toLowerCase())}
              icon={<Icon name="plus" size="chip" />}
              key={template.id}
              onClick={() =>
                add((current) =>
                  divisionFromTemplate(template, current.divisions[0]),
                )
              }
              size="sm"
              variant="secondary"
            >
              {template.name}
            </Button>
          ))}
          <Button
            icon={<Icon name="plus" size="chip" />}
            onClick={() =>
              update((current) => {
                const fresh = newDivision(
                  `Division ${current.divisions.length + 1}`,
                );
                const model = current.divisions[0];
                return {
                  ...current,
                  divisions: [
                    ...current.divisions,
                    model
                      ? withFormatOf(fresh, {
                          ...model,
                          competitionLocked: false,
                        })
                      : fresh,
                  ],
                };
              })
            }
            size="sm"
            variant="ghost"
          >
            Blank division
          </Button>
        </div>
        <p className="ev-quiet">
          A template sets the name and who can enter. You set every fee: none is
          filled in for you.
        </p>
      </section>

      {errorOf("divisions") ? (
        <Notice data-field="divisions" role="alert" tone="attention">
          {errorOf("divisions")}
        </Notice>
      ) : null}

      {draft.divisions.length ? (
        <table className="ev-setup__table">
          <caption className="ev-sr">
            Divisions: team size, capacity and entry fee
          </caption>
          <thead>
            <tr>
              <th scope="col">Division</th>
              <th scope="col">Team size</th>
              <th scope="col">Most entries</th>
              <th scope="col">Entry fee</th>
              <th scope="col">Charged to</th>
              <th scope="col">Who can enter</th>
              <th scope="col">
                <span className="ev-sr">More and remove</span>
              </th>
            </tr>
          </thead>
          {draft.divisions.map((division, index) => (
            <DivisionRow
              canRemove={draft.divisions.length > 1 && !division.removalLocked}
              canSetPrizes={context.permissions.refund}
              currency={context.currency}
              info={liveInfo}
              live={live}
              onLive={(change) => setLive(division.key, change)}
              division={division}
              errorOf={(field) => errorOf(`divisions.${index}.${field}`)}
              index={index}
              key={division.key}
              onChange={(next) => setDivision(division.key, next)}
              onRemove={() =>
                update((current) => ({
                  ...current,
                  divisions: current.divisions.filter(
                    (candidate) => candidate.key !== division.key,
                  ),
                }))
              }
              onToggle={() =>
                setOpen((current) => {
                  const next = new Set(current);
                  if (next.has(division.key)) next.delete(division.key);
                  else next.add(division.key);
                  return next;
                })
              }
              open={open.has(division.key)}
            />
          ))}
        </table>
      ) : null}
      <PrizePoolTotal prizes={liveInfo.prizes} />
      <LiveInfoNotice info={liveInfo} />
    </div>
  );
}

function DivisionRow({
  division,
  index,
  currency,
  canRemove,
  open,
  onToggle,
  onChange,
  onRemove,
  errorOf,
  live,
  onLive,
  info,
  canSetPrizes,
}: {
  readonly division: StudioDivision;
  readonly live: StudioLive;
  readonly onLive: (
    change: (current: StudioLiveDivision) => StudioLiveDivision,
  ) => void;
  readonly info: StudioLiveInfo;
  readonly canSetPrizes: boolean;
  readonly index: number;
  readonly currency: string;
  readonly canRemove: boolean;
  readonly open: boolean;
  readonly onToggle: () => void;
  readonly onChange: (next: StudioDivision) => void;
  readonly onRemove: () => void;
  readonly errorOf: (field: string) => string | undefined;
}) {
  const set = <Key extends keyof StudioDivision>(
    key: Key,
    value: StudioDivision[Key],
  ) => onChange({ ...division, [key]: value });
  const label = division.name.trim() || `Division ${index + 1}`;
  const entries = entryWord(division);
  const kob = division.format === "kob-qob";
  const moreId = `ev-division-more-${division.key}`;
  const own = divisionLive(live, division.key);
  const rule = entryRuleOf(live, division.key);
  const prize = prizeOf(live, division.key);
  const junior = isJuniorDivision(division);
  const saved = division.id
    ? info.prizes?.divisions.find((entry) => entry.divisionId === division.id)
    : undefined;
  const prizeError =
    prize.mode !== "none" && !junior ? prizeProblem(prize) : undefined;
  const [prizeOpen, setPrizeOpen] = useState(prize.mode !== "none");
  const moreError =
    errorOf("rating") ?? errorOf("age") ?? errorOf("pools") ?? errorOf("kob");
  return (
    <tbody aria-label={label} className="ev-setup__division" role="rowgroup">
      <tr>
        <td data-field={`divisions.${index}.name`}>
          <Field error={errorOf("name")} label="Division">
            <Input
              maxLength={80}
              onChange={(event) => set("name", event.currentTarget.value)}
              value={division.name}
            />
          </Field>
          {division.entered ? (
            <span className="ev-quiet">
              {division.entered} entered
              {division.competitionLocked ? " · format locked" : ""}
            </span>
          ) : null}
        </td>
        <td>
          {kob ? (
            <Field label="Team size">
              <Input
                disabled
                readOnly
                value={
                  division.kob?.entryMode === "team"
                    ? "Fixed teams"
                    : "Individuals"
                }
              />
            </Field>
          ) : (
            <Field
              hint={
                division.teamFormatLocked
                  ? "Teams have entered, so the size stays."
                  : undefined
              }
              label="Team size"
            >
              <Select
                disabled={division.teamFormatLocked}
                onValueChange={(value) =>
                  value && set("teamFormat", value as TeamFormat)
                }
                options={options(TEAM_FORMAT_WORDS).filter(
                  (option) => option.value !== "solo",
                )}
                value={division.teamFormat}
              />
            </Field>
          )}
        </td>
        <td data-field={`divisions.${index}.maximumTeams`}>
          <Field error={errorOf("maximumTeams")} label={`Most ${entries}`}>
            <NumberInput
              max={512}
              min={1}
              onValueChange={(value) => {
                const maximumTeams = value ?? 1;
                onChange({
                  ...division,
                  maximumTeams,
                  ...(division.kob
                    ? { kob: fitKobToField(division.kob, maximumTeams) }
                    : {}),
                });
              }}
              value={division.maximumTeams}
            />
          </Field>
        </td>
        <td data-field={`divisions.${index}.fee`}>
          <Field
            error={errorOf("fee")}
            hint={
              division.savedFeeMinor !== undefined &&
              division.feeMinor !== division.savedFeeMinor
                ? `${division.paid} paid ${division.paid === 1 ? "entry keeps" : "entries keep"} the earlier fee.`
                : undefined
            }
            label="Entry fee"
          >
            <MoneyInput
              currency={currency}
              onValueChange={(minor) => set("feeMinor", minor)}
              placeholder="0 if free"
              value={division.feeMinor}
            />
          </Field>
          {(division.feeMinor ?? 0) === 0 ? (
            <Switch
              checked={division.complimentary}
              label="Complimentary entry"
              onCheckedChange={(complimentary) =>
                set("complimentary", complimentary)
              }
            />
          ) : null}
        </td>
        <td>
          <Field label="Charged to">
            <Select
              disabled={kob}
              onValueChange={(value) =>
                value && set("priceBasis", value as "per-person" | "per-team")
              }
              options={[
                { value: "per-team", label: "A team" },
                { value: "per-person", label: "A player" },
              ]}
              value={division.priceBasis}
            />
          </Field>
        </td>
        <td>
          <span aria-hidden className="ev-setup__cell-label">
            Who can enter
          </span>
          <span className="ev-setup__limits">
            {[
              GENDER_WORDS[division.gender],
              limitsWords(division) === "Anyone"
                ? undefined
                : limitsWords(division),
            ]
              .filter(Boolean)
              .join(" · ")}
          </span>
          {rule.access === "members_only" ? (
            <span className="ev-quiet">Members only</span>
          ) : null}
        </td>
        <td className="ev-setup__row-actions">
          <Button
            aria-controls={moreId}
            aria-expanded={open}
            aria-label={`${open ? "Fewer" : "More"} settings for ${label}`}
            onClick={onToggle}
            size="sm"
            variant="ghost"
          >
            {open ? "Less" : "More"}
          </Button>
          {canRemove ? (
            <IconButton label={`Remove ${label}`} onClick={onRemove} size="sm">
              <Icon name="close" size="inline" />
            </IconButton>
          ) : null}
        </td>
      </tr>
      {!open && moreError ? (
        <tr>
          <td className="ev-setup__row-error" colSpan={7}>
            <p className="ev-studio__error" role="alert">
              {moreError}
            </p>
          </td>
        </tr>
      ) : null}
      {open ? (
        <tr>
          <td className="ev-setup__more" colSpan={7} id={moreId}>
            <div className="ev-form__row">
              <Field label="Who can enter">
                <Select
                  onValueChange={(value) =>
                    value && set("gender", value as Gender)
                  }
                  options={options(GENDER_WORDS)}
                  value={division.gender}
                />
              </Field>
              <Field label={`Fewest ${entries} to run`}>
                <NumberInput
                  max={512}
                  min={1}
                  onValueChange={(value) => set("minimumTeams", value ?? 1)}
                  value={division.minimumTeams}
                />
              </Field>
              <Field label="Surface">
                <Select
                  onValueChange={(value) =>
                    value && set("surface", value as Surface)
                  }
                  options={options(SURFACE_WORDS)}
                  value={division.surface}
                />
              </Field>
              <Field label="Seeds come from">
                <Select
                  disabled={division.competitionLocked}
                  onValueChange={(value) =>
                    value && set("seeding", value as Seeding)
                  }
                  options={options(SEEDING_WORDS)}
                  value={division.seeding}
                />
              </Field>
            </div>
            <Field label="About this division" optional>
              <Input
                maxLength={1_000}
                onChange={(event) =>
                  set("description", event.currentTarget.value)
                }
                placeholder="Level, prizes, who it suits"
                value={division.description}
              />
            </Field>

            <div
              className="ev-studio__sub"
              data-field={`divisions.${index}.pools`}
            >
              <div className="ev-form__row">
                <Field
                  hint={
                    division.competitionLocked
                      ? "The draw exists, so the format stays."
                      : undefined
                  }
                  label="Format"
                >
                  <Select
                    disabled={division.competitionLocked}
                    onValueChange={(value) =>
                      value &&
                      onChange(withChoice(division, value as FormatChoice))
                    }
                    options={FORMAT_CHOICES.map((choice) => ({
                      value: choice.id,
                      label: choice.title,
                    }))}
                    value={choiceOf(division)}
                  />
                </Field>
              </div>
              <FormatSettings
                division={division}
                errorOf={errorOf}
                onChange={(change) => onChange(change(division))}
              />
              <div data-field={`divisions.${index}.kob`}>
                {kob && division.kob ? (
                  <KobRounds division={division} onChange={onChange} />
                ) : null}
                {errorOf("kob") ? (
                  <p className="ev-studio__error" role="alert">
                    {errorOf("kob")}
                  </p>
                ) : null}
              </div>
              <p className="ev-setup__sentence">
                {formatPreview(division).sentence}
              </p>
            </div>

            <div className="ev-studio__sub">
              <div data-field={`divisions.${index}.rating`}>
                <Switch
                  checked={division.rating.enabled}
                  label="Only players in a rating range"
                  onCheckedChange={(enabled) =>
                    set("rating", {
                      enabled,
                      minimum: division.rating.minimum ?? (enabled ? 3 : null),
                      maximum: division.rating.maximum ?? (enabled ? 6 : null),
                    })
                  }
                />
              </div>
              {division.rating.enabled ? (
                <div className="ev-form__row">
                  <Field error={errorOf("rating")} label="Lowest Duna Rating">
                    <NumberInput
                      max={10}
                      min={0}
                      onValueChange={(value) =>
                        set("rating", {
                          ...division.rating,
                          minimum: value ?? null,
                        })
                      }
                      step={0.25}
                      value={division.rating.minimum}
                    />
                  </Field>
                  <Field label="Highest Duna Rating">
                    <NumberInput
                      max={10}
                      min={0}
                      onValueChange={(value) =>
                        set("rating", {
                          ...division.rating,
                          maximum: value ?? null,
                        })
                      }
                      step={0.25}
                      value={division.rating.maximum}
                    />
                  </Field>
                </div>
              ) : null}
              <div data-field={`divisions.${index}.age`}>
                <Switch
                  checked={division.age.enabled}
                  label="Only players in an age range"
                  onCheckedChange={(enabled) =>
                    set("age", {
                      enabled,
                      minimum: division.age.minimum ?? (enabled ? 18 : null),
                      maximum: division.age.maximum ?? (enabled ? 99 : null),
                    })
                  }
                />
              </div>
              {division.age.enabled ? (
                <div className="ev-form__row">
                  <Field error={errorOf("age")} label="Youngest">
                    <NumberInput
                      max={120}
                      min={0}
                      onValueChange={(value) =>
                        set("age", { ...division.age, minimum: value ?? null })
                      }
                      value={division.age.minimum}
                    />
                  </Field>
                  <Field label="Oldest">
                    <NumberInput
                      max={120}
                      min={1}
                      onValueChange={(value) =>
                        set("age", { ...division.age, maximum: value ?? null })
                      }
                      value={division.age.maximum}
                    />
                  </Field>
                </div>
              ) : null}
            </div>

            <div
              className="ev-studio__sub"
              data-field={`divisions.${index}.entry`}
            >
              <span className="ev-label">Members and non-members</span>
              <EntryRuleEditor
                follow={{
                  following: !own.entry,
                  eventWords: entryRuleWords(live.entry, info.memberships),
                  onChange: (following) =>
                    onLive((current) => {
                      const rest = current.prize
                        ? { prize: current.prize }
                        : {};
                      return following
                        ? rest
                        : { ...rest, entry: { ...live.entry } };
                    }),
                }}
                info={info}
                name={label}
                onChange={(entry) =>
                  onLive((current) => ({ ...current, entry }))
                }
                rule={rule}
              />
            </div>

            {junior && prize.mode === "none" ? null : (
              <details
                className="ev-prize__advanced"
                data-field={`divisions.${index}.prize`}
                onToggle={(event) => setPrizeOpen(event.currentTarget.open)}
                open={prizeOpen}
              >
                <summary>
                  <span>Prize money</span>
                  <span className="ev-quiet">Advanced, adult divisions</span>
                </summary>
                <PrizeEditor
                  canSet={canSetPrizes}
                  currency={currency}
                  error={prizeError}
                  info={info}
                  junior={junior}
                  name={label}
                  onChange={(next) =>
                    onLive((current) => ({ ...current, prize: next }))
                  }
                  prize={prize}
                  saved={saved}
                />
              </details>
            )}
          </td>
        </tr>
      ) : null}
    </tbody>
  );
}
