"use client";
import {
  Button,
  Checkbox,
  Chip,
  Field,
  Input,
  Select,
  Textarea,
  Notice,
} from "@duna/ui/tideline";
import { upload } from "@vercel/blob/client";
import type { SandDataOverview } from "@duna/api";
import type { PersonSummary } from "@duna/core";
import { useActionState, useEffect, useMemo, useRef, useState } from "react";
import {
  applyProfessionalEventResearchAction,
  linkSandPlayerAction,
  refreshAvpLeagueAction,
  refreshAvpTournamentsAction,
  refreshFivbIndexAction,
  removeProfessionalEventMediaAction,
  removeProfessionalWatchOptionAction,
  researchProfessionalEventAction,
  saveAvpRosterAssignmentAction,
  saveProfessionalEventEditorialAction,
  saveProfessionalEventMediaAction,
  saveProfessionalMatchScheduleAction,
  saveProfessionalWatchOptionAction,
  type SandActionState,
} from "@/components/admin/sand-actions";
import {
  createProfessionalEventMediaPath,
  optimizeImageUpload,
} from "@/lib/media-storage";
import { AddressEntry, type AddressValue } from "./address-fields";
import { PlayerCombobox, type PlayerComboboxOption } from "./player-combobox";
import {
  eventBroadcastCoverage,
  filterProfessionalEvents,
  professionalEventDivisionLabel,
  professionalEventTour,
  type ProfessionalEvent,
  type ProfessionalStatusFilter,
  type ProfessionalTourFilter,
} from "./pro-tour-admin-helpers";
import { TimezoneSelect } from "./timezone-select";
import { FormNotice } from "./tool-parts";
const initialState: SandActionState = { status: "idle", message: "" };
const webOrigin =
  process.env.NEXT_PUBLIC_DUNA_WEB_URL?.replace(/\/$/, "") ??
  "https://duna.coach";
type AvpTeam = SandDataOverview["avpTeams"][number];
type WatchOption = ProfessionalEvent["watchOptions"][number];
export type ProfessionalTourTool =
  | "overview"
  | "events"
  | "editorial"
  | "research"
  | "schedule"
  | "broadcasts"
  | "rosters"
  | "mappings"
  | "sources";
function playerOptions(
  players: readonly PersonSummary[],
): readonly PlayerComboboxOption[] {
  return players.map((player) => ({
    id: player.id,
    displayName: player.displayName,
    handle: player.handle,
    isProfessional: player.isProfessional,
    profileClaimStatus: player.profileClaimStatus,
    rating: player.rating.display,
  }));
}
function ActionFeedback({ state }: { readonly state: SandActionState }) {
  return <FormNotice state={state} />;
}
function Pagination({
  count,
  page,
  pageSize,
  setPage,
}: {
  readonly count: number;
  readonly page: number;
  readonly pageSize: number;
  readonly setPage: (page: number) => void;
}) {
  const pageCount = Math.max(1, Math.ceil(count / pageSize));
  if (pageCount <= 1) return null;
  return (
    <nav aria-label="Pagination">
      <Button
        type="submit"
        disabled={page <= 0}
        onClick={() => setPage(page - 1)}
        variant="secondary"
      >
        Previous
      </Button>
      <span>
        Page {page + 1} of {pageCount}
      </span>
      <Button
        type="submit"
        disabled={page >= pageCount - 1}
        onClick={() => setPage(page + 1)}
        variant="secondary"
      >
        Next
      </Button>
    </nav>
  );
}
function dateLabel(value?: string) {
  if (!value) return "Date pending";
  return new Intl.DateTimeFormat("en-US", {
    day: "numeric",
    month: "short",
    year: "numeric",
    timeZone: "UTC",
  }).format(new Date(`${value}T12:00:00Z`));
}
function dateRange(event: ProfessionalEvent) {
  if (!event.startsOn) return "Date pending";
  if (!event.endsOn || event.endsOn === event.startsOn) {
    return dateLabel(event.startsOn);
  }
  return `${dateLabel(event.startsOn)} – ${dateLabel(event.endsOn)}`;
}
function syncedLabel(value: string) {
  return new Intl.DateTimeFormat("en-US", {
    dateStyle: "medium",
    timeStyle: "short",
  }).format(new Date(value));
}
function eventTone(
  event: ProfessionalEvent,
): "neutral" | "positive" | "warning" {
  if (event.live || event.status === "live") return "positive";
  if (event.status === "upcoming") return "warning";
  return "neutral";
}
function eventTourLabel(event: ProfessionalEvent) {
  return professionalEventTour(event) === "avp" ? "AVP" : "FIVB";
}
function FivbRefreshForm() {
  const [state, action, pending] = useActionState(
    refreshFivbIndexAction,
    initialState,
  );
  return (
    <form action={action}>
      <Field label="FIVB season">
        <Input
          defaultValue={String(new Date().getUTCFullYear())}
          name="season"
          type="number"
        />
      </Field>
      <Button type="submit" disabled={pending} variant="primary">
        {pending ? null : null}
        Refresh schedule + event details
      </Button>
      <ActionFeedback state={state} />
    </form>
  );
}
function AvpRefreshForm({ season }: { readonly season: number }) {
  const [state, action, pending] = useActionState(
    refreshAvpLeagueAction,
    initialState,
  );
  return (
    <form action={action}>
      <Field label="AVP League season">
        <Input defaultValue={String(season)} name="season" type="number" />
      </Field>
      <Button type="submit" disabled={pending} variant="primary">
        {pending ? null : null}
        Refresh teams, standings + matches
      </Button>
      <ActionFeedback state={state} />
    </form>
  );
}
function AvpTournamentRefreshForm({ season }: { readonly season: number }) {
  const [state, action, pending] = useActionState(
    refreshAvpTournamentsAction,
    initialState,
  );
  return (
    <form action={action}>
      <Field label="AVP tournament season">
        <Input defaultValue={String(season)} name="season" type="number" />
      </Field>
      <Button type="submit" disabled={pending} variant="primary">
        {pending ? null : null}
        Refresh draws + live scores
      </Button>
      <ActionFeedback state={state} />
    </form>
  );
}
function ProfessionalSyncControls({
  currentAvpSeason,
  data,
}: {
  readonly currentAvpSeason: number;
  readonly data: SandDataOverview;
}) {
  const fivbSource = data.sources.find(
    (source) => source.slug === "fivb-12ndr",
  );
  const avpSource = data.sources.find((source) => source.slug === "avp-league");
  const avpTournamentSource = data.sources.find(
    (source) => source.slug === "avp-tournaments",
  );
  return (
    <section id="source-sync" className="adm-card">
      <header className="adm-card__head">
        <div>
          <span className="td-meta">Source control</span>
          <h2>Refresh professional data</h2>
        </div>
      </header>
      <p>
        Pull the official source first. Duna preserves reviewed player mappings,
        substitutions, and broadcast guidance across later syncs.
      </p>
      <div>
        <article>
          <span>VW</span>
          <div className="adm-row-main">
            <strong>Volleyball World Beach Pro Tour</strong>
            <small>
              {fivbSource?.latestImportedAt
                ? `Last import ${syncedLabel(fivbSource.latestImportedAt)}`
                : "No completed import"}
            </small>
          </div>
          <FivbRefreshForm />
        </article>
        <article>
          <span>AVP</span>
          <div className="adm-row-main">
            <strong>AVP League</strong>
            <small>
              {avpSource?.latestImportedAt
                ? `Last import ${syncedLabel(avpSource.latestImportedAt)}`
                : "No completed import"}
            </small>
          </div>
          <AvpRefreshForm season={currentAvpSeason} />
        </article>
        <article>
          <span>AVP</span>
          <div className="adm-row-main">
            <strong>AVP Tournaments</strong>
            <small>
              {avpTournamentSource?.latestImportedAt
                ? `Last import ${syncedLabel(avpTournamentSource.latestImportedAt)}`
                : "No completed import"}
            </small>
          </div>
          <AvpTournamentRefreshForm season={currentAvpSeason} />
        </article>
      </div>
    </section>
  );
}
function EventFilters({
  query,
  setQuery,
  setStatus,
  setTour,
  status,
  tour,
}: {
  readonly query: string;
  readonly setQuery: (value: string) => void;
  readonly setStatus: (value: ProfessionalStatusFilter) => void;
  readonly setTour: (value: ProfessionalTourFilter) => void;
  readonly status: ProfessionalStatusFilter;
  readonly tour: ProfessionalTourFilter;
}) {
  return (
    <div>
      <Input
        aria-label="Find a professional event"
        onChange={(event) => setQuery(event.target.value)}
        placeholder="Find by event, location, tcode, or source…"
        type="search"
        value={String(query)}
      />
      <Field label="Tour">
        <Select
          onValueChange={(value) =>
            setTour((value ?? "") as ProfessionalTourFilter)
          }
          value={tour}
          options={[
            { value: "all", label: "All tours" },
            { value: "fivb", label: "FIVB" },
            { value: "avp", label: "AVP" },
          ]}
        />
      </Field>
      <Field label="Status">
        <Select
          onValueChange={(value) =>
            setStatus((value ?? "") as ProfessionalStatusFilter)
          }
          value={status}
          options={[
            { value: "active", label: "Live + upcoming" },
            { value: "live", label: "Live" },
            { value: "upcoming", label: "Upcoming" },
            { value: "completed", label: "Completed" },
            { value: "all", label: "All statuses" },
          ]}
        />
      </Field>
    </div>
  );
}
function SyncedEventCard({
  event,
  onManageBroadcast,
  onManageDetails,
}: {
  readonly event: ProfessionalEvent;
  readonly onManageBroadcast: (eventId: string) => void;
  readonly onManageDetails: (eventId: string) => void;
}) {
  const coverage = eventBroadcastCoverage(event);
  return (
    <article>
      <header>
        <span>
          <Chip tone={eventTone(event)}>
            {event.live ? "live" : event.status}
          </Chip>
          <Chip>{eventTourLabel(event)}</Chip>
        </span>
        <small>{event.externalEventId}</small>
      </header>
      <div>
        <div>
          <h3>{event.name}</h3>
          <p>{dateRange(event)}</p>
          <p> {event.location ?? "Location pending"}</p>
        </div>
        <dl>
          <div>
            <dt>Teams</dt>
            <dd>{event.teamCount}</dd>
          </div>
          <div>
            <dt>Matches</dt>
            <dd>{event.matchCount}</dd>
          </div>
          <div>
            <dt>Watch</dt>
            <dd>{coverage.configured ? "Set" : "—"}</dd>
          </div>
        </dl>
      </div>
      <div>
        <span className="adm-row-main">
          <strong>
            {coverage.defaults} event default
            {coverage.defaults === 1 ? "" : "s"}
          </strong>
          <small>
            {coverage.matchOverrides} match override
            {coverage.matchOverrides === 1 ? "" : "s"}
          </small>
        </span>
        <small>Synced {syncedLabel(event.lastSyncedAt)}</small>
      </div>
      <footer>
        <Button
          onClick={() => onManageDetails(event.id)}
          type="button"
          variant="primary"
        >
          Edit details + media
        </Button>
        <Button
          onClick={() => onManageBroadcast(event.id)}
          type="button"
          variant="secondary"
        >
          Manage How to Watch
        </Button>
        <Button
          type="submit"
          href={`${webOrigin}${event.publicPath}`}
          rel="noreferrer"
          target="_blank"
          variant="secondary"
        >
          Public page
        </Button>
        <a href={event.sourceUrl} rel="noreferrer" target="_blank">
          Source
        </a>
      </footer>
    </article>
  );
}
function SyncedEvents({
  events,
  onManageBroadcast,
  onManageDetails,
}: {
  readonly events: SandDataOverview["events"];
  readonly onManageBroadcast: (eventId: string) => void;
  readonly onManageDetails: (eventId: string) => void;
}) {
  const [query, setQuery] = useState("");
  const [tour, setTour] = useState<ProfessionalTourFilter>("all");
  const [status, setStatus] = useState<ProfessionalStatusFilter>("active");
  const [page, setPage] = useState(0);
  const pageSize = 12;
  const filtered = useMemo(
    () => filterProfessionalEvents(events, { query, status, tour }),
    [events, query, status, tour],
  );
  useEffect(() => setPage(0), [query, status, tour]);
  return (
    <section id="synced-events" className="adm-card">
      <header className="adm-card__head">
        <div>
          <span className="td-meta">Published inventory</span>
          <h2>Synced professional events</h2>
        </div>
        <Chip>{filtered.length}</Chip>
      </header>
      <p>
        Review what Duna received, open the public event, or jump directly into
        its event-level and match-level broadcast settings.
      </p>
      <EventFilters
        query={query}
        setQuery={setQuery}
        setStatus={setStatus}
        setTour={setTour}
        status={status}
        tour={tour}
      />
      <div className="adm-grid">
        {filtered.slice(page * pageSize, (page + 1) * pageSize).map((event) => (
          <SyncedEventCard
            event={event}
            key={event.id}
            onManageBroadcast={onManageBroadcast}
            onManageDetails={onManageDetails}
          />
        ))}
      </div>
      {filtered.length === 0 && (
        <p className="adm-quiet adm-empty">
          No synced events match these filters.
        </p>
      )}
      <Pagination
        count={filtered.length}
        page={page}
        pageSize={pageSize}
        setPage={setPage}
      />
    </section>
  );
}
function ProfessionalMediaRow({
  eventId,
  media,
}: {
  readonly eventId: string;
  readonly media: ProfessionalEvent["editorial"]["media"][number];
}) {
  const [state, action, pending] = useActionState(
    removeProfessionalEventMediaAction,
    initialState,
  );
  return (
    <article>
      {media.kind === "hero-video" ? (
        <video muted playsInline poster={media.posterUrl} src={media.url} />
      ) : (
        <img alt={media.alt} src={media.url} />
      )}
      <div>
        <span>
          <Chip>{media.kind.replace("-", " ")}</Chip>
          {media.featured && <Chip tone="positive">Featured</Chip>}
        </span>
        <strong>{media.alt}</strong>
        {media.caption && <small>{media.caption}</small>}
      </div>
      <form action={action}>
        <input name="professionalEventId" type="hidden" value={eventId} />
        <input name="mediaId" type="hidden" value={media.id} />
        <Input
          aria-label="Removal reason"
          name="reason"
          placeholder="Reason for removal"
          required
        />
        <Button disabled={pending} type="submit" variant="secondary">
          Remove
        </Button>
        <ActionFeedback state={state} />
      </form>
    </article>
  );
}
function ProfessionalMediaForm({
  event,
}: {
  readonly event: ProfessionalEvent;
}) {
  const [kind, setKind] = useState<"poster" | "hero-image" | "hero-video">(
    "poster",
  );
  const [url, setUrl] = useState("");
  const [previewUrl, setPreviewUrl] = useState("");
  const [fileSummary, setFileSummary] = useState<{
    readonly name: string;
    readonly size: number;
    readonly width?: number;
    readonly height?: number;
  }>();
  const [dragActive, setDragActive] = useState(false);
  const [uploadProgress, setUploadProgress] = useState(0);
  const fileInput = useRef<HTMLInputElement>(null);
  const [uploadState, setUploadState] = useState<
    "idle" | "uploading" | "ready" | "error"
  >("idle");
  const [uploadMessage, setUploadMessage] = useState("");
  const [state, action, pending] = useActionState(
    saveProfessionalEventMediaAction,
    initialState,
  );
  const clearMedia = () => {
    if (previewUrl.startsWith("blob:")) URL.revokeObjectURL(previewUrl);
    setPreviewUrl("");
    setUrl("");
    setFileSummary(undefined);
    setUploadProgress(0);
    setUploadMessage("");
    setUploadState("idle");
    if (fileInput.current) fileInput.current.value = "";
  };
  const uploadMedia = async (file?: File) => {
    if (!file) return;
    if (previewUrl.startsWith("blob:")) URL.revokeObjectURL(previewUrl);
    const localPreview = URL.createObjectURL(file);
    setPreviewUrl(localPreview);
    setFileSummary({ name: file.name, size: file.size });
    setUploadProgress(0);
    setUploadState("uploading");
    setUploadMessage("Preparing media…");
    try {
      if (file.type.startsWith("image/")) {
        const bitmap = await createImageBitmap(file);
        setFileSummary({
          name: file.name,
          size: file.size,
          width: bitmap.width,
          height: bitmap.height,
        });
        setKind(bitmap.width / bitmap.height < 0.9 ? "poster" : "hero-image");
        bitmap.close();
      } else {
        setKind("hero-video");
      }
      const prepared = file.type.startsWith("image/")
        ? await optimizeImageUpload(file)
        : file;
      setUploadMessage("Uploading to Duna storage…");
      const stored = await upload(
        createProfessionalEventMediaPath(event.id, prepared.type),
        prepared,
        {
          access: "public",
          clientPayload: JSON.stringify({
            professionalEventId: event.id,
            fileName: prepared.name,
            contentType: prepared.type,
            size: prepared.size,
          }),
          contentType: prepared.type,
          handleUploadUrl: "/api/admin/pro-media/upload",
          multipart: prepared.size > 100000000,
          onUploadProgress: ({ percentage }) => {
            setUploadProgress(Math.round(percentage));
            setUploadMessage(`Uploading… ${Math.round(percentage)}%`);
          },
        },
      );
      if (!stored.url) throw new Error("Storage did not return a media URL.");
      URL.revokeObjectURL(localPreview);
      setPreviewUrl(stored.url);
      setUrl(stored.url);
      setUploadProgress(100);
      setUploadState("ready");
      setUploadMessage("Ready to publish");
    } catch (error) {
      setUploadState("error");
      setUploadMessage(
        error instanceof Error ? error.message : "Media upload failed.",
      );
    }
  };
  return (
    <form action={action}>
      <input name="professionalEventId" type="hidden" value={event.id} />
      <header>
        <div>
          <span className="td-meta">Event creative</span>
          <h3>Build the event&apos;s visual story</h3>
          <p>
            Upload once, preview the final treatment, then choose where it
            belongs.
          </p>
        </div>
        <Chip>{event.editorial.media.length} published</Chip>
      </header>
      <input
        accept="image/avif,image/jpeg,image/png,image/webp,video/mp4,video/quicktime,video/webm"
        disabled={uploadState === "uploading"}
        onChange={(input) => void uploadMedia(input.target.files?.[0])}
        ref={fileInput}
        type="file"
      />
      <div
        className="adm-drop"
        data-dragging={dragActive ? "" : undefined}
        onDragEnter={(drag) => {
          drag.preventDefault();
          setDragActive(true);
        }}
        onDragLeave={(drag) => {
          drag.preventDefault();
          if (drag.currentTarget === drag.target) setDragActive(false);
        }}
        onDragOver={(drag) => drag.preventDefault()}
        onDrop={(drag) => {
          drag.preventDefault();
          setDragActive(false);
          void uploadMedia(drag.dataTransfer.files[0]);
        }}
      >
        <div className="adm-preview" data-kind={kind}>
          {previewUrl ? (
            kind === "hero-video" ? (
              <video controls muted playsInline src={previewUrl} />
            ) : (
              <img alt="Selected event media preview" src={previewUrl} />
            )
          ) : (
            <div>
              <strong>Drop a poster, photo, or video</strong>
              <span>or choose an original file from your computer</span>
            </div>
          )}
          {previewUrl && (
            <span>
              {kind === "poster"
                ? "Poster preview"
                : kind === "hero-video"
                  ? "Hero video preview"
                  : "Hero image preview"}
            </span>
          )}
        </div>
        <div>
          <span className="td-meta">Original asset</span>
          <h4>{fileSummary?.name ?? "Choose media to begin"}</h4>
          {fileSummary ? (
            <p>
              {(fileSummary.size / 1048576).toFixed(1)} MB
              {fileSummary.width && fileSummary.height
                ? ` · ${fileSummary.width} × ${fileSummary.height}px`
                : ""}
            </p>
          ) : (
            <p>JPG, PNG, WebP, AVIF, MP4, MOV, or WebM</p>
          )}
          <div className="adm-actions">
            <Button
              disabled={uploadState === "uploading"}
              onClick={() => fileInput.current?.click()}
              type="button"
              variant="secondary"
            >
              {previewUrl ? "Replace media" : "Browse files"}
            </Button>
            {previewUrl && uploadState !== "uploading" && (
              <Button onClick={clearMedia} type="button" variant="secondary">
                Remove
              </Button>
            )}
          </div>
          <small>Images up to 15 MB · video up to 250 MB</small>
          {uploadState === "uploading" && (
            <div
              aria-label={`Upload ${uploadProgress}% complete`}
              aria-valuemax={100}
              aria-valuemin={0}
              aria-valuenow={uploadProgress}
              role="progressbar"
            >
              <span style={{ width: `${uploadProgress}%` }} />
            </div>
          )}
          {uploadMessage && (
            <Notice
              role={uploadState === "error" ? "alert" : "status"}
              tone={
                uploadState === "error"
                  ? "danger"
                  : uploadState === "ready"
                    ? "positive"
                    : "info"
              }
            >
              {uploadMessage}
            </Notice>
          )}
        </div>
      </div>
      <fieldset>
        <legend>Choose placement</legend>
        {(
          [
            ["poster", "Promotional poster", "Portrait · event campaign"],
            ["hero-image", "Hero image", "Wide · event overview"],
            ["hero-video", "Hero video", "Wide motion · muted autoplay"],
          ] as const
        ).map(([value, label, helper]) => (
          <label key={value}>
            <input
              checked={kind === value}
              name="kind"
              onChange={() => setKind(value)}
              type="radio"
              value={value}
            />
            <span className="adm-row-main">
              <strong>{label}</strong>
              <small>{helper}</small>
            </span>
          </label>
        ))}
      </fieldset>
      <details>
        <summary>Use a hosted media URL instead</summary>
        <Field label="Media URL">
          <Input
            name="url"
            onChange={(input) => {
              setUrl(input.target.value);
              if (!fileSummary) setPreviewUrl(input.target.value);
            }}
            placeholder="https://…"
            required
            type="url"
            value={String(url)}
          />
        </Field>
      </details>
      <div>
        <Field label="Video poster URL">
          <Input
            disabled={kind !== "hero-video"}
            name="posterUrl"
            placeholder="Optional still image"
            type="url"
          />
        </Field>
        <Field label="Accessible description">
          <Input
            defaultValue={`${event.name} promotional artwork`}
            name="alt"
            required
          />
        </Field>
        <Field label="Caption" className="adm-wide">
          <Input name="caption" placeholder="Optional public caption" />
        </Field>
        <Checkbox
          defaultChecked
          name="featured"
          label="Feature this in the event hero"
        />
        <Field label="Review note" className="adm-wide">
          <Input
            name="reason"
            placeholder="Source, rights, and reason for publishing"
            required
          />
        </Field>
      </div>
      <Button
        type="submit"
        disabled={pending || uploadState === "uploading" || !url}
        variant="primary"
      >
        {pending ? null : null}
        Publish to event
      </Button>
      <ActionFeedback state={state} />
    </form>
  );
}
function EventEditorialForm({ event }: { readonly event: ProfessionalEvent }) {
  const [state, action, pending] = useActionState(
    saveProfessionalEventEditorialAction,
    initialState,
  );
  const [venueName, setVenueName] = useState(event.editorial.venueName ?? "");
  const [timeZone, setTimeZone] = useState(event.editorial.timezone ?? "");
  const [recommendedTimeZone, setRecommendedTimeZone] = useState(
    event.editorial.timezone ?? "",
  );
  const initialAddress: AddressValue = event.editorial.venue ?? {
    formattedAddress: event.editorial.venueAddress,
    countryCode: event.countryCode,
  };
  return (
    <form action={action}>
      <input name="professionalEventId" type="hidden" value={event.id} />
      {(
        [
          ["Name", "name", "overrideName", "text"],
          ["Location", "location", "overrideLocation", "text"],
          ["Category", "category", "overrideCategory", "text"],
          ["Start date", "startsOn", "overrideStartsOn", "date"],
          ["End date", "endsOn", "overrideEndsOn", "date"],
        ] as const
      ).map(([label, field, toggle, type]) => (
        <label key={field}>
          <span>
            <input
              defaultChecked={Boolean(event.editorial.overrides[field])}
              name={toggle}
              type="checkbox"
            />
            Override {label.toLowerCase()}
          </span>
          <Input
            defaultValue={String(event[field] ?? "")}
            name={field}
            type={type}
          />
          <small>Source: {event.scraped[field] ?? "Not provided"}</small>
        </label>
      ))}
      <Field label="Event overview" className="adm-wide">
        <Textarea
          defaultValue={event.editorial.summary ?? ""}
          name="summary"
          placeholder="A concise public introduction to this stop"
          rows={4}
        />
      </Field>
      <Field label="Venue name">
        <Input
          name="venueName"
          onChange={(input) => setVenueName(input.target.value)}
          placeholder="e.g. Comerica Center"
          value={String(venueName)}
        />
      </Field>
      <TimezoneSelect
        onChange={setTimeZone}
        recommended={recommendedTimeZone || undefined}
        value={timeZone}
      />
      <Field label="Public ticket URL">
        <Input
          defaultValue={String(event.editorial.ticketUrl ?? "")}
          name="ticketUrl"
          placeholder="Official event or verified ticket page"
          type="url"
        />
      </Field>
      <div className="adm-wide">
        <AddressEntry
          initial={initialAddress}
          label="Search for the event venue"
          onPlaceResolved={(place) => {
            if (!place.timeZone) return;
            setRecommendedTimeZone(place.timeZone);
            setTimeZone(place.timeZone);
          }}
          onVenueName={(name) => {
            if (name) setVenueName(name);
          }}
        />
      </div>
      <Field label="Review note">
        <Input
          name="reason"
          placeholder="Source and reason for these Duna-managed details"
          required
        />
      </Field>
      <Button type="submit" disabled={pending} variant="primary">
        {pending ? null : null}
        Save editorial details
      </Button>
      <ActionFeedback state={state} />
    </form>
  );
}
function EditorialWorkspace({
  events,
  selectedEventId,
  setSelectedEventId,
}: {
  readonly events: readonly ProfessionalEvent[];
  readonly selectedEventId: string;
  readonly setSelectedEventId: (eventId: string) => void;
}) {
  const selectedEvent =
    events.find((event) => event.id === selectedEventId) ?? events[0];
  return (
    <section className="adm-card">
      <header className="adm-card__head">
        <div>
          <span className="td-meta">Duna editorial layer</span>
          <h2>Event details + promotional media</h2>
        </div>
      </header>
      <p>
        Scraped values remain visible below. Enable only the fields Duna should
        control; disabling an override immediately returns that field to its
        synced source value.
      </p>
      {selectedEvent ? (
        <>
          <Field label="Professional event">
            <Select
              onValueChange={(value) => setSelectedEventId(value ?? "")}
              value={selectedEvent.id}
              options={[
                ...events.map((event) => ({
                  value: String(event.id),
                  label: ` ${event.name} \u00B7 ${professionalEventDivisionLabel(event)} \u00B7${" "} ${dateLabel(event.startsOn)} `,
                })),
              ]}
            />
          </Field>
          <EventEditorialForm event={selectedEvent} key={selectedEvent.id} />
          <ProfessionalMediaForm event={selectedEvent} key={selectedEvent.id} />
          <div>
            {selectedEvent.editorial.media.map((media) => (
              <ProfessionalMediaRow
                eventId={selectedEvent.id}
                key={media.id}
                media={media}
              />
            ))}
            {selectedEvent.editorial.media.length === 0 && (
              <p className="adm-quiet adm-empty">
                No promotional media published yet.
              </p>
            )}
          </div>
        </>
      ) : (
        <p className="adm-quiet adm-empty">Sync a professional event first.</p>
      )}
    </section>
  );
}
function ResearchRequestForm({ event }: { readonly event: ProfessionalEvent }) {
  const [state, action, pending] = useActionState(
    researchProfessionalEventAction,
    initialState,
  );
  return (
    <form action={action}>
      <input name="professionalEventId" type="hidden" value={event.id} />
      <Button type="submit" disabled={pending} variant="primary">
        {pending ? null : null}
        {event.research.latest
          ? "Refresh verified research"
          : "Research this event"}
      </Button>
      <small>
        Firecrawl searches the current event year. The Vercel AI Gateway turns
        cited evidence into a proposal for human review.
      </small>
      <ActionFeedback state={state} />
    </form>
  );
}
function confidenceFor(
  proposal: NonNullable<ProfessionalEvent["research"]["latest"]>,
  fields: readonly string[],
) {
  const scores = proposal.claims
    .filter((claim) => fields.includes(claim.field))
    .map((claim) => claim.confidence);
  return scores.length ? Math.max(...scores) : undefined;
}
function Confidence({ value }: { readonly value?: number }) {
  if (value === undefined) return <Chip>Not verified</Chip>;
  return (
    <Chip tone={value >= 85 ? "positive" : value >= 65 ? "warning" : "neutral"}>
      {value}% confidence
    </Chip>
  );
}
function ResearchProposalReview({
  event,
}: {
  readonly event: ProfessionalEvent;
}) {
  const proposal = event.research.latest;
  const [state, action, pending] = useActionState(
    applyProfessionalEventResearchAction,
    initialState,
  );
  if (!proposal) {
    return (
      <div>
        <div>
          <h3>No research proposal yet</h3>
          <p>
            Run research to look for a verified venue, local timezone, dates,
            tickets, and broadcast options for this year&apos;s event.
          </p>
        </div>
      </div>
    );
  }
  const venueAddress =
    proposal.venue?.formattedAddress ?? proposal.venueAddress;
  const dateConfidence = confidenceFor(proposal, ["startsOn", "endsOn"]);
  const venueConfidence = confidenceFor(proposal, [
    "venueName",
    "venueAddress",
  ]);
  return (
    <article>
      <header>
        <div>
          <span className="td-meta">Evidence-backed proposal</span>
          <h3>{event.name}</h3>
          <p>
            Generated {syncedLabel(proposal.generatedAt)} · {proposal.model}
          </p>
        </div>
        <Chip tone={proposal.status === "applied" ? "positive" : "warning"}>
          {proposal.status === "applied" ? "Applied" : "Needs review"}
        </Chip>
      </header>

      {proposal.overview && (
        <section>
          <span>
            <strong>Public overview</strong>
            <Confidence value={confidenceFor(proposal, ["overview"])} />
          </span>
          <p>{proposal.overview}</p>
        </section>
      )}

      <div>
        <section>
          <span>Dates</span>
          <strong>
            {proposal.startsOn
              ? `${dateLabel(proposal.startsOn)}${proposal.endsOn && proposal.endsOn !== proposal.startsOn ? ` – ${dateLabel(proposal.endsOn)}` : ""}`
              : "Not verified"}
          </strong>
          <Confidence value={dateConfidence} />
        </section>
        <section>
          <span>Venue</span>
          <strong>{proposal.venueName ?? "Not verified"}</strong>
          <small>{venueAddress ?? "No verified address"}</small>
          {proposal.venue?.timezone && <small>{proposal.venue.timezone}</small>}
          <Confidence value={venueConfidence} />
        </section>
        <section>
          <span>Tickets</span>
          {proposal.ticketUrl ? (
            <a href={proposal.ticketUrl} rel="noreferrer" target="_blank">
              Open verified ticket page
            </a>
          ) : (
            <strong>Not verified</strong>
          )}
          <Confidence value={confidenceFor(proposal, ["ticketUrl"])} />
        </section>
      </div>

      <section>
        <header>
          <div className="adm-row-main">
            <strong>Proposed How to Watch</strong>
            <small>Only options supported by a cited source are shown.</small>
          </div>
          <Chip>{proposal.watchOptions.length}</Chip>
        </header>
        {proposal.watchOptions.length ? (
          <div>
            {proposal.watchOptions.map((option, index) => (
              <article key={`${option.kind}-${option.url ?? index}`}>
                <span className="adm-row-main">
                  <strong>{option.channelName ?? option.label}</strong>
                  <small>{option.label}</small>
                </span>
                <Confidence value={option.confidence} />
                {option.url && (
                  <a href={option.url} rel="noreferrer" target="_blank">
                    Open
                  </a>
                )}
              </article>
            ))}
          </div>
        ) : (
          <p className="adm-quiet adm-empty">
            No broadcast information was verified.
          </p>
        )}
      </section>

      <section>
        <header>
          <div className="adm-row-main">
            <strong>Sources to review</strong>
            <small>
              Official tour, venue, broadcaster, and reputable ticketing pages
              are preferred.
            </small>
          </div>
          <Chip>{proposal.evidence.length}</Chip>
        </header>
        <div>
          {proposal.evidence.map((source) => (
            <a
              href={source.url}
              key={source.url}
              rel="noreferrer"
              target="_blank"
            >
              <span className="adm-row-main">
                <strong>{source.title}</strong>
                <small>
                  {new URL(source.url).hostname.replace(/^www\./, "")}
                </small>
              </span>
            </a>
          ))}
        </div>
      </section>

      {proposal.status === "review" ? (
        <form action={action}>
          <input name="professionalEventId" type="hidden" value={event.id} />
          <input name="proposalId" type="hidden" value={proposal.id} />
          <Field label="Approval note">
            <Input
              minLength={10}
              name="reason"
              placeholder="What you reviewed and why these details are trusted"
              required
            />
          </Field>
          <Button type="submit" disabled={pending} variant="primary">
            {pending ? null : null}
            Approve and publish verified details
          </Button>
          <small>
            This publishes supported details as Duna-managed editorial values.
            Existing staff edits remain visible in the Details + media tool.
          </small>
          <ActionFeedback state={state} />
        </form>
      ) : (
        <p>
          This proposal has been reviewed and applied. Run a fresh search if the
          event changes.
        </p>
      )}
    </article>
  );
}
function ResearchWorkspace({
  events,
  selectedEventId,
  setSelectedEventId,
}: {
  readonly events: readonly ProfessionalEvent[];
  readonly selectedEventId: string;
  readonly setSelectedEventId: (eventId: string) => void;
}) {
  const [query, setQuery] = useState("");
  const [tour, setTour] = useState<ProfessionalTourFilter>("all");
  const [status, setStatus] = useState<ProfessionalStatusFilter>("active");
  const [page, setPage] = useState(0);
  const pageSize = 8;
  const filtered = useMemo(
    () => filterProfessionalEvents(events, { query, status, tour }),
    [events, query, status, tour],
  );
  useEffect(() => setPage(0), [query, status, tour]);
  const selectedEvent =
    filtered.find((event) => event.id === selectedEventId) ?? filtered[0];
  return (
    <section className="adm-card">
      <header className="adm-card__head">
        <div>
          <span className="td-meta">Verified event discovery</span>
          <h2>Research upcoming event details</h2>
        </div>
      </header>
      <p>
        Search this year&apos;s public web for venue, dates, tickets, and
        broadcast details. Every suggestion stays private until a super admin
        reviews its sources and approves it.
      </p>
      <EventFilters
        query={query}
        setQuery={setQuery}
        setStatus={setStatus}
        setTour={setTour}
        status={status}
        tour={tour}
      />
      {selectedEvent ? (
        <div>
          <aside>
            <div>
              {filtered
                .slice(page * pageSize, (page + 1) * pageSize)
                .map((event) => (
                  <button
                    className="adm-pick"
                    aria-pressed={selectedEvent.id === event.id}
                    key={event.id}
                    onClick={() => setSelectedEventId(event.id)}
                    type="button"
                  >
                    <span>
                      <Chip tone={eventTone(event)}>
                        {event.live ? "live" : event.status}
                      </Chip>
                      <Chip>{professionalEventDivisionLabel(event)}</Chip>
                      {event.research.latest && (
                        <Chip
                          tone={
                            event.research.latest.status === "applied"
                              ? "positive"
                              : "warning"
                          }
                        >
                          {event.research.latest.status === "applied"
                            ? "Applied"
                            : "Review"}
                        </Chip>
                      )}
                    </span>
                    <strong>{event.name}</strong>
                    <small>
                      {dateRange(event)} ·{" "}
                      {event.location ?? "Location pending"}
                    </small>
                  </button>
                ))}
            </div>
            <Pagination
              count={filtered.length}
              page={page}
              pageSize={pageSize}
              setPage={setPage}
            />
          </aside>
          <main>
            <ResearchRequestForm
              event={selectedEvent}
              key={`request-${selectedEvent.id}`}
            />
            <ResearchProposalReview
              event={selectedEvent}
              key={`proposal-${selectedEvent.id}`}
            />
          </main>
        </div>
      ) : (
        <p className="adm-quiet adm-empty">No events match these filters.</p>
      )}
    </section>
  );
}
function localDateTimeValue(value: string | undefined, timeZone: string) {
  if (!value) return "";
  const parts = new Intl.DateTimeFormat("en-CA", {
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
    timeZone,
  }).formatToParts(new Date(value));
  const part = (type: Intl.DateTimeFormatPartTypes) =>
    parts.find((item) => item.type === type)?.value ?? "";
  return `${part("year")}-${part("month")}-${part("day")}T${part("hour")}:${part("minute")}`;
}
function AvpScheduleWorkspace({
  data,
  selectedEventId,
  setSelectedEventId,
}: {
  readonly data: SandDataOverview;
  readonly selectedEventId: string;
  readonly setSelectedEventId: (eventId: string) => void;
}) {
  const events = data.events.filter(
    (event) => event.sourceSlug === "avp-league",
  );
  const selectedEvent =
    events.find((event) => event.id === selectedEventId) ?? events[0];
  const [matchId, setMatchId] = useState("");
  const [gender, setGender] = useState<"men" | "women">("women");
  const [teamAName, setTeamAName] = useState("");
  const [teamBName, setTeamBName] = useState("");
  const [localStartsAt, setLocalStartsAt] = useState("");
  const [scheduleTimeZone, setScheduleTimeZone] = useState(
    selectedEvent?.editorial.timezone ?? "America/Chicago",
  );
  const [roundLabel, setRoundLabel] = useState("");
  const [court, setCourt] = useState("");
  const [page, setPage] = useState(0);
  const [state, action, pending] = useActionState(
    saveProfessionalMatchScheduleAction,
    initialState,
  );
  const timeZone = selectedEvent?.editorial.timezone ?? "America/Chicago";
  const weekLabel =
    selectedEvent?.name.match(/week\s+\d+/i)?.[0] ?? "League match";
  const teams = data.avpTeams.filter(
    (team) =>
      team.season === selectedEvent?.avpSeason && team.gender === gender,
  );
  const editMatch = (id: string) => {
    const match = selectedEvent?.matches.find(
      (candidate) => candidate.id === id,
    );
    if (!match) return;
    setMatchId(match.id);
    setGender(match.gender);
    setTeamAName(match.teamAName);
    setTeamBName(match.teamBName);
    setScheduleTimeZone(match.timezone ?? timeZone);
    setLocalStartsAt(
      localDateTimeValue(match.playedAt, match.timezone ?? timeZone),
    );
    setRoundLabel(match.roundLabel ?? "");
    setCourt(match.court ?? "");
  };
  const resetMatch = () => {
    setMatchId("");
    setTeamAName("");
    setTeamBName("");
    setLocalStartsAt("");
    setScheduleTimeZone(timeZone);
    setRoundLabel("");
    setCourt("");
  };
  return (
    <section className="adm-card">
      <header className="adm-card__head">
        <div>
          <span className="td-meta">AVP League operations</span>
          <h2>Match dates + schedules</h2>
        </div>
      </header>
      <p>
        Add missing league matches or correct their local start time, venue
        court, division, and matchup until the official source is complete.
      </p>
      {selectedEvent ? (
        <>
          <Field label="AVP League event">
            <Select
              onValueChange={(value) => {
                const nextEventId = value ?? "";
                setSelectedEventId(nextEventId);
                resetMatch();
                setScheduleTimeZone(
                  events.find((item) => item.id === nextEventId)?.editorial
                    .timezone ?? "America/Chicago",
                );
                setPage(0);
              }}
              value={selectedEvent.id}
              options={[
                ...events.map((event) => ({
                  value: String(event.id),
                  label: ` ${event.name} \u00B7 ${dateLabel(event.startsOn)} `,
                })),
              ]}
            />
          </Field>
          <div>
            <form action={action}>
              <input
                name="professionalEventId"
                type="hidden"
                value={selectedEvent.id}
              />
              <input name="importedMatchId" type="hidden" value={matchId} />
              <header>
                <div>
                  <span className="td-meta">
                    {matchId ? "Editing scheduled match" : "New league match"}
                  </span>
                  <h3>{matchId ? "Update matchup" : "Add matchup"}</h3>
                </div>
                {matchId && (
                  <Button
                    onClick={resetMatch}
                    type="button"
                    variant="secondary"
                  >
                    Add another
                  </Button>
                )}
              </header>
              <Field label="Division">
                <Select
                  name="gender"
                  onValueChange={(value) => {
                    setGender((value ?? "") as "men" | "women");
                    setTeamAName("");
                    setTeamBName("");
                    setRoundLabel("");
                  }}
                  value={gender}
                  options={[
                    { value: "women", label: "Women" },
                    { value: "men", label: "Men" },
                  ]}
                />
              </Field>
              <Field label="Team A">
                <Select
                  name="teamAName"
                  onValueChange={(value) => setTeamAName(value ?? "")}
                  required
                  value={teamAName}
                  options={[
                    { value: "", label: "Choose team" },
                    ...teams.map((team) => ({
                      value: String(team.teamName),
                      label: ` ${team.teamName} `,
                    })),
                  ]}
                />
              </Field>
              <Field label="Team B">
                <Select
                  name="teamBName"
                  onValueChange={(value) => setTeamBName(value ?? "")}
                  required
                  value={teamBName}
                  options={[
                    { value: "", label: "Choose team" },
                    ...teams.map((team) => ({
                      value: String(team.teamName),
                      label: ` ${team.teamName} `,
                    })),
                  ]}
                />
              </Field>
              <Field label="Local start">
                <input
                  name="localStartsAt"
                  onChange={(event) => setLocalStartsAt(event.target.value)}
                  required
                  type="datetime-local"
                  value={localStartsAt}
                />
              </Field>
              <TimezoneSelect
                onChange={setScheduleTimeZone}
                recommended={selectedEvent.editorial.timezone}
                value={scheduleTimeZone}
              />
              <Field label="Round or week label">
                <Input
                  name="roundLabel"
                  onChange={(event) => setRoundLabel(event.target.value)}
                  placeholder={`${gender === "women" ? "Women" : "Men"} · ${weekLabel}`}
                  value={String(roundLabel)}
                />
              </Field>
              <Field label="Court or venue area">
                <Input
                  name="court"
                  onChange={(event) => setCourt(event.target.value)}
                  placeholder="e.g. Comerica Center"
                  value={String(court)}
                />
              </Field>
              <Field label="Review note" className="adm-wide">
                <Input
                  name="reason"
                  placeholder="Schedule source and reason for the change"
                  required
                />
              </Field>
              <Button type="submit" disabled={pending} variant="primary">
                {pending ? null : null}
                {matchId ? "Update schedule" : "Add match"}
              </Button>
              <ActionFeedback state={state} />
            </form>
            <div>
              {selectedEvent.matches
                .slice(page * 8, (page + 1) * 8)
                .map((match) => (
                  <article key={match.id}>
                    <span>
                      <Chip>{match.gender}</Chip>
                      <strong>
                        {match.teamAName} vs. {match.teamBName}
                      </strong>
                      <small>
                        {match.playedAt
                          ? new Intl.DateTimeFormat("en-US", {
                              dateStyle: "medium",
                              timeStyle: "short",
                              timeZone: match.timezone ?? timeZone,
                            }).format(new Date(match.playedAt))
                          : "Time pending"}
                      </small>
                    </span>
                    <Button
                      onClick={() => editMatch(match.id)}
                      type="button"
                      variant="secondary"
                    >
                      Edit
                    </Button>
                  </article>
                ))}
              {selectedEvent.matches.length === 0 && (
                <p className="adm-quiet adm-empty">
                  No matches are scheduled yet.
                </p>
              )}
              <Pagination
                count={selectedEvent.matches.length}
                page={page}
                pageSize={8}
                setPage={setPage}
              />
            </div>
          </div>
        </>
      ) : (
        <p className="adm-quiet adm-empty">Sync an AVP League season first.</p>
      )}
    </section>
  );
}
function WatchOptionRow({
  eventId,
  importedMatchId,
  option,
}: {
  readonly eventId: string;
  readonly importedMatchId?: string;
  readonly option: WatchOption;
}) {
  const [state, action, pending] = useActionState(
    removeProfessionalWatchOptionAction,
    initialState,
  );
  return (
    <article>
      <span></span>
      <span className="adm-row-main">
        <strong>{option.label}</strong>
        <small>{option.channelName ?? option.kind}</small>
      </span>
      {option.url && (
        <a href={option.url} rel="noreferrer" target="_blank">
          Open
        </a>
      )}
      <details>
        <summary aria-label={`Remove ${option.label}`}></summary>
        <form action={action}>
          <input name="professionalEventId" type="hidden" value={eventId} />
          {importedMatchId && (
            <input
              name="importedMatchId"
              type="hidden"
              value={importedMatchId}
            />
          )}
          <input name="optionId" type="hidden" value={option.id} />
          <Input
            aria-label="Removal reason"
            name="reason"
            placeholder="Why is this being removed?"
            required
          />
          <Button type="submit" disabled={pending} variant="secondary">
            Remove
          </Button>
        </form>
      </details>
      <ActionFeedback state={state} />
    </article>
  );
}
function BroadcastWorkspace({
  events,
  selectedEventId,
  setSelectedEventId,
}: {
  readonly events: SandDataOverview["events"];
  readonly selectedEventId: string;
  readonly setSelectedEventId: (value: string) => void;
}) {
  const [state, action, pending] = useActionState(
    saveProfessionalWatchOptionAction,
    initialState,
  );
  const [kind, setKind] = useState<"live-tv" | "vbtv" | "youtube">("vbtv");
  const selectedEvent =
    events.find((event) => event.id === selectedEventId) ?? events[0];
  const orderedEvents = useMemo(
    () =>
      filterProfessionalEvents(events, {
        query: "",
        status: "all",
        tour: "all",
      }),
    [events],
  );
  return (
    <section id="broadcast-guide" className="adm-card">
      <header className="adm-card__head">
        <div>
          <span className="td-meta">Published broadcast guide</span>
          <h2>How to Watch</h2>
        </div>
      </header>
      <p>
        Event defaults appear on every match. Choose a match only when that
        court has its own YouTube link or television channel.
      </p>
      <Field label="Professional event">
        <Select
          onValueChange={(value) => setSelectedEventId(value ?? "")}
          value={selectedEvent?.id ?? ""}
          options={[
            ...orderedEvents.map((event) => ({
              value: String(event.id),
              label: ` ${eventTourLabel(event)} \u00B7 ${event.name} \u00B7${" "} ${dateLabel(event.startsOn)} `,
            })),
          ]}
        />
      </Field>
      {selectedEvent ? (
        <div>
          <aside>
            <Chip tone={eventTone(selectedEvent)}>{selectedEvent.status}</Chip>
            <span className="td-meta">Selected event</span>
            <h3>{selectedEvent.name}</h3>
            <p>{dateRange(selectedEvent)}</p>
            <p>{selectedEvent.location ?? "Location pending"}</p>
            <dl>
              <div>
                <dt>Event defaults</dt>
                <dd>{selectedEvent.watchOptions.length}</dd>
              </div>
              <div>
                <dt>Match overrides</dt>
                <dd>
                  {
                    selectedEvent.matches.filter(
                      (match) => match.watchOptions.length > 0,
                    ).length
                  }
                </dd>
              </div>
            </dl>
          </aside>
          <div>
            <form action={action}>
              <input
                name="professionalEventId"
                type="hidden"
                value={selectedEvent.id}
              />
              <Field label="Coverage applies to">
                <Select
                  name="importedMatchId"
                  options={[
                    { value: "", label: "Entire event (default)" },
                    ...selectedEvent.matches.map((match) => ({
                      value: String(match.id),
                      label: ` ${match.roundLabel ?? match.label} \u00B7 ${match.label} `,
                    })),
                  ]}
                />
              </Field>
              <Field label="Destination">
                <Select
                  name="kind"
                  onValueChange={(value) =>
                    setKind((value ?? "") as "live-tv" | "vbtv" | "youtube")
                  }
                  value={kind}
                  options={[
                    { value: "vbtv", label: "VBTV" },
                    { value: "youtube", label: "YouTube" },
                    { value: "live-tv", label: "Live TV" },
                  ]}
                />
              </Field>
              <Field label="Display label">
                <Input
                  name="label"
                  placeholder={
                    kind === "live-tv"
                      ? "e.g. Center Court on ESPN2"
                      : kind === "youtube"
                        ? "e.g. Court 2 live stream"
                        : "e.g. Watch live on VBTV"
                  }
                />
              </Field>
              <Field
                label={
                  <>{kind === "youtube" ? "YouTube link" : "Watch link"}</>
                }
              >
                <Input
                  name="url"
                  placeholder="https://… (optional until a stream link is published)"
                  type="url"
                />
              </Field>
              <Field label="TV channel">
                <Input
                  disabled={kind !== "live-tv"}
                  name="channelName"
                  placeholder="e.g. ESPN2"
                  required={kind === "live-tv"}
                />
              </Field>
              <Field label="Review note">
                <Input
                  name="reason"
                  placeholder="Source and reason for this broadcast update"
                  required
                />
              </Field>
              <Button type="submit" disabled={pending} variant="primary">
                {pending ? null : null}
                Publish watch option
              </Button>
              <ActionFeedback state={state} />
            </form>

            <div>
              <section>
                <header>
                  <strong>Event defaults</strong>
                  <Chip>{selectedEvent.watchOptions.length}</Chip>
                </header>
                {selectedEvent.watchOptions.map((option) => (
                  <WatchOptionRow
                    eventId={selectedEvent.id}
                    key={option.id}
                    option={option}
                  />
                ))}
                {selectedEvent.watchOptions.length === 0 && (
                  <p className="adm-quiet adm-empty">
                    No event-level destination configured.
                  </p>
                )}
              </section>
              {selectedEvent.matches
                .filter((match) => match.watchOptions.length > 0)
                .map((match) => (
                  <section key={match.id}>
                    <header>
                      <span className="adm-row-main">
                        <small>Match override</small>
                        <strong>{match.roundLabel ?? match.label}</strong>
                      </span>
                      <Chip>{match.watchOptions.length}</Chip>
                    </header>
                    {match.watchOptions.map((option) => (
                      <WatchOptionRow
                        eventId={selectedEvent.id}
                        importedMatchId={match.id}
                        key={option.id}
                        option={option}
                      />
                    ))}
                  </section>
                ))}
            </div>
          </div>
        </div>
      ) : (
        <p className="adm-quiet adm-empty">
          Sync a professional event to begin.
        </p>
      )}
    </section>
  );
}
function AvpRosterEditor({
  players,
  team,
}: {
  readonly players: readonly PersonSummary[];
  readonly team: AvpTeam;
}) {
  const firstUnmapped =
    team.players.find((player) => !player.mappedPlayer) ?? team.players[0];
  const [selectedExternalPersonId, setSelectedExternalPersonId] = useState(
    firstUnmapped?.externalPersonId ?? "",
  );
  const selectedRosterPlayer =
    team.players.find(
      (player) => player.externalPersonId === selectedExternalPersonId,
    ) ?? team.players[0];
  const [displayName, setDisplayName] = useState(
    selectedRosterPlayer?.displayName ?? "",
  );
  const [role, setRole] = useState<"starter" | "substitute">("starter");
  const [state, action, pending] = useActionState(
    saveAvpRosterAssignmentAction,
    initialState,
  );
  const chooseRosterPlayer = (externalPersonId: string) => {
    const player = team.players.find(
      (candidate) => candidate.externalPersonId === externalPersonId,
    );
    setSelectedExternalPersonId(externalPersonId);
    setDisplayName(player?.displayName ?? "");
    setRole("starter");
  };
  return (
    <section>
      <header>
        <div>
          <span className="td-meta">Roster identity editor</span>
          <h3>
            {team.teamName} · {team.gender}
          </h3>
        </div>
        <Chip>{team.season}</Chip>
      </header>
      <div>
        {team.players.map((player) => (
          <button
            className="adm-pick"
            aria-pressed={
              player.externalPersonId === selectedRosterPlayer?.externalPersonId
            }
            key={player.externalPersonId}
            onClick={() => chooseRosterPlayer(player.externalPersonId)}
            type="button"
          >
            <span className="adm-row-main">
              <strong>{player.displayName}</strong>
              <small>
                {player.mappedPlayer
                  ? `Mapped to ${player.mappedPlayer.displayName}`
                  : "Needs a Duna player"}
              </small>
            </span>
            {player.mappedPlayer ? null : null}
          </button>
        ))}
      </div>
      <form action={action}>
        <input
          name="team"
          type="hidden"
          value={`${team.season}|${team.gender}|${team.teamName}`}
        />
        <Field label="AVP source roster name">
          <Input
            name="displayName"
            onChange={(event) => setDisplayName(event.target.value)}
            required
            value={String(displayName)}
          />
        </Field>
        <PlayerCombobox
          autoOpenOnSearchHint={false}
          currentOption={
            role === "starter" ? selectedRosterPlayer?.mappedPlayer : undefined
          }
          initialOptions={playerOptions(players)}
          key={`${team.key}:${selectedRosterPlayer?.externalPersonId ?? "new"}:${role}`}
          label="Canonical Duna player"
          searchHint={displayName}
        />
        <Field label="Assignment">
          <Select
            name="role"
            onValueChange={(value) =>
              setRole((value ?? "") as "starter" | "substitute")
            }
            value={role}
            options={[
              { value: "starter", label: "Season roster" },
              { value: "substitute", label: "Date-bounded substitute" },
            ]}
          />
        </Field>
        <Field label="Replaces">
          <Select
            disabled={role !== "substitute"}
            name="replacesExternalPersonId"
            required={role === "substitute"}
            options={[
              { value: "", label: "Choose roster slot" },
              ...team.players.map((player) => ({
                value: String(player.externalPersonId),
                label: ` ${player.displayName} `,
              })),
            ]}
          />
        </Field>
        <Field label="Starts">
          <input name="effectiveFrom" type="date" />
        </Field>
        <Field label="Ends">
          <input name="effectiveTo" type="date" />
        </Field>
        <Field label="Review note">
          <Input
            name="reason"
            placeholder="Evidence for this season mapping or substitution"
            required
          />
        </Field>
        <Button type="submit" disabled={pending} variant="primary">
          {pending ? null : null}
          {selectedRosterPlayer?.mappedPlayer
            ? "Save mapping change"
            : "Save player mapping"}
        </Button>
        <ActionFeedback state={state} />
      </form>
    </section>
  );
}
function AvpTeamCard({
  active,
  onSelect,
  team,
}: {
  readonly active: boolean;
  readonly onSelect: () => void;
  readonly team: AvpTeam;
}) {
  const mapped = team.players.filter((player) => player.mappedPlayer).length;
  return (
    <button
      aria-pressed={active}
      className="adm-pick"
      onClick={onSelect}
      type="button"
    >
      <header>
        <span>
          <Chip>{team.gender}</Chip>
          {team.standing.rank && <Chip>#{team.standing.rank}</Chip>}
        </span>
        <strong>
          {mapped}/{team.players.length} mapped
        </strong>
      </header>
      <h3>{team.teamName}</h3>
      <p>{team.players.map((player) => player.displayName).join(" / ")}</p>
      <dl>
        <div>
          <dt>W–L</dt>
          <dd>
            {team.standing.wins ?? 0}–{team.standing.losses ?? 0}
          </dd>
        </div>
        <div>
          <dt>Points</dt>
          <dd>{team.standing.matchPoints ?? 0}</dd>
        </div>
        <div>
          <dt>Win %</dt>
          <dd>
            {team.standing.winPercentage !== undefined
              ? `${team.standing.winPercentage.toFixed(1)}%`
              : "—"}
          </dd>
        </div>
      </dl>
    </button>
  );
}
function AvpLeagueWorkspace({
  data,
  players,
}: {
  readonly data: SandDataOverview;
  readonly players: readonly PersonSummary[];
}) {
  const seasons = useMemo(
    () =>
      [...new Set(data.avpTeams.map((team) => team.season))].sort(
        (a, b) => b - a,
      ),
    [data.avpTeams],
  );
  const [season, setSeason] = useState(
    seasons[0] ?? new Date().getUTCFullYear(),
  );
  const [gender, setGender] = useState<"all" | "men" | "women">("all");
  const [page, setPage] = useState(0);
  const [selectedTeamKey, setSelectedTeamKey] = useState(
    data.avpTeams.find((team) => team.season === season)?.key ?? "",
  );
  const visibleTeams = data.avpTeams.filter(
    (team) =>
      team.season === season && (gender === "all" || team.gender === gender),
  );
  const selectedTeam =
    visibleTeams.find((team) => team.key === selectedTeamKey) ??
    visibleTeams[0];
  useEffect(() => setPage(0), [season, gender]);
  return (
    <section id="avp-league" className="adm-card">
      <header className="adm-card__head">
        <div>
          <span className="td-meta">Seasonal league control</span>
          <h2>AVP teams + player assignments</h2>
        </div>
      </header>
      <p>
        Choose a season and team, then map every AVP roster name to one Duna
        player. Saving an existing row edits that season’s mapping;
        substitutions can be limited to an exact date range and roster slot.
      </p>
      {seasons.length > 0 ? (
        <>
          <div>
            <Field label="Season">
              <Select
                onValueChange={(value) => setSeason(Number(value ?? ""))}
                value={String(season)}
                options={[
                  ...seasons.map((year) => ({
                    value: String(year),
                    label: ` ${year} `,
                  })),
                ]}
              />
            </Field>
            <div aria-label="Filter AVP teams by gender" role="group">
              {(["all", "women", "men"] as const).map((value) => (
                <Button
                  aria-pressed={gender === value}
                  key={value}
                  onClick={() => setGender(value)}
                  type="button"
                  variant={gender === value ? "primary" : "secondary"}
                >
                  {value === "all" ? "All teams" : value}
                </Button>
              ))}
            </div>
            <Chip>{visibleTeams.length} team rosters</Chip>
          </div>
          <div>
            <div className="adm-grid">
              {visibleTeams.slice(page * 8, (page + 1) * 8).map((team) => (
                <AvpTeamCard
                  active={team.key === selectedTeam?.key}
                  key={team.key}
                  onSelect={() => setSelectedTeamKey(team.key)}
                  team={team}
                />
              ))}
              <Pagination
                count={visibleTeams.length}
                page={page}
                pageSize={8}
                setPage={setPage}
              />
            </div>
            {selectedTeam && (
              <AvpRosterEditor
                key={selectedTeam.key}
                players={players}
                team={selectedTeam}
              />
            )}
          </div>
        </>
      ) : (
        <p className="adm-quiet adm-empty">
          No AVP season has been synced. Use “Refresh teams, standings +
          matches” above first.
        </p>
      )}
    </section>
  );
}
function AvpIdentityQueue({
  data,
  players,
}: {
  readonly data: SandDataOverview;
  readonly players: readonly PersonSummary[];
}) {
  const [query, setQuery] = useState("");
  const [page, setPage] = useState(0);
  const mappings = data.mappings.filter(
    (mapping) =>
      (mapping.source.toLowerCase().includes("avp") ||
        Boolean(mapping.sourceContext.teamName)) &&
      [
        mapping.displayName,
        mapping.sourceContext.teamName,
        mapping.sourceContext.gender,
      ]
        .filter(Boolean)
        .join(" ")
        .toLowerCase()
        .includes(query.trim().toLowerCase()),
  );
  useEffect(() => setPage(0), [query]);
  return (
    <section id="avp-identities" className="adm-card">
      <header className="adm-card__head">
        <div>
          <span className="td-meta">Substitutions + source names</span>
          <h2>AVP identities needing review</h2>
        </div>
        <Chip tone={mappings.length ? "warning" : "positive"}>
          {mappings.length}
        </Chip>
      </header>
      <p>
        These AVP names could not be inferred safely from prior seasons. Map
        them here; high-confidence identities are linked automatically.
      </p>
      <Input
        aria-label="Search AVP identity queue"
        onChange={(event) => setQuery(event.target.value)}
        placeholder="Find a player, team, or division…"
        type="search"
        value={String(query)}
      />
      <div>
        {mappings.slice(page * 10, (page + 1) * 10).map((mapping) => (
          <AvpIdentityForm
            key={mapping.id}
            mapping={mapping}
            players={players}
          />
        ))}
      </div>
      <Pagination
        count={mappings.length}
        page={page}
        pageSize={10}
        setPage={setPage}
      />
      {mappings.length === 0 && (
        <p className="adm-quiet adm-empty">
          Every AVP source identity is resolved.
        </p>
      )}
    </section>
  );
}
function AvpIdentityForm({
  mapping,
  players,
}: {
  readonly mapping: SandDataOverview["mappings"][number];
  readonly players: readonly PersonSummary[];
}) {
  const [state, action, pending] = useActionState(
    linkSandPlayerAction,
    initialState,
  );
  return (
    <article>
      <span className="adm-row-main">
        <strong>{mapping.displayName}</strong>
        <small>
          {mapping.sourceContext.season ?? "Season pending"} ·{" "}
          {mapping.sourceContext.teamName ?? mapping.source} ·{" "}
          {mapping.sourceContext.gender ?? "AVP"}
        </small>
      </span>
      <form action={action}>
        <input name="externalProfileId" type="hidden" value={mapping.id} />
        <PlayerCombobox
          autoOpenOnSearchHint={false}
          initialOptions={playerOptions(players)}
          label="Duna player"
          searchHint={mapping.displayName}
        />
        <Input
          name="reason"
          placeholder="Evidence reviewed for this AVP identity"
          required
        />
        <Button type="submit" disabled={pending} variant="primary">
          {pending ? null : null}
          Confirm mapping
        </Button>
        <ActionFeedback state={state} />
      </form>
    </article>
  );
}
export function ProfessionalTourAdminPanel({
  data,
  initialEventId,
  players,
  tool = "overview",
}: {
  readonly data: SandDataOverview;
  readonly initialEventId?: string;
  readonly players: readonly PersonSummary[];
  readonly tool?: ProfessionalTourTool;
}) {
  const initialEvent =
    data.events.find((event) => event.live) ??
    data.events.find((event) => event.status === "upcoming") ??
    data.events[0];
  const [selectedEventId, setSelectedEventId] = useState(
    data.events.some((event) => event.id === initialEventId)
      ? (initialEventId ?? "")
      : (initialEvent?.id ?? ""),
  );
  const currentAvpSeason =
    Math.max(
      new Date().getUTCFullYear(),
      ...data.avpTeams.map((team) => team.season),
    ) || new Date().getUTCFullYear();
  const watchConfigured = data.events.filter(
    (event) => eventBroadcastCoverage(event).configured,
  ).length;
  const mappedAvpPlayers = new Set(
    data.avpTeams.flatMap((team) =>
      team.players.flatMap((player) =>
        player.mappedPlayer ? [player.externalPersonId] : [],
      ),
    ),
  ).size;
  const allAvpPlayers = new Set(
    data.avpTeams.flatMap((team) =>
      team.players.map((player) => player.externalPersonId),
    ),
  ).size;
  const openTool = (nextTool: ProfessionalTourTool, eventId?: string) => {
    const query = new URLSearchParams({ tool: nextTool });
    if (eventId) query.set("event", eventId);
    window.location.assign(`/admin/pro-tour?${query.toString()}`);
  };
  const tools: readonly {
    readonly id: ProfessionalTourTool;
    readonly label: string;
  }[] = [
    { id: "overview", label: "Overview" },
    { id: "events", label: "Event library" },
    { id: "research", label: "Event research" },
    { id: "editorial", label: "Details + media" },
    { id: "schedule", label: "AVP schedules" },
    { id: "broadcasts", label: "How to Watch" },
    { id: "rosters", label: "AVP rosters" },
    { id: "mappings", label: "Player mappings" },
    { id: "sources", label: "Source sync" },
  ];
  return (
    <div>
      <nav aria-label="Professional operations">
        {tools.map((item) => {
          return (
            <a
              aria-current={tool === item.id ? "page" : undefined}
              className={tool === item.id ? "active" : undefined}
              href={`/admin/pro-tour?tool=${item.id}`}
              key={item.id}
            >
              {item.label}
            </a>
          );
        })}
      </nav>

      {tool === "overview" && (
        <>
          <section className="adm-grid">
            <article>
              <small>Synced events</small>
              <span className="td-num">{data.events.length}</span>
              <span>
                {data.events.filter((event) => event.live).length} live
              </span>
            </article>
            <article>
              <small>How to Watch</small>
              <span className="td-num">{watchConfigured}</span>
              <span>events configured</span>
            </article>
            <article>
              <small>AVP roster teams</small>
              <span className="td-num">{data.avpTeams.length}</span>
              <span>
                across {new Set(data.avpTeams.map((team) => team.season)).size}{" "}
                seasons
              </span>
            </article>
            <article>
              <small>AVP identities</small>
              <span className="td-num">
                {mappedAvpPlayers}/{allAvpPlayers}
              </span>
              <span>mapped to Duna</span>
            </article>
          </section>
          <section className="adm-grid">
            {tools.slice(1).map((item) => {
              return (
                <a href={`/admin/pro-tour?tool=${item.id}`} key={item.id}>
                  <strong>{item.label}</strong>
                  <span>Open focused workspace</span>
                </a>
              );
            })}
          </section>
        </>
      )}
      {tool === "sources" && (
        <ProfessionalSyncControls
          currentAvpSeason={currentAvpSeason}
          data={data}
        />
      )}
      {tool === "events" && (
        <SyncedEvents
          events={data.events}
          onManageBroadcast={(eventId) => openTool("broadcasts", eventId)}
          onManageDetails={(eventId) => openTool("editorial", eventId)}
        />
      )}
      {tool === "editorial" && (
        <EditorialWorkspace
          events={data.events}
          selectedEventId={selectedEventId}
          setSelectedEventId={setSelectedEventId}
        />
      )}
      {tool === "research" && (
        <ResearchWorkspace
          events={data.events}
          selectedEventId={selectedEventId}
          setSelectedEventId={setSelectedEventId}
        />
      )}
      {tool === "schedule" && (
        <AvpScheduleWorkspace
          data={data}
          selectedEventId={selectedEventId}
          setSelectedEventId={setSelectedEventId}
        />
      )}
      {tool === "broadcasts" && (
        <BroadcastWorkspace
          events={data.events}
          selectedEventId={selectedEventId}
          setSelectedEventId={setSelectedEventId}
        />
      )}
      {tool === "rosters" && (
        <AvpLeagueWorkspace data={data} players={players} />
      )}
      {tool === "mappings" && (
        <AvpIdentityQueue data={data} players={players} />
      )}
    </div>
  );
}
