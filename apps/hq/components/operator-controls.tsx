"use client";

import type { OperatorWorkspace } from "@duna/api";
import { COURT_SURFACE_OPTIONS, formatMoney } from "@duna/core";
import { Badge, Numeric } from "@duna/ui";
import { upload } from "@vercel/blob/client";
import {
  CalendarRange,
  Camera,
  Check,
  CircleAlert,
  CircleDollarSign,
  Plus,
  Sparkles,
  Users,
  UsersRound,
  UploadCloud,
  Waves,
  X,
} from "lucide-react";
import { useRouter } from "next/navigation";
import {
  useActionState,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from "react";
import {
  createCourtAction,
  createRatePlanAction,
  type OperatorActionState,
} from "@/app/actions";
import { DunaDateTimePicker } from "./duna-date-time-picker";
import { createCourtMediaPath, optimizeImageUpload } from "@/lib/media-storage";

const initialOperatorActionState: OperatorActionState = {
  status: "idle",
  message: "",
};

function ActionNotice({ state }: { readonly state: OperatorActionState }) {
  if (state.status === "idle") return null;
  return (
    <p
      className={`operator-action-notice operator-action-notice--${state.status}`}
      role={state.status === "error" ? "alert" : "status"}
    >
      {state.status === "success" ? (
        <Check aria-hidden size={15} />
      ) : (
        <CircleAlert aria-hidden size={15} />
      )}
      {state.message}
    </p>
  );
}

function SubmitButton({
  pending,
  children,
  secondary,
  disabled,
}: {
  readonly pending: boolean;
  readonly children: ReactNode;
  readonly secondary?: boolean;
  readonly disabled?: boolean;
}) {
  return (
    <button
      className={`hq-button ${
        secondary ? "hq-button--secondary" : "hq-button--primary"
      }`}
      disabled={pending || disabled}
      type="submit"
    >
      {pending ? "Saving…" : children}
    </button>
  );
}

function MoneyInput({
  className,
  hint,
  label,
  name,
  defaultValue,
  required,
}: {
  readonly className?: string;
  readonly hint?: string;
  readonly label: string;
  readonly name: string;
  readonly defaultValue?: string;
  readonly required?: boolean;
}) {
  return (
    <label className={className}>
      <span>{label}</span>
      <span className="operator-money-input">
        <small>$</small>
        <input
          type="number"
          name={name}
          min="0"
          step="0.01"
          defaultValue={defaultValue}
          required={required}
          inputMode="decimal"
        />
      </span>
      {hint && <small className="operator-money-input__hint">{hint}</small>}
    </label>
  );
}

export function RatePlanComposer({
  workspace,
  venueId,
}: {
  readonly workspace: OperatorWorkspace;
  readonly venueId?: string;
}) {
  const [state, action, pending] = useActionState(
    createRatePlanAction,
    initialOperatorActionState,
  );
  const eligibleCourts = useMemo(
    () =>
      workspace.venues
        .filter((venue) => !venueId || venue.id === venueId)
        .flatMap((venue) =>
          venue.courts.map((court) => ({
            id: court.id,
            name: court.name,
            venueName: venue.name,
          })),
        ),
    [venueId, workspace.venues],
  );
  const [courtIds, setCourtIds] = useState<Set<string>>(
    () => new Set(eligibleCourts.map((court) => court.id)),
  );
  const [audience, setAudience] = useState<"everyone" | "selected-users">(
    "everyone",
  );
  const [personIds, setPersonIds] = useState<Set<string>>(new Set());
  const [personQuery, setPersonQuery] = useState("");
  const [weekdays, setWeekdays] = useState<Set<number>>(
    new Set([0, 1, 2, 3, 4, 5, 6]),
  );
  const [dateMode, setDateMode] = useState<"ongoing" | "range" | "specific">(
    "ongoing",
  );
  const [startsOn, setStartsOn] = useState("");
  const [endsOn, setEndsOn] = useState("");
  const [specificDateDraft, setSpecificDateDraft] = useState("");
  const [specificDates, setSpecificDates] = useState<string[]>([]);
  const visiblePeople = useMemo(() => {
    const query = personQuery.trim().toLowerCase();
    return workspace.people
      .filter(
        (person) =>
          person.status === "active" &&
          (!query ||
            person.displayName.toLowerCase().includes(query) ||
            person.email?.toLowerCase().includes(query)),
      )
      .sort((left, right) => {
        const selectedDifference =
          Number(personIds.has(right.personId)) -
          Number(personIds.has(left.personId));
        return (
          selectedDifference ||
          left.displayName.localeCompare(right.displayName)
        );
      })
      .slice(0, 12);
  }, [personIds, personQuery, workspace.people]);
  const weekdayNames = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

  function toggleSetValue<T>(
    setter: (value: Set<T>) => void,
    current: Set<T>,
    value: T,
  ) {
    const next = new Set(current);
    if (next.has(value)) next.delete(value);
    else next.add(value);
    setter(next);
  }

  function addSpecificDate() {
    if (!specificDateDraft || specificDates.includes(specificDateDraft)) return;
    setSpecificDates((current) => [...current, specificDateDraft].sort());
    setSpecificDateDraft("");
  }

  return (
    <section
      className="hq-card operator-control-card rate-plan-builder"
      id="court-pricing"
    >
      <header className="hq-card-heading">
        <div>
          <span className="hq-eyebrow">Court pricing</span>
          <h2>Build a rate plan</h2>
          <p>
            Choose the courts, dates, and people this price is for. When more
            than one plan applies, Duna automatically gives the player the
            lowest qualified price.
          </p>
        </div>
        <CircleDollarSign aria-hidden size={25} />
      </header>
      <form action={action} className="operator-form">
        <input name="audience" type="hidden" value={audience} />
        <input
          name="courtIds"
          type="hidden"
          value={JSON.stringify([...courtIds])}
        />
        <input
          name="eligiblePersonIds"
          type="hidden"
          value={JSON.stringify([...personIds])}
        />
        <input
          name="weekdays"
          type="hidden"
          value={JSON.stringify([...weekdays].sort())}
        />
        <input
          name="specificDates"
          type="hidden"
          value={JSON.stringify(dateMode === "specific" ? specificDates : [])}
        />
        <input
          name="startsOn"
          type="hidden"
          value={dateMode === "range" ? startsOn : ""}
        />
        <input
          name="endsOn"
          type="hidden"
          value={dateMode === "range" ? endsOn : ""}
        />

        <section className="rate-plan-step">
          <header>
            <span>1</span>
            <div>
              <h3>Name the plan</h3>
              <p>Use a name staff will recognize when comparing plans.</p>
            </div>
          </header>
          <div className="operator-form-grid operator-form-grid--two">
            <label>
              <span>Plan name</span>
              <input
                name="name"
                placeholder="Weekday mornings"
                maxLength={80}
                required
              />
            </label>
            <label>
              <span>Price duration</span>
              <select name="rateUnitMinutes" defaultValue="60">
                <option value="30">Per 30 minutes</option>
                <option value="60">Per hour</option>
                <option value="90">Per 90 minutes</option>
                <option value="120">Per 2 hours</option>
              </select>
            </label>
          </div>
        </section>

        <section className="rate-plan-step rate-plan-step--pricing">
          <header>
            <span>2</span>
            <div>
              <h3>Set the prices</h3>
              <p>
                Start with the fallback. Add a public or member price only when
                it differs.
              </p>
            </div>
          </header>
          <div className="rate-plan-price-grid">
            <MoneyInput
              className="rate-plan-price-field rate-plan-price-field--base"
              label="Base price"
              hint="Required fallback for every eligible booking."
              name="baseAmount"
              defaultValue="0.00"
              required
            />
            <MoneyInput
              className="rate-plan-price-field"
              label="Public price"
              hint="Optional · used for non-members."
              name="nonMemberAmount"
            />
            <MoneyInput
              className="rate-plan-price-field"
              label="Member price"
              hint="Optional · used for active members."
              name="memberAmount"
            />
          </div>
          <div className="rate-plan-lowest-rule">
            <Sparkles aria-hidden size={17} />
            <p>
              <strong>Lowest qualified price wins.</strong> If plans overlap,
              Duna gives each player the lowest price they qualify for.
            </p>
          </div>
        </section>

        <section className="rate-plan-step">
          <header>
            <span>3</span>
            <div>
              <h3>Choose where and when it applies</h3>
              <p>Combine courts, weekdays, and an optional date boundary.</p>
            </div>
          </header>
          <div className="rate-plan-subsection">
            <strong>Courts</strong>
            <div className="rate-plan-choice-grid">
              {eligibleCourts.map((court) => (
                <label key={court.id}>
                  <input
                    checked={courtIds.has(court.id)}
                    onChange={() =>
                      toggleSetValue(setCourtIds, courtIds, court.id)
                    }
                    type="checkbox"
                  />
                  <span>
                    <strong>{court.name}</strong>
                    {!venueId && <small>{court.venueName}</small>}
                  </span>
                </label>
              ))}
              {eligibleCourts.length === 0 && (
                <p className="rate-plan-empty-choice">
                  Add a court first, then return here to attach pricing.
                </p>
              )}
            </div>
          </div>
          <div className="rate-plan-subsection">
            <strong>Days of the week</strong>
            <div className="rate-plan-weekdays">
              {weekdayNames.map((day, weekday) => (
                <button
                  aria-pressed={weekdays.has(weekday)}
                  key={day}
                  onClick={() => toggleSetValue(setWeekdays, weekdays, weekday)}
                  type="button"
                >
                  {day}
                </button>
              ))}
            </div>
          </div>
          <div className="rate-plan-subsection">
            <strong>Date coverage</strong>
            <div className="rate-plan-segmented" role="group">
              {(
                [
                  ["ongoing", "Ongoing"],
                  ["range", "Date range"],
                  ["specific", "Certain dates"],
                ] as const
              ).map(([value, label]) => (
                <button
                  aria-pressed={dateMode === value}
                  key={value}
                  onClick={() => setDateMode(value)}
                  type="button"
                >
                  {label}
                </button>
              ))}
            </div>
            {dateMode === "range" && (
              <div className="rate-plan-date-range">
                <DunaDateTimePicker
                  dateOnly
                  label="Starts"
                  onChange={(value) => setStartsOn(value.date)}
                  value={{ date: startsOn, time: "00:00" }}
                />
                <span aria-hidden>through</span>
                <DunaDateTimePicker
                  dateOnly
                  label="Ends"
                  minDate={startsOn || undefined}
                  onChange={(value) => setEndsOn(value.date)}
                  value={{ date: endsOn, time: "23:59" }}
                />
              </div>
            )}
            {dateMode === "specific" && (
              <div className="rate-plan-specific-dates">
                <div>
                  <DunaDateTimePicker
                    dateOnly
                    label="Add a date"
                    onChange={(value) => setSpecificDateDraft(value.date)}
                    value={{ date: specificDateDraft, time: "00:00" }}
                  />
                  <button
                    className="hq-button hq-button--secondary hq-button--compact"
                    disabled={!specificDateDraft}
                    onClick={addSpecificDate}
                    type="button"
                  >
                    <Plus aria-hidden size={15} /> Add date
                  </button>
                </div>
                <div className="rate-plan-date-chips">
                  {specificDates.map((date) => (
                    <span key={date}>
                      <CalendarRange aria-hidden size={14} />
                      {new Intl.DateTimeFormat("en-US", {
                        month: "short",
                        day: "numeric",
                        year: "numeric",
                      }).format(new Date(`${date}T12:00:00`))}
                      <button
                        aria-label={`Remove ${date}`}
                        onClick={() =>
                          setSpecificDates((current) =>
                            current.filter((candidate) => candidate !== date),
                          )
                        }
                        type="button"
                      >
                        <X aria-hidden size={13} />
                      </button>
                    </span>
                  ))}
                </div>
              </div>
            )}
          </div>
        </section>

        <section className="rate-plan-step">
          <header>
            <span>4</span>
            <div>
              <h3>Choose who qualifies</h3>
              <p>Make this visible to everyone or only named Duna users.</p>
            </div>
          </header>
          <div className="rate-plan-audience-options">
            <button
              aria-pressed={audience === "everyone"}
              onClick={() => setAudience("everyone")}
              type="button"
            >
              <Users aria-hidden size={19} />
              <span>
                <strong>Everyone</strong>
                <small>Any eligible booker can qualify.</small>
              </span>
            </button>
            <button
              aria-pressed={audience === "selected-users"}
              onClick={() => setAudience("selected-users")}
              type="button"
            >
              <UsersRound aria-hidden size={19} />
              <span>
                <strong>Selected users</strong>
                <small>Only the people you choose below.</small>
              </span>
            </button>
          </div>
          {audience === "selected-users" && (
            <div className="rate-plan-people-picker">
              <input
                aria-label="Search people"
                onChange={(event) => setPersonQuery(event.target.value)}
                placeholder="Search players, members, and staff…"
                type="search"
                value={personQuery}
              />
              <div>
                {visiblePeople.map((person) => (
                  <label key={person.personId}>
                    <input
                      checked={personIds.has(person.personId)}
                      onChange={() =>
                        toggleSetValue(setPersonIds, personIds, person.personId)
                      }
                      type="checkbox"
                    />
                    <span>
                      <strong>{person.displayName}</strong>
                      <small>
                        {person.membershipName ??
                          person.roles.join(" · ") ??
                          "Duna user"}
                      </small>
                    </span>
                  </label>
                ))}
              </div>
              <small>{personIds.size} selected</small>
            </div>
          )}
        </section>

        <label className="operator-confirmation rate-plan-review">
          <input type="checkbox" name="confirmed" value="true" required />
          <span>
            <strong>I reviewed the prices and eligibility.</strong>
            Duna will audit this plan and always apply the lowest price a user
            qualifies for.
          </span>
        </label>
        <div className="operator-form-footer">
          <ActionNotice state={state} />
          <SubmitButton
            disabled={
              courtIds.size === 0 ||
              weekdays.size === 0 ||
              (audience === "selected-users" && personIds.size === 0) ||
              (dateMode === "range" &&
                (!startsOn || !endsOn || endsOn < startsOn)) ||
              (dateMode === "specific" && specificDates.length === 0)
            }
            pending={pending}
          >
            <Plus aria-hidden size={16} /> Create rate plan
          </SubmitButton>
        </div>
      </form>
      {workspace.ratePlans.length > 0 && !venueId && (
        <div className="operator-compact-list">
          {workspace.ratePlans.map((rate) => (
            <article key={rate.id}>
              <span>
                <strong>{rate.name}</strong>
                <small>
                  {rate.courtIds.length} court
                  {rate.courtIds.length === 1 ? "" : "s"} ·{" "}
                  {rate.audience === "selected-users"
                    ? `${rate.eligiblePersonIds.length} selected users`
                    : "everyone"}
                </small>
              </span>
              <Numeric>
                {formatMoney(
                  rate.nonMemberAmountMinor ?? rate.baseAmountMinor,
                  rate.currency,
                )}
              </Numeric>
            </article>
          ))}
        </div>
      )}
    </section>
  );
}

export function CourtComposer({
  workspace,
  redirectVenueId,
}: {
  readonly workspace: OperatorWorkspace;
  readonly redirectVenueId?: string;
}) {
  const router = useRouter();
  const [state, action, pending] = useActionState(
    createCourtAction,
    initialOperatorActionState,
  );
  const [courtImageUrl, setCourtImageUrl] = useState("");
  const [courtName, setCourtName] = useState("");
  const [selectedVenueId, setSelectedVenueId] = useState(
    redirectVenueId ?? workspace.venues[0]?.id ?? "",
  );
  const [surface, setSurface] = useState("sand");
  const [capacity, setCapacity] = useState("12");
  const [uploadState, setUploadState] = useState<
    "idle" | "uploading" | "ready" | "error"
  >("idle");
  const [uploadMessage, setUploadMessage] = useState("");
  const hasVenues = workspace.venues.length > 0;
  const membershipConfigured = workspace.catalog.some(
    (item) =>
      item.type === "plan" &&
      item.subtype === "membership" &&
      item.status === "active",
  );
  const selectedVenue = workspace.venues.find(
    (venue) => venue.id === selectedVenueId,
  );
  useEffect(() => {
    if (state.status === "success" && state.entityId && redirectVenueId) {
      router.push(
        `/setup/places/${redirectVenueId}/courts/${state.entityId}?created=true`,
      );
    }
  }, [redirectVenueId, router, state.entityId, state.status]);
  const uploadCourtImage = async (file?: File) => {
    if (!file) return;
    setUploadState("uploading");
    setUploadMessage("Optimizing your court image…");
    try {
      const prepared = await optimizeImageUpload(file);
      const stored = await upload(
        createCourtMediaPath(workspace.organization.id, prepared.type),
        prepared,
        {
          access: "public",
          clientPayload: JSON.stringify({
            organizationId: workspace.organization.id,
            fileName: prepared.name,
            contentType: prepared.type,
            size: prepared.size,
            purpose: "court",
          }),
          contentType: prepared.type,
          handleUploadUrl: "/api/media/upload",
          onUploadProgress: ({ percentage }) => {
            setUploadMessage(`Uploading… ${Math.round(percentage)}%`);
          },
        },
      );
      if (!stored.url) {
        throw new Error("Duna storage did not return a court image URL.");
      }
      setCourtImageUrl(stored.url);
      setUploadState("ready");
      setUploadMessage("Court image optimized and ready.");
    } catch (error) {
      setUploadState("error");
      setUploadMessage(
        error instanceof Error ? error.message : "Court image upload failed.",
      );
    }
  };
  return (
    <section
      className="hq-card operator-control-card court-composer"
      id="court-builder"
    >
      <header className="hq-card-heading">
        <div>
          <span className="hq-eyebrow">Facility builder</span>
          <h2>Place a court in your facility</h2>
          <p>
            Give each court its own identity, operating rules, and visual place
            inside the venue.
          </p>
        </div>
        <Waves aria-hidden size={24} />
      </header>
      <form action={action} className="operator-form court-builder">
        <aside
          className={`court-builder__preview ${
            courtImageUrl ? "court-builder__preview--image" : ""
          }`}
          style={
            courtImageUrl
              ? {
                  backgroundImage: `linear-gradient(180deg, rgba(6, 24, 38, .08), rgba(6, 24, 38, .88)), url("${courtImageUrl}")`,
                }
              : undefined
          }
        >
          <header>
            <Badge tone="warning">Draft court</Badge>
            <Camera aria-hidden size={18} />
          </header>
          <span className="court-builder__mark">
            <Waves aria-hidden size={28} />
          </span>
          <footer>
            <small>{selectedVenue?.name ?? "Choose a venue"}</small>
            <strong>{courtName || "Your new court"}</strong>
            <span>
              {surface.replace("-", " ")} · up to {capacity || "—"} players
            </span>
          </footer>
        </aside>

        <div className="court-builder__steps">
          <fieldset className="court-builder__step">
            <legend>
              <i>1</i>
              <span>
                <strong>Place it</strong>
                Choose where this court lives.
              </span>
            </legend>
            <div className="operator-form-grid operator-form-grid--two">
              <label>
                <span>Venue</span>
                <select
                  name="venueId"
                  required
                  disabled={!hasVenues}
                  value={selectedVenueId}
                  onChange={(event) => setSelectedVenueId(event.target.value)}
                >
                  {workspace.venues.map((venue) => (
                    <option key={venue.id} value={venue.id}>
                      {venue.name} · {venue.status}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                <span>Court name</span>
                <input
                  name="name"
                  onChange={(event) => setCourtName(event.target.value)}
                  placeholder="Court 3"
                  required
                  value={courtName}
                />
              </label>
              <div className="operator-field--wide operator-venue-image">
                <span>Court image</span>
                <label className="operator-venue-image__upload">
                  <UploadCloud aria-hidden size={18} />
                  <span>
                    <strong>
                      {courtImageUrl
                        ? "Replace court image"
                        : "Add court image"}
                    </strong>
                    <small>
                      A clear wide photo helps players find the right court.
                    </small>
                  </span>
                  <input
                    accept="image/avif,image/jpeg,image/png,image/webp"
                    disabled={uploadState === "uploading"}
                    onChange={(event) => {
                      void uploadCourtImage(event.target.files?.[0]);
                    }}
                    type="file"
                  />
                </label>
                {uploadMessage && (
                  <p
                    className={`operator-upload-status operator-upload-status--${uploadState}`}
                    role={uploadState === "error" ? "alert" : "status"}
                  >
                    {uploadMessage}
                  </p>
                )}
                <input name="imageUrl" type="hidden" value={courtImageUrl} />
              </div>
            </div>
          </fieldset>

          <fieldset className="court-builder__step">
            <legend>
              <i>2</i>
              <span>
                <strong>Describe the space</strong>
                Set what players should expect.
              </span>
            </legend>
            <div className="operator-form-grid operator-form-grid--two">
              <label>
                <span>Surface</span>
                <select
                  name="surface"
                  value={surface}
                  onChange={(event) => setSurface(event.target.value)}
                >
                  {COURT_SURFACE_OPTIONS.map((option) => (
                    <option key={option.id} value={option.id}>
                      {option.label}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                <span>Comfortable capacity</span>
                <input
                  type="number"
                  name="capacity"
                  min="1"
                  onChange={(event) => setCapacity(event.target.value)}
                  required
                  value={capacity}
                />
              </label>
              <label>
                <span>Booking audience</span>
                <select name="bookingPolicy" defaultValue="public">
                  <option value="public">Public</option>
                  <option disabled={!membershipConfigured} value="members">
                    {membershipConfigured
                      ? "Members"
                      : "Members · publish a membership first"}
                  </option>
                  <option disabled={!membershipConfigured} value="tiers">
                    {membershipConfigured
                      ? "Selected tiers"
                      : "Selected tiers · membership needed"}
                  </option>
                  <option value="staff">Staff only</option>
                  <option value="none">Not independently bookable</option>
                </select>
              </label>
              <label className="operator-switch court-builder__lighting">
                <input type="checkbox" name="lit" value="true" />
                <span>
                  <strong>Lit after dark</strong>
                  Keep evening slots available after sunset.
                </span>
              </label>
            </div>
          </fieldset>

          <fieldset className="court-builder__step">
            <legend>
              <i>3</i>
              <span>
                <strong>Make it bookable</strong>
                Choose the prices, lengths, and guardrails.
              </span>
            </legend>
            <div className="operator-form-grid operator-form-grid--two">
              <label className="operator-field--wide">
                <span>Rate plan</span>
                <select name="ratePlanId" defaultValue="">
                  <option value="">Choose before activation</option>
                  {workspace.ratePlans.map((rate) => (
                    <option key={rate.id} value={rate.id}>
                      {rate.name} ·{" "}
                      {formatMoney(rate.baseAmountMinor, rate.currency)}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                <span>Minimum duration</span>
                <select name="minimumDurationMinutes" defaultValue="60">
                  <option value="30">30 min</option>
                  <option value="60">60 min</option>
                  <option value="90">90 min</option>
                </select>
              </label>
              <label>
                <span>Maximum duration</span>
                <select name="maximumDurationMinutes" defaultValue="120">
                  <option value="60">60 min</option>
                  <option value="90">90 min</option>
                  <option value="120">2 hours</option>
                  <option value="180">3 hours</option>
                </select>
              </label>
              <label>
                <span>Bookable lengths</span>
                <input
                  name="durationOptionsMinutes"
                  defaultValue="60,90,120"
                  placeholder="60,90,120"
                  required
                />
              </label>
              <label>
                <span>Start-time increment</span>
                <select name="bookingIncrementMinutes" defaultValue="30">
                  <option value="15">Every 15 min</option>
                  <option value="30">Every 30 min</option>
                  <option value="60">Every hour</option>
                </select>
              </label>
              <label>
                <span>Setup buffer</span>
                <select name="bufferBeforeMinutes" defaultValue="0">
                  <option value="0">None</option>
                  <option value="10">10 min</option>
                  <option value="15">15 min</option>
                  <option value="30">30 min</option>
                </select>
              </label>
              <label>
                <span>Reset buffer</span>
                <select name="bufferAfterMinutes" defaultValue="0">
                  <option value="0">None</option>
                  <option value="10">10 min</option>
                  <option value="15">15 min</option>
                  <option value="30">30 min</option>
                </select>
              </label>
              <label>
                <span>Minimum notice</span>
                <select name="minimumNoticeMinutes" defaultValue="60">
                  <option value="0">None</option>
                  <option value="60">1 hour</option>
                  <option value="240">4 hours</option>
                  <option value="1440">24 hours</option>
                </select>
              </label>
              <label>
                <span>Book ahead</span>
                <select name="maximumAdvanceDays" defaultValue="90">
                  <option value="14">14 days</option>
                  <option value="30">30 days</option>
                  <option value="90">90 days</option>
                  <option value="365">1 year</option>
                </select>
              </label>
            </div>
          </fieldset>
        </div>
        {!hasVenues && (
          <p className="operator-inline-warning">
            <CircleAlert aria-hidden size={15} /> Create a venue first.
          </p>
        )}
        <div className="operator-form-footer">
          <ActionNotice state={state} />
          <SubmitButton
            pending={pending}
            disabled={!hasVenues || uploadState === "uploading"}
          >
            <Plus aria-hidden size={16} /> Add court to facility
          </SubmitButton>
        </div>
      </form>
    </section>
  );
}
