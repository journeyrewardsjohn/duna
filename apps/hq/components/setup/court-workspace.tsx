"use client";

import type { OperatorWorkspace } from "@duna/api";
import { COURT_SURFACE_OPTIONS } from "@duna/core";
import { hqHref } from "@duna/core/hq-routes";
import { Icon } from "@duna/ui/icons";
import { report } from "@duna/observability";
import {
  Button,
  Chip,
  DatePicker,
  Field,
  IconButton,
  Input,
  Notice,
  NumberInput,
  Select,
  Switch,
  Tab,
  TabList,
  TabPanel,
  Tabs,
  Textarea,
  useAction,
  useConfirm,
  useLeaveGuard,
  useOnline,
} from "@duna/ui/tideline";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useState } from "react";
import { useShell } from "../shell/shell-context";
import {
  activateCourtAction,
  blockCourtTimeAction,
  saveCourtHoursAction,
  updateCourtAction,
} from "./place-actions";
import { PictureField } from "./place-fields";
import { ratePlanPrice } from "./place-prices";
import {
  availabilityPrompt,
  bookingAudiences,
  closureProblem,
  courtConfigInput,
  courtSettings,
  dayNames,
  hoursChanged,
  hoursInput,
  hoursModes,
  hoursProblems,
  hoursSummary,
  minuteToTime,
  parseLengths,
  settingsProblems,
  timeToMinute,
  type Court,
  type CourtSettings,
  type HoursBlock,
  type Venue,
} from "./court-model";
import { unwrap } from "./setup-result";

type RatePlan = OperatorWorkspace["ratePlans"][number];
type Section = "details" | "availability" | "rules";

const minutesOptions = (values: readonly number[], none = false) =>
  values.map((minutes) => ({
    value: String(minutes),
    label:
      minutes === 0 && none
        ? "None"
        : minutes >= 120 && minutes % 60 === 0
          ? `${minutes / 60} hours`
          : `${minutes} minutes`,
  }));

/**
 * One court: its details, weekly hours and closures, and its booking rules,
 * each saved on its own. Drafts live here, so switching sections keeps
 * them; leaving with unsaved changes asks first.
 */
export function CourtWorkspace({
  venue,
  court,
  ratePlans,
  membershipConfigured,
  organizationId,
}: {
  readonly venue: Venue;
  readonly court: Court;
  readonly ratePlans: readonly RatePlan[];
  readonly membershipConfigured: boolean;
  readonly organizationId: string;
}) {
  const router = useRouter();
  const online = useOnline();
  const [section, setSection] = useState<Section>("details");
  const [settings, setSettings] = useState<CourtSettings>(() =>
    courtSettings(court),
  );
  const [savedSettings, setSavedSettings] = useState<CourtSettings>(() =>
    courtSettings(court),
  );
  const [hours, setHours] = useState<readonly HoursBlock[]>(court.schedule);
  const [savedHours, setSavedHours] = useState<readonly HoursBlock[]>(
    court.schedule,
  );
  const settingsDirty =
    JSON.stringify(settings) !== JSON.stringify(savedSettings);
  const hoursDirty = hoursChanged(savedHours, hours);
  useLeaveGuard(settingsDirty || hoursDirty);

  // Hours Ask Duna changed (after a person approved) arrive with a refresh:
  // take them when nothing here is unsaved.
  const serverHours = JSON.stringify(court.schedule);
  useEffect(() => {
    if (hoursDirty) return;
    const next = JSON.parse(serverHours) as HoursBlock[];
    setHours(next);
    setSavedHours(next);
    // Only when the court's saved hours change.
  }, [serverHours]);

  const attached = ratePlans.filter((rate) =>
    court.ratePlanIds.includes(rate.id),
  );
  const confirm = useConfirm();
  const activate = useAction(async ({ idempotencyKey }) => {
    const outcome = await confirm.run({
      tier: "confirm",
      title: `Make ${court.name} bookable?`,
      description: `${bookingAudiences.find((item) => item.value === court.bookingPolicy)?.label ?? "Its audience"} can book it in its weekly hours at its price.`,
      affected: "Nobody is notified. It shows where the place is published.",
      verb: `Make ${court.name} bookable`,
      cancelLabel: "Keep as draft",
      agentConfirm: `Makes the court ${court.name} bookable`,
      perform: async () =>
        unwrap(
          await activateCourtAction({ courtId: court.id, idempotencyKey }),
        ),
      success: `${court.name} is bookable`,
      report,
    });
    if (outcome.status === "done") router.refresh();
  });

  return (
    <div className="pl-court">
      {confirm.dialog}
      {court.status === "draft" ? (
        <Notice
          action={
            <Button
              {...activate.buttonProps}
              disabled={
                !online ||
                court.ratePlanIds.length === 0 ||
                hoursSummary(court.schedule) === "No weekly hours"
              }
              variant="primary"
            >
              Make bookable
            </Button>
          }
          title="This court is a draft"
          tone="info"
        >
          {court.ratePlanIds.length === 0
            ? "Give it a price on the place's Details and pricing page first."
            : hoursSummary(court.schedule) === "No weekly hours"
              ? "Set its weekly hours first."
              : "It has a price and weekly hours. Make it bookable when you're ready."}
        </Notice>
      ) : null}
      <Tabs
        onValueChange={(next) => setSection((next ?? "details") as Section)}
        value={section}
      >
        <TabList aria-label="Court sections">
          <Tab value="details">Court details</Tab>
          <Tab value="availability">Availability</Tab>
          <Tab value="rules">Pricing and rules</Tab>
        </TabList>
        <TabPanel value="details">
          <CourtDetails
            court={court}
            dirty={settingsDirty}
            membershipConfigured={membershipConfigured}
            onChange={setSettings}
            onSaved={() => setSavedSettings(settings)}
            onUndo={() => setSettings(savedSettings)}
            organizationId={organizationId}
            settings={settings}
          />
        </TabPanel>
        <TabPanel value="availability">
          <CourtHours
            court={court}
            dirty={hoursDirty}
            hours={hours}
            membershipConfigured={membershipConfigured}
            onChange={setHours}
            onSaved={() => setSavedHours(hours)}
            onUndo={() => setHours(savedHours)}
            timeZone={venue.timezone}
          />
          <CourtClosures court={court} timeZone={venue.timezone} />
        </TabPanel>
        <TabPanel value="rules">
          <CourtRules
            attached={attached}
            court={court}
            dirty={settingsDirty}
            onChange={setSettings}
            onSaved={() => setSavedSettings(settings)}
            onUndo={() => setSettings(savedSettings)}
            settings={settings}
            venueId={venue.id}
          />
        </TabPanel>
      </Tabs>
    </div>
  );
}

function useCourtSave(
  court: Court,
  settings: CourtSettings,
  what: string,
  onSaved: () => void,
) {
  const router = useRouter();
  return useAction(
    async ({ idempotencyKey }) =>
      unwrap(
        await updateCourtAction(
          courtConfigInput(court.id, settings),
          idempotencyKey,
        ),
      ),
    {
      messages: {
        success: `${what} saved`,
        error: `${what} weren't saved. Your changes are still here.`,
      },
      report: (error) =>
        void report(error, {
          event: "hq.places.court_save_failed",
          tags: { what },
        }),
      onSuccess: () => {
        onSaved();
        router.refresh();
      },
    },
  );
}

function SaveRow({
  dirty,
  pending,
  label,
  onUndo,
  disabled,
}: {
  readonly dirty: boolean;
  readonly pending: boolean;
  readonly label: string;
  readonly onUndo: () => void;
  readonly disabled?: boolean;
}) {
  const online = useOnline();
  return (
    <div className="pl-submit">
      <span className="td-meta pl-submit__note">
        {!online
          ? "You're offline. Save when you're back online."
          : dirty
            ? "Unsaved changes"
            : "All changes saved"}
      </span>
      <Button disabled={!dirty || pending} onClick={onUndo} variant="ghost">
        Undo changes
      </Button>
      <Button
        disabled={!online || !dirty || disabled}
        loading={pending}
        type="submit"
        variant="primary"
      >
        {label}
      </Button>
    </div>
  );
}

function Problems({ problems }: { readonly problems: readonly string[] }) {
  if (problems.length === 0) return null;
  return (
    <ul className="pl-error" role="status">
      {problems.map((problem) => (
        <li key={problem}>{problem}</li>
      ))}
    </ul>
  );
}

function CourtDetails({
  court,
  settings,
  onChange,
  dirty,
  onSaved,
  onUndo,
  membershipConfigured,
  organizationId,
}: {
  readonly court: Court;
  readonly settings: CourtSettings;
  readonly onChange: (next: CourtSettings) => void;
  readonly dirty: boolean;
  readonly onSaved: () => void;
  readonly onUndo: () => void;
  readonly membershipConfigured: boolean;
  readonly organizationId: string;
}) {
  const [uploading, setUploading] = useState(false);
  const [tried, setTried] = useState(false);
  const save = useCourtSave(court, settings, "Court details", onSaved);
  const problems = settingsProblems(settings);
  const set = <K extends keyof CourtSettings>(
    key: K,
    value: CourtSettings[K],
  ) => onChange({ ...settings, [key]: value });
  return (
    <form
      aria-label="Court details"
      className="pl-form"
      noValidate
      onSubmit={(event) => {
        event.preventDefault();
        setTried(true);
        if (problems.length === 0) void save.run();
      }}
    >
      <h2 className="pl-block__title">The court</h2>
      <div className="pl-grid">
        <Field className="pl-grid__wide" label="Name">
          <Input
            maxLength={100}
            onChange={(event) => set("name", event.currentTarget.value)}
            value={settings.name}
          />
        </Field>
        <Field label="Surface">
          <Select
            onValueChange={(next) =>
              set(
                "surface",
                (next ?? settings.surface) as CourtSettings["surface"],
              )
            }
            options={COURT_SURFACE_OPTIONS.map((option) => ({
              value: option.id,
              label: option.label,
            }))}
            value={settings.surface}
          />
        </Field>
        <Field hint="Players at once, comfortably" label="Capacity">
          <NumberInput
            min={1}
            onValueChange={(next) => set("capacity", Number(next ?? 1))}
            value={settings.capacity}
          />
        </Field>
        <Field
          className="pl-grid__wide"
          hint={
            membershipConfigured
              ? undefined
              : "Members and tiers need a published membership first."
          }
          label="Who can book it"
        >
          <Select
            onValueChange={(next) =>
              set(
                "bookingPolicy",
                (next ?? "public") as CourtSettings["bookingPolicy"],
              )
            }
            options={bookingAudiences.map((option) => ({
              value: option.value,
              label: option.label,
              disabled:
                !membershipConfigured &&
                (option.value === "members" || option.value === "tiers"),
            }))}
            value={settings.bookingPolicy}
          />
        </Field>
      </div>
      <Switch
        checked={settings.lit}
        description="Keeps evening hours open after sunset."
        label="Lit after dark"
        onCheckedChange={(checked) => set("lit", checked)}
      />
      <PictureField
        hint="A wide, recognisable photo helps players find the right court."
        label="Court picture"
        onBusy={setUploading}
        onChange={(url) => set("imageUrl", url)}
        organizationId={organizationId}
        purpose="court"
        value={settings.imageUrl}
      />
      {tried ? <Problems problems={problems} /> : null}
      <SaveRow
        dirty={dirty}
        disabled={uploading}
        label="Save court details"
        onUndo={onUndo}
        pending={save.pending}
      />
    </form>
  );
}

function CourtHours({
  court,
  hours,
  onChange,
  dirty,
  onSaved,
  onUndo,
  membershipConfigured,
  timeZone,
}: {
  readonly court: Court;
  readonly hours: readonly HoursBlock[];
  readonly onChange: (next: readonly HoursBlock[]) => void;
  readonly dirty: boolean;
  readonly onSaved: () => void;
  readonly onUndo: () => void;
  readonly membershipConfigured: boolean;
  readonly timeZone: string;
}) {
  const router = useRouter();
  const shell = useShell();
  const [request, setRequest] = useState("");
  const problems = hoursProblems(hours);
  const update = (index: number, patch: Partial<HoursBlock>) =>
    onChange(
      hours.map((block, at) => (at === index ? { ...block, ...patch } : block)),
    );
  const save = useAction(
    async ({ idempotencyKey }) =>
      unwrap(
        await saveCourtHoursAction(
          { courtId: court.id, blocks: hoursInput(hours) },
          idempotencyKey,
        ),
      ),
    {
      messages: {
        success: `${court.name}'s weekly hours saved`,
        error: "The hours weren't saved. Your changes are still here.",
      },
      report: (error) =>
        void report(error, { event: "hq.places.court_hours_failed" }),
      onSuccess: () => {
        onSaved();
        router.refresh();
      },
    },
  );
  return (
    <div className="pl-hours">
      <section aria-labelledby="pl-ask-hours" className="pl-ask">
        <h2 className="pl-block__title" id="pl-ask-hours">
          Change the hours in words
        </h2>
        <p className="setup-quiet">
          Tell Ask Duna what to open or close on {court.name}. It prepares the
          change for you to approve; other hours and existing bookings stay.
          Times are in {timeZone}.
        </p>
        <form
          className="pl-ask__form"
          onSubmit={(event) => {
            event.preventDefault();
            if (!request.trim() || dirty) return;
            shell.openAsk(availabilityPrompt(request, court.name, timeZone));
            setRequest("");
          }}
        >
          <Textarea
            aria-label="Describe the court availability change"
            maxLength={2000}
            onChange={(event) => setRequest(event.currentTarget.value)}
            placeholder="Block Monday to Friday 9 am to noon for morning sessions"
            rows={3}
            value={request}
          />
          <Button
            disabled={!request.trim() || dirty}
            type="submit"
            variant="secondary"
          >
            Ask Duna to update hours
          </Button>
        </form>
        {dirty ? (
          <p className="td-meta" role="status">
            Save your manual changes before asking Duna to update hours.
          </p>
        ) : null}
      </section>

      <form
        aria-labelledby="pl-week-hours"
        className="pl-form"
        onSubmit={(event) => {
          event.preventDefault();
          if (problems.length === 0) void save.run();
        }}
      >
        <h2 className="pl-block__title" id="pl-week-hours">
          Set recurring court hours.
        </h2>
        <p className="setup-quiet">
          One or more windows a day, in {timeZone}. Existing bookings are kept.
        </p>
        <div className="pl-week">
          {dayNames.map((day, weekday) => {
            const windows = hours
              .map((block, index) => ({ block, index }))
              .filter(({ block }) => block.weekday === weekday);
            return (
              <section aria-label={day} className="pl-day" key={day}>
                <header className="pl-day__head">
                  <strong>{day}</strong>
                  <Button
                    onClick={() =>
                      onChange([
                        ...hours,
                        {
                          id: `draft-${crypto.randomUUID()}`,
                          weekday,
                          startsAtMinute: 8 * 60,
                          endsAtMinute: 22 * 60,
                          mode: "open",
                        } as HoursBlock,
                      ])
                    }
                    size="sm"
                    variant="ghost"
                  >
                    Add hours
                  </Button>
                </header>
                {windows.length === 0 ? (
                  <p className="td-meta">Closed</p>
                ) : (
                  <ul className="pl-day__windows">
                    {windows.map(({ block, index }) => (
                      <li className="pl-window" key={block.id}>
                        <Input
                          aria-label={`${day} start time`}
                          onChange={(event) =>
                            update(index, {
                              startsAtMinute: timeToMinute(
                                event.currentTarget.value,
                              ),
                            })
                          }
                          type="time"
                          value={minuteToTime(block.startsAtMinute)}
                        />
                        <span className="td-meta">to</span>
                        <Input
                          aria-label={`${day} end time`}
                          onChange={(event) =>
                            update(index, {
                              endsAtMinute: timeToMinute(
                                event.currentTarget.value,
                                true,
                              ),
                            })
                          }
                          type="time"
                          value={minuteToTime(block.endsAtMinute)}
                        />
                        <Select
                          aria-label={`${day} availability type`}
                          onValueChange={(next) =>
                            update(index, {
                              mode: (next ?? "open") as HoursBlock["mode"],
                            })
                          }
                          options={hoursModes.map((mode) => ({
                            value: mode.value,
                            label:
                              mode.value === "members-only" &&
                              !membershipConfigured
                                ? "Members only (needs a membership)"
                                : mode.label,
                            disabled:
                              mode.value === "members-only" &&
                              !membershipConfigured,
                          }))}
                          value={block.mode}
                        />
                        <IconButton
                          label={`Remove ${day} time window`}
                          onClick={() =>
                            onChange(hours.filter((_, at) => at !== index))
                          }
                          size="sm"
                        >
                          <Icon name="close" size="inline" />
                        </IconButton>
                        {block.effectiveFrom || block.effectiveTo ? (
                          <span className="td-meta pl-window__dates">
                            {block.effectiveFrom ?? "Any start"} to{" "}
                            {block.effectiveTo ?? "no end"}
                          </span>
                        ) : null}
                      </li>
                    ))}
                  </ul>
                )}
              </section>
            );
          })}
        </div>
        <Problems problems={problems} />
        <SaveRow
          dirty={dirty}
          disabled={problems.length > 0 || hours.length === 0}
          label="Save weekly hours"
          onUndo={onUndo}
          pending={save.pending}
        />
      </form>
    </div>
  );
}

function CourtClosures({
  court,
  timeZone,
}: {
  readonly court: Court;
  readonly timeZone: string;
}) {
  const router = useRouter();
  const online = useOnline();
  const confirm = useConfirm();
  const [startDate, setStartDate] = useState<string | null>(null);
  const [startTime, setStartTime] = useState("09:00");
  const [endDate, setEndDate] = useState<string | null>(null);
  const [endTime, setEndTime] = useState("17:00");
  const [reason, setReason] = useState("");
  const [tried, setTried] = useState(false);
  const problem = closureProblem({
    startDate,
    startTime,
    endDate,
    endTime,
    reason,
  });
  const when = useMemo(
    () =>
      new Intl.DateTimeFormat("en-US", {
        dateStyle: "medium",
        timeStyle: "short",
        timeZone,
      }),
    [timeZone],
  );
  const block = useAction(async ({ idempotencyKey }) => {
    const outcome = await confirm.run({
      tier: "confirm",
      title: `Close ${court.name} to new bookings?`,
      description: `From ${startDate} ${startTime} to ${endDate} ${endTime} (${timeZone}): ${reason.trim()}.`,
      affected:
        "Existing bookings in that time stay; staff see them to follow up.",
      verb: "Close the court",
      cancelLabel: "Keep it open",
      agentConfirm: `Closes the court ${court.name} to new bookings for a time`,
      perform: async () =>
        unwrap(
          await blockCourtTimeAction(
            {
              courtId: court.id,
              localStartsAt: `${startDate}T${startTime}`,
              localEndsAt: `${endDate}T${endTime}`,
              reason: reason.trim(),
            },
            idempotencyKey,
          ),
        ),
      success: `${court.name} closed for that time`,
      report,
    });
    if (outcome.status === "done") {
      setReason("");
      setTried(false);
      router.refresh();
    }
  });
  return (
    <form
      aria-labelledby="pl-closures"
      className="pl-form"
      noValidate
      onSubmit={(event) => {
        event.preventDefault();
        setTried(true);
        if (!problem) void block.run();
      }}
    >
      {confirm.dialog}
      <h2 className="pl-block__title" id="pl-closures">
        Close for a date or maintenance
      </h2>
      <div className="pl-grid">
        <Field label="Starts">
          <div className="pl-actions">
            <DatePicker
              aria-label="Start date"
              onValueChange={(date) => {
                setStartDate(date);
                if (!endDate) setEndDate(date);
              }}
              value={startDate}
            />
            <Input
              aria-label="Start time"
              onChange={(event) => setStartTime(event.currentTarget.value)}
              type="time"
              value={startTime}
            />
          </div>
        </Field>
        <Field label="Ends">
          <div className="pl-actions">
            <DatePicker
              aria-label="End date"
              onValueChange={setEndDate}
              value={endDate}
            />
            <Input
              aria-label="End time"
              onChange={(event) => setEndTime(event.currentTarget.value)}
              type="time"
              value={endTime}
            />
          </div>
        </Field>
        <Field className="pl-grid__wide" label="Reason">
          <Input
            maxLength={200}
            onChange={(event) => setReason(event.currentTarget.value)}
            placeholder="Net maintenance"
            value={reason}
          />
        </Field>
      </div>
      {tried && problem ? (
        <p className="pl-error" role="status">
          {problem}
        </p>
      ) : null}
      <div className="pl-submit">
        <span className="td-meta pl-submit__note">
          Times are in {timeZone}.
        </span>
        <Button
          disabled={!online}
          loading={block.pending}
          type="submit"
          variant="secondary"
        >
          Close the court
        </Button>
      </div>
      {court.overrides.length > 0 ? (
        <ul aria-label="Saved closures" className="pl-rows">
          {court.overrides.map((override) => (
            <li className="pl-row" key={override.id}>
              <span className="pl-row__main">
                <strong>{override.reason}</strong>
                <span className="td-meta">
                  {when.format(new Date(override.startsAt))} to{" "}
                  {when.format(new Date(override.endsAt))}
                </span>
              </span>
              <Chip kind="status">
                {override.mode === "maintenance" ? "Maintenance" : "Closed"}
              </Chip>
            </li>
          ))}
        </ul>
      ) : (
        <p className="setup-quiet">No closures saved.</p>
      )}
    </form>
  );
}

function CourtRules({
  court,
  settings,
  onChange,
  dirty,
  onSaved,
  onUndo,
  attached,
  venueId,
}: {
  readonly court: Court;
  readonly settings: CourtSettings;
  readonly onChange: (next: CourtSettings) => void;
  readonly dirty: boolean;
  readonly onSaved: () => void;
  readonly onUndo: () => void;
  readonly attached: readonly RatePlan[];
  readonly venueId: string;
}) {
  const router = useRouter();
  const confirm = useConfirm();
  const [lengths, setLengths] = useState(
    settings.durationOptionsMinutes.join(", "),
  );
  const [tried, setTried] = useState(false);
  const problems = settingsProblems(settings);
  const set = <K extends keyof CourtSettings>(
    key: K,
    value: CourtSettings[K],
  ) => onChange({ ...settings, [key]: value });
  const save = useAction(async ({ idempotencyKey }) => {
    const outcome = await confirm.run({
      tier: "confirm",
      title: `Save ${court.name}'s booking rules?`,
      description:
        "Lengths, buffers, the booking window and the cancellation policy change for new bookings.",
      affected: "Existing bookings keep the rules they were made with.",
      verb: "Save booking rules",
      cancelLabel: "Keep editing",
      agentConfirm: `Saves the booking rules for the court ${court.name}`,
      perform: async () =>
        unwrap(
          await updateCourtAction(
            courtConfigInput(court.id, settings),
            idempotencyKey,
          ),
        ),
      success: "Booking rules saved",
      report,
    });
    if (outcome.status === "done") {
      onSaved();
      router.refresh();
    }
  });
  return (
    <form
      aria-label="Pricing and rules"
      className="pl-form"
      noValidate
      onSubmit={(event) => {
        event.preventDefault();
        setTried(true);
        if (problems.length === 0) void save.run();
      }}
    >
      {confirm.dialog}
      <section aria-labelledby="pl-court-prices" className="pl-block">
        <header className="pl-block__head">
          <h2 className="pl-block__title" id="pl-court-prices">
            Prices
          </h2>
          <Link
            className="setup-link"
            href={`${hqHref("placeDetails", { venueId })}#prices`}
          >
            Manage prices
          </Link>
        </header>
        <p className="td-body" data-testid="court-price-count">
          {attached.length} price{attached.length === 1 ? "" : "s"} attached
        </p>
        {attached.length > 0 ? (
          <ul aria-label="Prices for this court" className="pl-rows">
            {attached.map((rate) => (
              <li className="pl-row" key={rate.id}>
                <span className="pl-row__main">
                  <strong>{rate.name}</strong>
                </span>
                <span className="pl-row__value td-num">
                  {ratePlanPrice(rate)}
                </span>
              </li>
            ))}
          </ul>
        ) : null}
        <p className="setup-quiet">
          When several prices apply, each player gets the lowest they qualify
          for. Ask Duna never changes a price.
        </p>
      </section>
      <section aria-labelledby="pl-court-length" className="pl-block">
        <h2 className="pl-block__title" id="pl-court-length">
          Length and start times
        </h2>
        <div className="pl-grid">
          <Field label="Shortest booking">
            <Select
              onValueChange={(next) =>
                set("minimumDurationMinutes", Number(next ?? 60))
              }
              options={minutesOptions([30, 45, 60, 90])}
              value={String(settings.minimumDurationMinutes)}
            />
          </Field>
          <Field label="Longest booking">
            <Select
              onValueChange={(next) =>
                set("maximumDurationMinutes", Number(next ?? 120))
              }
              options={minutesOptions([60, 90, 120, 180, 240])}
              value={String(settings.maximumDurationMinutes)}
            />
          </Field>
          <Field
            hint="Minutes, separated by commas"
            label="Lengths people can book"
          >
            <Input
              onBlur={() =>
                setLengths(settings.durationOptionsMinutes.join(", "))
              }
              onChange={(event) => {
                setLengths(event.currentTarget.value);
                set(
                  "durationOptionsMinutes",
                  parseLengths(event.currentTarget.value),
                );
              }}
              value={lengths}
            />
          </Field>
          <Field label="Start times">
            <Select
              onValueChange={(next) =>
                set("bookingIncrementMinutes", Number(next ?? 30))
              }
              options={[
                { value: "15", label: "Every 15 minutes" },
                { value: "30", label: "Every 30 minutes" },
                { value: "60", label: "Every hour" },
              ]}
              value={String(settings.bookingIncrementMinutes)}
            />
          </Field>
        </div>
      </section>
      <section aria-labelledby="pl-court-window" className="pl-block">
        <h2 className="pl-block__title" id="pl-court-window">
          Buffers and booking window
        </h2>
        <div className="pl-grid">
          <Field hint="Before each booking" label="Setup time">
            <Select
              onValueChange={(next) =>
                set("bufferBeforeMinutes", Number(next ?? 0))
              }
              options={minutesOptions([0, 10, 15, 30, 60], true)}
              value={String(settings.bufferBeforeMinutes)}
            />
          </Field>
          <Field hint="After each booking" label="Reset time">
            <Select
              onValueChange={(next) =>
                set("bufferAfterMinutes", Number(next ?? 0))
              }
              options={minutesOptions([0, 10, 15, 30, 60], true)}
              value={String(settings.bufferAfterMinutes)}
            />
          </Field>
          <Field hint="In minutes" label="Book at least this far ahead">
            <NumberInput
              min={0}
              onValueChange={(next) =>
                set("minimumNoticeMinutes", Number(next ?? 0))
              }
              value={settings.minimumNoticeMinutes}
            />
          </Field>
          <Field hint="In days" label="Book up to this far ahead">
            <NumberInput
              min={1}
              onValueChange={(next) =>
                set("maximumAdvanceDays", Number(next ?? 1))
              }
              value={settings.maximumAdvanceDays}
            />
          </Field>
        </div>
      </section>
      <section aria-labelledby="pl-court-cancel" className="pl-block">
        <h2 className="pl-block__title" id="pl-court-cancel">
          Cancellation policy
        </h2>
        <div className="pl-grid">
          <Field className="pl-grid__wide" label="Policy title">
            <Input
              maxLength={120}
              onChange={(event) =>
                set("policyTitle", event.currentTarget.value)
              }
              value={settings.policyTitle}
            />
          </Field>
          <Field className="pl-grid__wide" label="Policy words">
            <Textarea
              maxLength={6000}
              onChange={(event) =>
                set("policyMarkdown", event.currentTarget.value)
              }
              rows={5}
              value={settings.policyMarkdown}
            />
          </Field>
          <Field hint="Hours before the booking" label="Refund until">
            <NumberInput
              min={0}
              onValueChange={(next) =>
                set("refundBeforeHours", Number(next ?? 0))
              }
              value={settings.refundBeforeHours}
            />
          </Field>
          <Field hint="Hours before the booking" label="Credit until">
            <NumberInput
              min={0}
              onValueChange={(next) =>
                set("creditBeforeHours", Number(next ?? 0))
              }
              value={settings.creditBeforeHours}
            />
          </Field>
          <Field className="pl-grid__wide" label="After that" optional>
            <Input
              onChange={(event) =>
                set("lateCancellation", event.currentTarget.value)
              }
              placeholder="No refund inside the cancellation window."
              value={settings.lateCancellation}
            />
          </Field>
        </div>
        <Switch
          checked={settings.requireFullScroll}
          description="Checkout waits until the player reaches the end."
          label="Players read the whole policy"
          onCheckedChange={(checked) => set("requireFullScroll", checked)}
        />
      </section>
      {tried ? <Problems problems={problems} /> : null}
      <SaveRow
        dirty={dirty}
        label="Save booking rules"
        onUndo={() => {
          onUndo();
          setLengths(court.durationOptionsMinutes.join(", "));
        }}
        pending={save.pending}
      />
    </form>
  );
}
