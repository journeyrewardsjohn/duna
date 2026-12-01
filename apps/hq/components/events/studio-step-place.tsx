"use client";

import { Icon } from "@duna/ui/icons";
import {
  Button,
  Checkbox,
  Combobox,
  Field,
  Input,
  NumberInput,
  Segmented,
  Select,
  StatusChip,
  Switch,
} from "@duna/ui/tideline";
import { useDeferredValue, useMemo, useState } from "react";
import {
  dayWord,
  WEEKDAYS,
  type LocationMode,
  type StudioDraft,
} from "./studio-model";
import { AddressSearch, Group, Spot, type StepProps } from "./studio-parts";
import {
  dailyHours,
  DEFAULT_MATCH_MINUTES,
  DEFAULT_REST_MINUTES,
  schedulePreview,
  withDailyHours,
  type SchedulePreview,
} from "./studio-schedule";

let zoneList: readonly string[] | undefined;
function timeZones(current: string): readonly string[] {
  if (!zoneList) {
    try {
      zoneList = (
        Intl as unknown as { supportedValuesOf?: (key: string) => string[] }
      ).supportedValuesOf?.("timeZone") ?? [current];
    } catch {
      zoneList = [current];
    }
  }
  return zoneList.includes(current) ? zoneList : [current, ...zoneList];
}

/**
 * Step 4: where and when. The place, the courts in play (pick them on the
 * place's own list), the first and last day with the hours of each day,
 * and a preview of how a full field fits those courts and hours.
 */
export function PlaceStep({ draft, update, context, errorOf }: StepProps) {
  const venue = context.venues.find(
    (candidate) => candidate.id === draft.location.venueId,
  );
  const zones = useMemo(() => timeZones(draft.timeZone), [draft.timeZone]);
  const setLocation = (change: Partial<StudioDraft["location"]>) =>
    update((current) => ({
      ...current,
      location: { ...current.location, ...change },
    }));
  const hours = dailyHours(draft);
  const setHours = (change: Partial<typeof hours>) =>
    update((current) => ({
      ...current,
      ...withDailyHours({ ...dailyHours(current), ...change }),
    }));
  const recurrence = draft.recurrence;
  const setRecurrence = (change: Partial<StudioDraft["recurrence"]>) =>
    update((current) => ({
      ...current,
      recurrence: { ...current.recurrence, ...change },
    }));
  const chosen = draft.location.courtIds.length;
  return (
    <div className="ev-studio__fields">
      <Group title="Where">
        <Field label="Place">
          <Segmented
            onValueChange={(value) =>
              setLocation({ mode: value as LocationMode })
            }
            options={[
              ...(context.venues.length
                ? [{ value: "venue", label: "One of our places" }]
                : []),
              { value: "address", label: "An address" },
              { value: "online", label: "Online" },
            ]}
            value={draft.location.mode}
          />
        </Field>
        {draft.location.mode === "venue" ? (
          <>
            <Spot field="venueId">
              <Field error={errorOf("venueId")} label="Our place">
                <Select
                  onValueChange={(value) => {
                    const next = context.venues.find(
                      (candidate) => candidate.id === value,
                    );
                    update((current) => ({
                      ...current,
                      timeZone: next?.timezone ?? current.timeZone,
                      location: {
                        ...current.location,
                        venueId: value ?? "",
                        venueName: next?.name ?? current.location.venueName,
                        courtIds: [],
                      },
                    }));
                  }}
                  options={context.venues.map((candidate) => ({
                    value: candidate.id,
                    label: candidate.name,
                  }))}
                  value={draft.location.venueId || null}
                />
              </Field>
            </Spot>
            {venue && venue.courts.length ? (
              <fieldset className="ev-setup__courts" data-field="courts">
                <legend className="ev-setup__courts-head">
                  <span className="ev-label">Courts in play</span>
                  <span aria-live="polite" className="ev-quiet">
                    {`${chosen} of ${venue.courts.length} chosen`}
                  </span>
                </legend>
                <div className="ev-actions">
                  <Button
                    disabled={chosen === venue.courts.length}
                    onClick={() =>
                      setLocation({
                        courtIds: venue.courts.map((court) => court.id),
                      })
                    }
                    size="sm"
                    variant="secondary"
                  >
                    {`Use all ${venue.courts.length}`}
                  </Button>
                  <Button
                    disabled={chosen === 0}
                    onClick={() => setLocation({ courtIds: [] })}
                    size="sm"
                    variant="ghost"
                  >
                    Clear
                  </Button>
                </div>
                <ul className="ev-setup__court-grid">
                  {venue.courts.map((court) => {
                    const on = draft.location.courtIds.includes(court.id);
                    return (
                      <li key={court.id}>
                        <button
                          aria-pressed={on}
                          className="ev-setup__court"
                          onClick={() =>
                            setLocation({
                              courtIds: on
                                ? draft.location.courtIds.filter(
                                    (id) => id !== court.id,
                                  )
                                : [...draft.location.courtIds, court.id],
                            })
                          }
                          type="button"
                        >
                          {on ? <Icon name="check" size="chip" /> : null}
                          <span>{court.name}</span>
                        </button>
                      </li>
                    );
                  })}
                </ul>
              </fieldset>
            ) : venue ? (
              <p className="ev-quiet" data-field="courts">
                This place has no courts yet. Add its courts first, then choose
                the ones in play here.
              </p>
            ) : null}
          </>
        ) : null}
        {draft.location.mode === "address" ? (
          <>
            <Spot field="address">
              <AddressSearch
                error={errorOf("address")}
                onChoose={(place) =>
                  update((current) => ({
                    ...current,
                    ...(place.timeZone ? { timeZone: place.timeZone } : {}),
                    location: {
                      ...current.location,
                      address: place.address,
                      venueName: place.name || current.location.venueName,
                      ...(place.placeId
                        ? { googlePlaceId: place.placeId }
                        : {}),
                      ...(place.latitude !== undefined
                        ? { latitude: place.latitude }
                        : {}),
                      ...(place.longitude !== undefined
                        ? { longitude: place.longitude }
                        : {}),
                    },
                  }))
                }
                onType={(address) => {
                  const { googlePlaceId, latitude, longitude, ...rest } =
                    draft.location;
                  void googlePlaceId;
                  void latitude;
                  void longitude;
                  update((current) => ({
                    ...current,
                    location: { ...rest, address },
                  }));
                }}
                value={draft.location.address}
              />
            </Spot>
            <Spot field="courts">
              <Field
                hint="Comma between each. These are the courts in play."
                label="Courts"
                optional
              >
                <Input
                  onChange={(event) => {
                    const courtNames = event.currentTarget.value;
                    setLocation({ courtNames });
                  }}
                  placeholder="Court 1, Court 2"
                  value={draft.location.courtNames}
                />
              </Field>
            </Spot>
          </>
        ) : null}
        {draft.location.mode === "online" ? (
          <Spot field="onlineUrl">
            <Field
              error={errorOf("onlineUrl")}
              hint="Shared with entrants only."
              label="Link"
            >
              <Input
                inputMode="url"
                onChange={(event) => {
                  const onlineUrl = event.currentTarget.value;
                  setLocation({ onlineUrl });
                }}
                placeholder="https://"
                value={draft.location.onlineUrl}
              />
            </Field>
          </Spot>
        ) : null}
        <Spot field="venueName">
          <Field
            error={errorOf("venueName")}
            hint="How the place is named on the public page."
            label="Place name"
          >
            <Input
              maxLength={160}
              onChange={(event) => {
                const venueName = event.currentTarget.value;
                setLocation({ venueName });
              }}
              value={draft.location.venueName}
            />
          </Field>
        </Spot>
      </Group>

      <Group
        description={`Times are the place's own (${draft.timeZone.replaceAll("_", " ")}).`}
        title={draft.kind === "league" ? "The season" : "Dates and daily hours"}
      >
        <div className="ev-form__row">
          <Spot field="startsAt">
            <Field
              error={errorOf("startsAt")}
              label={draft.kind === "league" ? "Season starts" : "First day"}
            >
              <Input
                onChange={(event) => {
                  const firstDay = event.currentTarget.value;
                  setHours({
                    firstDay,
                    // One day unless the last day was already later.
                    ...(hours.lastDay < firstDay || !hours.lastDay
                      ? { lastDay: firstDay }
                      : {}),
                  });
                }}
                type="date"
                value={hours.firstDay}
              />
            </Field>
          </Spot>
          <Spot field="endsAt">
            <Field
              error={errorOf("endsAt")}
              label={draft.kind === "league" ? "Season ends" : "Last day"}
            >
              <Input
                min={hours.firstDay || undefined}
                onChange={(event) =>
                  setHours({ lastDay: event.currentTarget.value })
                }
                type="date"
                value={hours.lastDay}
              />
            </Field>
          </Spot>
          <Field
            label={
              draft.kind === "league" ? "First night from" : "Each day from"
            }
          >
            <Input
              onChange={(event) =>
                setHours({ from: event.currentTarget.value })
              }
              type="time"
              value={hours.from}
            />
          </Field>
          <Field label={draft.kind === "league" ? "Last night until" : "Until"}>
            <Input
              onChange={(event) => setHours({ to: event.currentTarget.value })}
              type="time"
              value={hours.to}
            />
          </Field>
        </div>
        <Field label="Time zone">
          <Combobox
            onValueChange={(value) =>
              value && update((current) => ({ ...current, timeZone: value }))
            }
            options={zones.map((zone) => ({
              value: zone,
              label: zone.replaceAll("_", " "),
            }))}
            value={draft.timeZone}
          />
        </Field>
      </Group>

      {draft.kind === "league" ? (
        <Group title="League nights">
          <Field label="How often">
            <Segmented
              onValueChange={(value) =>
                setRecurrence({ interval: value as "weekly" | "biweekly" })
              }
              options={[
                { value: "weekly", label: "Every week" },
                { value: "biweekly", label: "Every other week" },
              ]}
              value={recurrence.interval}
            />
          </Field>
          {errorOf("recurrence") ? (
            <p className="ev-studio__error" role="alert">
              {errorOf("recurrence")}
            </p>
          ) : null}
          <ul
            aria-label="Days of the week"
            className="ev-studio__days"
            data-field="recurrence"
          >
            {WEEKDAYS.map((day) => {
              const entry = recurrence.days.find(
                (candidate) => candidate.day === day,
              );
              return (
                <li data-field={`recurrence.${day}`} key={day}>
                  <Checkbox
                    checked={Boolean(entry)}
                    label={dayWord(day)}
                    onCheckedChange={(checked) =>
                      setRecurrence({
                        days: checked
                          ? [
                              ...recurrence.days,
                              { day, startsAt: "18:00", endsAt: "21:00" },
                            ].sort(
                              (a, b) =>
                                WEEKDAYS.indexOf(a.day) -
                                WEEKDAYS.indexOf(b.day),
                            )
                          : recurrence.days.filter(
                              (candidate) => candidate.day !== day,
                            ),
                      })
                    }
                  />
                  {entry ? (
                    <span className="ev-studio__times">
                      <Field
                        error={errorOf(`recurrence.${day}`)}
                        label={`${dayWord(day)} from`}
                      >
                        <Input
                          onChange={(event) => {
                            const startsAt = event.currentTarget.value;
                            setRecurrence({
                              days: recurrence.days.map((candidate) =>
                                candidate.day === day
                                  ? { ...candidate, startsAt }
                                  : candidate,
                              ),
                            });
                          }}
                          type="time"
                          value={entry.startsAt}
                        />
                      </Field>
                      <Field label={`${dayWord(day)} to`}>
                        <Input
                          onChange={(event) => {
                            const endsAt = event.currentTarget.value;
                            setRecurrence({
                              days: recurrence.days.map((candidate) =>
                                candidate.day === day
                                  ? { ...candidate, endsAt }
                                  : candidate,
                              ),
                            });
                          }}
                          type="time"
                          value={entry.endsAt}
                        />
                      </Field>
                    </span>
                  ) : null}
                </li>
              );
            })}
          </ul>
          <div className="ev-studio__switches">
            <Switch
              checked={recurrence.substitutesAllowed}
              label="Teams can bring a substitute"
              onCheckedChange={(substitutesAllowed) =>
                setRecurrence({ substitutesAllowed })
              }
            />
            {recurrence.substitutesAllowed ? (
              <Switch
                checked={recurrence.substituteApprovalRequired}
                label="You approve substitutes"
                onCheckedChange={(substituteApprovalRequired) =>
                  setRecurrence({ substituteApprovalRequired })
                }
              />
            ) : null}
          </div>
          <Field label="Teams are made">
            <Select
              onValueChange={(value) =>
                value &&
                setRecurrence({
                  teamAssignment: value as
                    "signup" | "rating-balanced" | "manual",
                })
              }
              options={[
                { value: "signup", label: "As players sign up together" },
                { value: "rating-balanced", label: "Balanced by rating" },
                { value: "manual", label: "By you" },
              ]}
              value={recurrence.teamAssignment}
            />
          </Field>
        </Group>
      ) : (
        <ScheduleFit context={context} draft={draft} />
      )}
    </div>
  );
}

/** The schedule preview: how a full field fits the chosen courts and hours. */
function ScheduleFit({ draft, context }: Pick<StepProps, "draft" | "context">) {
  const [matchMinutes, setMatchMinutes] = useState(DEFAULT_MATCH_MINUTES);
  const [restMinutes, setRestMinutes] = useState(DEFAULT_REST_MINUTES);
  const later = useDeferredValue(draft);
  const preview: SchedulePreview = useMemo(
    () =>
      schedulePreview({
        draft: later,
        venues: context.venues,
        matchMinutes,
        restMinutes,
      }),
    [later, context.venues, matchMinutes, restMinutes],
  );
  return (
    <Group
      description="A full field in every division, placed on the courts and hours above. Nothing is scheduled yet: the real schedule is made after the draw."
      title="How the day fits"
    >
      <div className="ev-form__row">
        <Field
          hint="Your estimate, for this preview only. It isn't saved."
          label="Minutes a match"
        >
          <NumberInput
            max={240}
            min={5}
            onValueChange={(value) =>
              setMatchMinutes(value ?? DEFAULT_MATCH_MINUTES)
            }
            step={5}
            value={matchMinutes}
          />
        </Field>
        <Field
          hint="Rest a team gets between matches. Not saved."
          label="Minutes between matches"
        >
          <NumberInput
            max={120}
            min={0}
            onValueChange={(value) =>
              setRestMinutes(value ?? DEFAULT_REST_MINUTES)
            }
            step={5}
            value={restMinutes}
          />
        </Field>
      </div>
      <div
        aria-live="polite"
        className="ev-setup__fit"
        data-fits={preview.state === "ok" ? preview.fits : undefined}
      >
        {preview.state === "ok" ? (
          <>
            <p className="ev-setup__fit-words">
              <StatusChip tone={preview.fits ? "ok" : "warn"}>
                {preview.fits ? "Fits" : "Doesn't fit"}
              </StatusChip>
              <span>{preview.words}</span>
            </p>
            <dl className="ev-setup__fit-facts">
              <div>
                <dt>Matches</dt>
                <dd>{preview.total}</dd>
              </div>
              <div>
                <dt>First serve</dt>
                <dd>{preview.firstServe ?? "Not set"}</dd>
              </div>
              <div>
                <dt>
                  {preview.fits
                    ? "Estimated finish"
                    : "Last match that fits ends"}
                </dt>
                <dd>{preview.finish ?? "Not set"}</dd>
              </div>
              {preview.days > 1 ? (
                <div>
                  <dt>Days</dt>
                  <dd>{preview.days}</dd>
                </div>
              ) : null}
            </dl>
            <ul
              aria-label="Matches on each court"
              className="ev-setup__fit-courts"
            >
              {preview.courts.map((court) => (
                <li key={court.id}>
                  <span>{court.name}</span>
                  <span className="ev-num">
                    {`${court.matches} ${court.matches === 1 ? "match" : "matches"}`}
                  </span>
                  <span className="ev-quiet">
                    {court.lastEnds ? `until ${court.lastEnds}` : "free"}
                  </span>
                </li>
              ))}
            </ul>
          </>
        ) : (
          <p className="ev-quiet">{preview.words}</p>
        )}
      </div>
    </Group>
  );
}
