"use client";

import { Icon } from "@duna/ui/icons";
import {
  Button,
  Choice,
  ChoiceGroup,
  Field,
  IconButton,
  MoneyInput,
  Notice,
  NumberInput,
  RadioGroup,
  RadioOption,
  ReferenceLine,
  Segmented,
  Skeleton,
} from "@duna/ui/tideline";
import {
  CLUB_PAYS_WORDS,
  placeRangeWords,
  PRIZE_MODE_WORDS,
  PROJECTED_TOTAL_WORDS,
  prizeTableView,
  prizeTotalWords,
  SCORE_ACCESS,
  STREAM_SETTINGS,
  type PrizeDivision,
  type Prizes,
  type ScoreAccess,
  type StreamSetting,
} from "./live-words";
import {
  JUNIOR_PRIZE_WORDS,
  nextPlace,
  NO_PRIZE,
  percentTotal,
  reflowPlaces,
  STARTING_PLACES,
  type StudioEntryRule,
  type StudioPrize,
  type StudioPrizePlace,
} from "./studio-live";
import type { StudioLiveInfo } from "./studio-parts";

/**
 * The event setup's Duna Live controls (H-LIVE-2): who can enter (for the
 * event, and a division's override), who may keep score, and prize money.
 * Each edits the draft; the draft's save stores them
 * (`event-studio.tsx`).
 */

/** Everyone or members only; which plans; every player or the captain. */
export function EntryRuleEditor({
  rule,
  onChange,
  info,
  name,
  follow,
}: {
  readonly rule: StudioEntryRule;
  readonly onChange: (next: StudioEntryRule) => void;
  readonly info: StudioLiveInfo;
  /** What the rule is for: "this event" or the division's name. */
  readonly name: string;
  /** A division: whether it follows the event's rule, and the switch for it. */
  readonly follow?: {
    readonly following: boolean;
    readonly eventWords: string;
    readonly onChange: (following: boolean) => void;
  };
}) {
  const members = rule.access === "members_only";
  const editing = !follow?.following;
  return (
    <div className="ev-entry">
      {follow ? (
        <Segmented
          aria-label={`Who can enter ${name}`}
          onValueChange={(value) => follow.onChange(value === "event")}
          options={[
            { value: "event", label: "Same as the event" },
            { value: "own", label: "Its own rule" },
          ]}
          value={follow.following ? "event" : "own"}
        />
      ) : null}
      {follow?.following ? (
        <p className="ev-quiet">
          Follows the event: {follow.eventWords}. Change the event&apos;s rule
          in Registration.
        </p>
      ) : null}
      {editing ? (
        <>
          <RadioGroup
            aria-label={`Entry to ${name}`}
            onValueChange={(value) =>
              onChange({
                ...rule,
                access: value === "members_only" ? "members_only" : "everyone",
              })
            }
            value={rule.access}
          >
            <RadioOption
              description="Anyone who fits the division can enter."
              label="Everyone"
              value="everyone"
            />
            <RadioOption
              description="Only people with a current membership of this club. A non-member is told which memberships qualify and where to join, never a price."
              label="Members only"
              value="members_only"
            />
          </RadioGroup>
          {members ? (
            <div className="ev-entry__more">
              <fieldset className="ev-entry__plans">
                <legend className="ev-label">Which memberships qualify</legend>
                {info.state === "loading" ? (
                  <Skeleton label="Loading the club's memberships" lines={2} />
                ) : info.memberships.length === 0 ? (
                  <p className="ev-quiet">
                    {info.state === "unsaved"
                      ? "Any of the club's memberships qualifies. You can narrow it to chosen plans once this draft is saved to Duna."
                      : info.state === "failed"
                        ? "The club's memberships didn't load, so the plans can't be chosen right now. Any membership qualifies."
                        : "The club has no membership plans yet. Add one in Memberships; until then no one qualifies."}
                  </p>
                ) : (
                  <ChoiceGroup
                    aria-label="Memberships that qualify"
                    layout="rows"
                  >
                    <Choice
                      checked={rule.tierIds.length === 0}
                      label="Any of the club's memberships"
                      onCheckedChange={(checked) =>
                        onChange({
                          ...rule,
                          tierIds: checked
                            ? []
                            : info.memberships
                                .slice(0, 1)
                                .map((tier) => tier.id),
                        })
                      }
                    />
                    {info.memberships.map((tier) => (
                      <Choice
                        checked={rule.tierIds.includes(tier.id)}
                        key={tier.id}
                        label={tier.name}
                        onCheckedChange={(checked) =>
                          onChange({
                            ...rule,
                            tierIds: checked
                              ? [...rule.tierIds, tier.id]
                              : rule.tierIds.filter((id) => id !== tier.id),
                          })
                        }
                      />
                    ))}
                  </ChoiceGroup>
                )}
              </fieldset>
              <RadioGroup
                aria-label={`Who on a team must be a member, ${name}`}
                onValueChange={(value) =>
                  onChange({
                    ...rule,
                    teamRule:
                      value === "captain_only"
                        ? "captain_only"
                        : "every_player",
                  })
                }
                value={rule.teamRule}
              >
                <RadioOption
                  description="A team is given a place once every player on it is a member. Until then it waits, and the entry says why."
                  label="Every player must be a member"
                  value="every_player"
                />
                <RadioOption
                  description="The captain enters as a member and can bring teammates who are not."
                  label="Only the captain must be a member"
                  value="captain_only"
                />
              </RadioGroup>
              <p className="ev-quiet">
                A membership that lapses after a team is in does not remove the
                team. Staff can let a named non-member in from the event-day
                desk.
              </p>
            </div>
          ) : null}
        </>
      ) : null}
    </div>
  );
}

/** Who may keep score: one choice, one plain sentence each. */
export function ScoreAccessChoice({
  value,
  onChange,
}: {
  readonly value: ScoreAccess;
  readonly onChange: (next: ScoreAccess) => void;
}) {
  return (
    <RadioGroup
      aria-label="Who may keep score"
      onValueChange={(next) => {
        const option = SCORE_ACCESS.find((entry) => entry.value === next);
        if (option) onChange(option.value);
      }}
      value={value}
    >
      {SCORE_ACCESS.map((option) => (
        <RadioOption
          description={option.sentence}
          key={option.value}
          label={option.label}
          value={option.value}
        />
      ))}
    </RadioGroup>
  );
}

/** Streams on matches: on, club only or off. */
export function StreamSettingChoice({
  value,
  onChange,
  disabled,
}: {
  readonly value: StreamSetting;
  readonly onChange: (next: StreamSetting) => void;
  readonly disabled?: boolean;
}) {
  return (
    <RadioGroup
      aria-label="Streams on matches"
      disabled={disabled}
      onValueChange={(next) => {
        const option = STREAM_SETTINGS.find((entry) => entry.value === next);
        if (option) onChange(option.value);
      }}
      value={value}
    >
      {STREAM_SETTINGS.map((option) => (
        <RadioOption
          description={option.sentence}
          key={option.value}
          label={option.label}
          value={option.value}
        />
      ))}
    </RadioGroup>
  );
}

/** A division's prize table as the server holds it. Read only. */
export function PrizeTable({
  division,
  caption,
}: {
  readonly division: PrizeDivision;
  readonly caption?: string;
}) {
  const view = prizeTableView(division);
  if (division.mode === "none")
    return <p className="ev-quiet">No prize money in this division.</p>;
  return (
    <div className="ev-prize__saved">
      <table className="ev-prize__table">
        <caption>{caption ?? `${division.name}: prize money`}</caption>
        <thead>
          <tr>
            <th scope="col">Place</th>
            {division.mode === "percent_of_fees" ? (
              <th scope="col">Share</th>
            ) : null}
            <th scope="col">Each team gets</th>
          </tr>
        </thead>
        <tbody>
          {view.rows.map((row) => (
            <tr key={row.key}>
              <th scope="row">{row.place}</th>
              {division.mode === "percent_of_fees" ? (
                <td className="ev-num">{row.share ?? ""}</td>
              ) : null}
              <td className="ev-num">{row.amount}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <p className="ev-prize__pool">
        <span>
          Prize pool <strong className="ev-num">{view.pool}</strong>
        </span>
        {view.share ? <span className="ev-quiet">{view.share}</span> : null}
        {view.basis ? (
          <span className="ev-quiet" data-prize-basis>
            {view.basis}
          </span>
        ) : null}
      </p>
    </div>
  );
}

/** The event's total prize pool, exactly as the server answers it. */
export function PrizePoolTotal({
  prizes,
}: {
  readonly prizes: Prizes | undefined;
}) {
  const total = prizeTotalWords(prizes?.total);
  const any = prizes?.divisions.some((division) => division.mode !== "none");
  if (!prizes || !any) return null;
  return (
    <p className="ev-prize__total" data-prize-total>
      <span>The event&apos;s total prize pool</span>
      {total ? (
        <span className="ev-prize__total-figure">
          <strong className="ev-num">{total}</strong>
          {prizes.total?.projected ? (
            <span className="ev-quiet">{PROJECTED_TOTAL_WORDS}</span>
          ) : null}
        </span>
      ) : (
        <span className="ev-quiet">
          Not shown as one number: the prize divisions are in different
          currencies.
        </span>
      )}
    </p>
  );
}

/**
 * Prize money for one division: advanced, and for adult divisions only. A
 * person who may set prizes edits it; anyone else sees the published table
 * alone. The pool and "projected at N entries" are the server's.
 */
export function PrizeEditor({
  name,
  prize,
  onChange,
  currency,
  canSet,
  junior,
  saved,
  info,
  error,
}: {
  readonly name: string;
  readonly prize: StudioPrize;
  readonly onChange: (next: StudioPrize) => void;
  readonly currency: string;
  /** The person may set prize money (`payments:write`). */
  readonly canSet: boolean;
  /** The division has an age cap: prize money cannot be set. */
  readonly junior: boolean;
  /** What Duna holds for this division, when the event is saved. */
  readonly saved?: PrizeDivision;
  readonly info: StudioLiveInfo;
  readonly error?: string;
}) {
  const refusal =
    saved && !saved.allowed ? saved.refusal : junior ? JUNIOR_PRIZE_WORDS : "";
  if (refusal) {
    return (
      <div className="ev-prize" data-prize="refused">
        {prize.mode !== "none" && canSet ? (
          <Notice
            action={
              <Button
                onClick={() => onChange(NO_PRIZE)}
                size="sm"
                variant="secondary"
              >
                Remove the prize money
              </Button>
            }
            role="alert"
            title="This division can't have prize money"
            tone="attention"
          >
            {refusal} The prize money set here is not saved.
          </Notice>
        ) : (
          <p className="ev-quiet">{refusal}</p>
        )}
      </div>
    );
  }
  if (!canSet) {
    return (
      <div className="ev-prize" data-prize="read">
        {info.state === "loading" ? (
          <Skeleton label="Loading the prize table" lines={3} />
        ) : saved ? (
          <PrizeTable division={saved} />
        ) : (
          <p className="ev-quiet">No prize money is published here.</p>
        )}
        <p className="ev-quiet">
          Prize money is set by the club&apos;s owner or a director. Your role
          sees the published table.
        </p>
      </div>
    );
  }
  const setPlaces = (places: readonly StudioPrizePlace[]) =>
    onChange({ ...prize, places: reflowPlaces(places) });
  const setPlace = (index: number, change: Partial<StudioPrizePlace>) =>
    setPlaces(
      prize.places.map((place, at) =>
        at === index ? { ...place, ...change } : place,
      ),
    );
  const total = percentTotal(prize.places);
  return (
    <div className="ev-prize" data-prize="edit">
      <RadioGroup
        aria-label={`Prize money for ${name}`}
        onValueChange={(value) => {
          const mode =
            value === "fixed" || value === "percent_of_fees" ? value : "none";
          onChange(
            mode === "none"
              ? NO_PRIZE
              : {
                  mode,
                  poolPercent: prize.poolPercent ?? 50,
                  places: prize.places.length ? prize.places : STARTING_PLACES,
                },
          );
        }}
        value={prize.mode}
      >
        <RadioOption label={PRIZE_MODE_WORDS.none} value="none" />
        <RadioOption
          description="You set what each place wins."
          label={PRIZE_MODE_WORDS.fixed}
          value="fixed"
        />
        <RadioOption
          description="A share of the entry fees this division collects (before Duna's service fee and tax; refunds reduce it), split between the places."
          label={PRIZE_MODE_WORDS.percent_of_fees}
          value="percent_of_fees"
        />
      </RadioGroup>

      {prize.mode !== "none" ? (
        <>
          {prize.mode === "percent_of_fees" ? (
            <Field
              hint="1 to 100."
              label="Share of this division's entry fees paid out, %"
            >
              <NumberInput
                max={100}
                min={1}
                onValueChange={(value) =>
                  onChange({ ...prize, poolPercent: value ?? null })
                }
                value={prize.poolPercent}
              />
            </Field>
          ) : null}
          <ul aria-label={`Places, ${name}`} className="ev-prize__rows">
            {prize.places.map((place, index) => (
              <li className="ev-prize__row" key={index}>
                <strong className="ev-prize__place">
                  {placeRangeWords(place.from, place.to)}
                </strong>
                <Field label="Last place in this row">
                  <NumberInput
                    max={256}
                    min={place.from}
                    onValueChange={(value) =>
                      setPlace(index, {
                        to: Math.max(place.from, value ?? place.from),
                      })
                    }
                    value={place.to}
                  />
                </Field>
                {prize.mode === "fixed" ? (
                  <Field
                    label={
                      place.to > place.from ? "Each team gets" : "The team gets"
                    }
                  >
                    <MoneyInput
                      currency={currency}
                      onValueChange={(amountMinor) =>
                        setPlace(index, { amountMinor })
                      }
                      value={place.amountMinor}
                    />
                  </Field>
                ) : (
                  <Field
                    hint={
                      place.to > place.from
                        ? "Shared equally by the teams in these places."
                        : undefined
                    }
                    label="Share of the pool, %"
                  >
                    <NumberInput
                      max={100}
                      min={0}
                      onValueChange={(value) =>
                        setPlace(index, { percent: value ?? null })
                      }
                      step={0.5}
                      value={place.percent}
                    />
                  </Field>
                )}
                <IconButton
                  disabled={prize.places.length === 1}
                  label={`Remove ${placeRangeWords(place.from, place.to)}`}
                  onClick={() =>
                    setPlaces(prize.places.filter((_, at) => at !== index))
                  }
                  size="sm"
                >
                  <Icon name="close" size="inline" />
                </IconButton>
              </li>
            ))}
          </ul>
          <div className="ev-prize__foot">
            <Button
              disabled={prize.places.length >= 32}
              icon={<Icon name="plus" size="chip" />}
              onClick={() =>
                setPlaces([...prize.places, nextPlace(prize.places)])
              }
              size="sm"
              variant="ghost"
            >
              Add a place
            </Button>
            {prize.mode === "percent_of_fees" ? (
              <p
                aria-live="polite"
                className="ev-prize__sum"
                data-ok={total === 100 || undefined}
              >
                <span className="ev-num">{total}%</span> of 100%
                {total === 100
                  ? ""
                  : total < 100
                    ? `: ${Math.round((100 - total) * 100) / 100}% still to share out`
                    : `: ${Math.round((total - 100) * 100) / 100}% too much`}
              </p>
            ) : null}
          </div>
          {error ? (
            <p className="ev-studio__error" role="alert">
              {error}
            </p>
          ) : null}
        </>
      ) : null}

      {info.state === "loading" ? (
        <Skeleton label="Loading the saved prize table" lines={2} />
      ) : saved && saved.mode !== "none" ? (
        <PrizeTable
          caption={`${name}: the prize table as saved`}
          division={saved}
        />
      ) : prize.mode !== "none" ? (
        <p className="ev-quiet">
          {info.state === "unsaved"
            ? "The prize pool and what each place wins show here once the draft is saved to Duna."
            : info.state === "failed"
              ? "The saved prize table didn't load."
              : "Not saved yet. The prize pool shows here after the next save."}
        </p>
      ) : null}
      <p className="ev-quiet">{CLUB_PAYS_WORDS}</p>
    </div>
  );
}

/** What the last save could not store, and that Duna Live did not answer. */
export function LiveInfoNotice({ info }: { readonly info: StudioLiveInfo }) {
  if (info.unsaved.length > 0)
    return (
      <Notice
        action={
          <Button onClick={info.retry} size="sm" variant="secondary">
            Try again
          </Button>
        }
        role="alert"
        title="Some settings were not saved"
        tone="attention"
      >
        <ul className="ev-studio__todo">
          {info.unsaved.map((line) => (
            <li key={line}>{line}</li>
          ))}
        </ul>
        {info.reference ? <ReferenceLine reference={info.reference} /> : null}
      </Notice>
    );
  if (info.state === "failed")
    return (
      <Notice
        action={
          <Button onClick={info.retry} size="sm" variant="secondary">
            Try again
          </Button>
        }
        role="status"
        title="Entry and prize settings didn't load"
        tone="attention"
      >
        {info.message ??
          "What is saved for this event couldn't be read. Nothing was changed."}
        {info.reference ? <ReferenceLine reference={info.reference} /> : null}
      </Notice>
    );
  return null;
}
