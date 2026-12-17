"use client";
import {
  Button,
  Chip,
  Field,
  Input,
  Select,
  Textarea,
} from "@duna/ui/tideline";
import type {
  PlayerIntelligenceAdmin,
  PlayerIntelligenceDetail,
} from "@duna/api";
import Image from "next/image";
import { FormNotice } from "./tool-parts";
import Link from "next/link";
import { useActionState } from "react";
import {
  researchPlayerProfileAction,
  researchRankedPlayersAction,
  reviewPlayerMediaWorkflowAction,
  savePlayerIdentityAction,
  savePlayerPublicProfileAction,
  type PlayerIntelligenceActionState,
} from "./player-intelligence-actions";
const initialState: PlayerIntelligenceActionState = {
  status: "idle",
  message: "",
};
const consumerOrigin =
  process.env.NEXT_PUBLIC_DUNA_WEB_URL?.replace(/\/$/, "") ??
  "https://duna.coach";
function flagEmoji(countryCode?: string) {
  if (!countryCode || !/^[A-Z]{2}$/i.test(countryCode)) return "◌";
  return String.fromCodePoint(
    ...countryCode
      .toUpperCase()
      .split("")
      .map((character) => 127397 + character.charCodeAt(0)),
  );
}
function statusTone(status: string): "positive" | "warning" | "neutral" {
  if (status === "published") return "positive";
  if (["review", "ready", "generating", "researching"].includes(status)) {
    return "warning";
  }
  return "neutral";
}
function ActionFeedback({
  state,
}: {
  readonly state: PlayerIntelligenceActionState;
}) {
  return <FormNotice state={state} />;
}
function buildHref(
  current: {
    readonly query?: string;
    readonly gender?: "men" | "women";
    readonly status?: "all" | "not-started" | "review" | "published" | "failed";
  },
  values: {
    readonly page?: number;
    readonly player?: string;
  },
) {
  const params = new URLSearchParams();
  if (current.query) params.set("q", current.query);
  if (current.gender) params.set("gender", current.gender);
  if (current.status && current.status !== "all") {
    params.set("status", current.status);
  }
  if (values.page && values.page > 1) params.set("page", String(values.page));
  if (values.player) params.set("player", values.player);
  const query = params.toString();
  return `/admin/player-intelligence${query ? `?${query}` : ""}`;
}
function BatchResearch() {
  const [state, action, pending] = useActionState(
    researchRankedPlayersAction,
    initialState,
  );
  return (
    <form action={action}>
      <input name="limit" type="hidden" value="4" />
      <div>
        <span className="adm-row-main">
          <strong>Prepare the next four research dossiers</strong>
          <small>
            Firecrawl evidence → OpenAI through Vercel AI Gateway → human review
          </small>
        </span>
      </div>
      <Button disabled={pending} variant="primary" type="submit">
        {pending ? null : null}
        {pending ? "Researching…" : "Research next four"}
      </Button>
      <ActionFeedback state={state} />
    </form>
  );
}
function ResearchPlayer({ personId }: { readonly personId: string }) {
  const [state, action, pending] = useActionState(
    researchPlayerProfileAction,
    initialState,
  );
  return (
    <form action={action}>
      <input name="personId" type="hidden" value={personId} />
      <Button disabled={pending} variant="secondary" type="submit">
        {pending ? null : null}
        {pending ? "Building dossier…" : "Research again"}
      </Button>
      <ActionFeedback state={state} />
    </form>
  );
}
function metricCards(data: PlayerIntelligenceAdmin) {
  return [
    ["Ranked players", data.counts.total, "Latest top 50 women + men"],
    ["Mapped identities", data.counts.mapped, "Ready for evidence research"],
    ["Awaiting review", data.counts.review, "Never published automatically"],
    ["Published stories", data.counts.published, "Visible on public profiles"],
    ["With artwork", data.counts.withMedia, "Reviewed cutout or hero media"],
  ] as const;
}
function PlayerQueue({
  data,
  filters,
}: {
  readonly data: PlayerIntelligenceAdmin;
  readonly filters: {
    readonly query?: string;
    readonly gender?: "men" | "women";
    readonly status?: "all" | "not-started" | "review" | "published" | "failed";
  };
}) {
  return (
    <section className="adm-card">
      <header className="adm-card__head">
        <div>
          <span className="td-meta">Global player intelligence queue</span>
          <h2>Top 50 women + top 50 men</h2>
        </div>
        <Chip>{data.total} results</Chip>
      </header>
      <form>
        <Field label="Search players">
          <Input
            defaultValue={String(filters.query)}
            name="q"
            placeholder="Search a ranked player"
          />
        </Field>
        <Field label="Division">
          <Select
            defaultValue={filters.gender ?? ""}
            name="gender"
            options={[
              { value: "", label: "Women + men" },
              { value: "women", label: "Women" },
              { value: "men", label: "Men" },
            ]}
          />
        </Field>
        <Field label="Workflow">
          <Select
            defaultValue={filters.status ?? "all"}
            name="status"
            options={[
              { value: "all", label: "Every status" },
              { value: "not-started", label: "Not started" },
              { value: "review", label: "Needs review" },
              { value: "published", label: "Published" },
              { value: "failed", label: "Needs attention" },
            ]}
          />
        </Field>
        <Button variant="secondary" type="submit">
          Apply filters
        </Button>
      </form>
      <div role="list">
        {data.items.map((player) => {
          const artwork = player.cutoutImageUrl ?? player.heroImageUrl;
          return (
            <article
              key={`${player.genderCategory}-${player.rank}`}
              role="listitem"
            >
              <span>#{player.rank}</span>
              <span>
                {artwork || player.avatarUrl ? (
                  <Image
                    alt=""
                    fill
                    sizes="54px"
                    src={(artwork ?? player.avatarUrl)!}
                  />
                ) : (
                  flagEmoji(player.countryCode)
                )}
              </span>
              <span className="adm-row-main">
                <strong>{player.displayName}</strong>
                <small>
                  {player.genderCategory} · {player.points.toLocaleString()} pts
                  · {player.countryCode ?? "country pending"}
                  {player.sourceDisplayName
                    ? ` · Source: ${player.sourceDisplayName}`
                    : ""}
                </small>
              </span>
              <span>
                <Chip tone={statusTone(player.researchStatus)}>
                  {player.researchStatus.replaceAll("-", " ")}
                </Chip>
                {player.mediaStatus ? (
                  <small>Artwork: {player.mediaStatus}</small>
                ) : (
                  <small>No artwork request</small>
                )}
              </span>
              {player.personId ? (
                <Button
                  href={buildHref(filters, { player: player.personId })}
                  variant="secondary"
                >
                  Review
                </Button>
              ) : (
                <span>Map identity first</span>
              )}
            </article>
          );
        })}
        {data.items.length === 0 && (
          <div>
            <strong>No players match these filters.</strong>
            <span>Clear a filter or search by a different name.</span>
          </div>
        )}
      </div>
      <footer>
        <span>
          Page {data.page} of {data.totalPages}
        </span>
        <nav aria-label="Player intelligence pages">
          {data.page > 1 && (
            <Button
              href={buildHref(filters, { page: data.page - 1 })}
              variant="secondary"
            >
              Previous
            </Button>
          )}
          {data.page < data.totalPages && (
            <Button
              href={buildHref(filters, { page: data.page + 1 })}
              variant="secondary"
            >
              Next
            </Button>
          )}
        </nav>
      </footer>
    </section>
  );
}
function profileValue<T>(
  current: T | null | undefined,
  proposed: T | undefined,
) {
  return current ?? proposed;
}
function linksAsText(detail: PlayerIntelligenceDetail) {
  const values = detail.profile?.links.length
    ? detail.profile.links
    : (detail.profile?.proposal?.links ?? []);
  return values
    .map((item) => `${item.label} | ${item.url} | ${item.kind}`)
    .join("\n");
}
function newsAsText(detail: PlayerIntelligenceDetail) {
  const values = detail.profile?.news.length
    ? detail.profile.news
    : (detail.profile?.proposal?.news ?? []);
  return values
    .map((item) =>
      [item.title, item.url, item.publisher, item.publishedAt]
        .filter(Boolean)
        .join(" | "),
    )
    .join("\n");
}
function CanonicalIdentityEditor({
  detail,
}: {
  readonly detail: PlayerIntelligenceDetail;
}) {
  const [state, action, pending] = useActionState(
    savePlayerIdentityAction,
    initialState,
  );
  const proposedHeight = detail.profile?.proposal?.heightMillimeters;
  const heightMillimeters =
    detail.person.heightMillimeters ?? proposedHeight ?? undefined;
  return (
    <form action={action} className="adm-card">
      <input name="personId" type="hidden" value={detail.person.id} />
      <header className="adm-card__head">
        <div>
          <span className="td-meta">Duna-wide source of truth</span>
          <h2>Canonical player identity</h2>
        </div>
        <Chip>{detail.person.profileClaimStatus.replaceAll("-", " ")}</Chip>
      </header>
      <p>
        Used by rankings, research prompts, public pages, and player alerts.
        Identity changes take effect across Duna as soon as they are saved.
      </p>
      <section>
        {detail.ranking && (
          <div>
            <span className="adm-row-main">
              <strong>Imported ranking identity</strong>
              <small>
                World #{detail.ranking.rank} ·{" "}
                {detail.ranking.points.toLocaleString()} pts ·{" "}
                {detail.ranking.countryCode ?? "country pending"}
              </small>
              {detail.ranking.sourceTeamKey && (
                <small>
                  Source team:{" "}
                  {detail.ranking.sourceTeamKey
                    .replace(/^[a-z]+:/i, "")
                    .replaceAll("__", " / ")
                    .replaceAll("-", " ")}
                </small>
              )}
            </span>
            <span>
              {detail.ranking.sourcePlayerName ??
                detail.ranking.sourceDisplayName}
            </span>
          </div>
        )}
        {detail.sourceProfiles.map((source) => (
          <div key={`${source.source}-${source.externalPersonId}`}>
            <span className="adm-row-main">
              <strong>{source.sourceName}</strong>
              <small>
                {source.externalPersonId}
                {source.lastImportedAt
                  ? ` · refreshed ${new Date(source.lastImportedAt).toLocaleDateString()}`
                  : ""}
              </small>
            </span>
            {source.profileUrl ? (
              <a href={source.profileUrl} rel="noreferrer" target="_blank">
                {source.displayName}
              </a>
            ) : (
              <span>{source.displayName}</span>
            )}
          </div>
        ))}
      </section>
      {detail.possibleCanonicalMatches.length > 0 && (
        <aside>
          <span className="adm-row-main">
            <strong>Possible existing canonical profiles</strong>
            <small>
              If this record is a duplicate, merge it instead of giving two
              players the same identity.
            </small>
          </span>
          <div>
            {detail.possibleCanonicalMatches.map((match) => (
              <Link
                href={`/admin/player-mapping?q=${encodeURIComponent(match.displayName)}`}
                key={match.id}
              >
                {match.displayName} · @{match.handle}
              </Link>
            ))}
          </div>
          <Button
            href="/admin/player-mapping#profile-merge"
            variant="secondary"
          >
            Review merge
          </Button>
        </aside>
      )}
      <div className="adm-fields">
        <Field label="Player name">
          <Input
            defaultValue={String(detail.person.displayName)}
            maxLength={120}
            name="displayName"
            required
          />
        </Field>
        <Field
          label="Duna handle"
          hint="Claimed profiles use this in their public URL."
        >
          <Input
            defaultValue={String(detail.person.handle)}
            maxLength={48}
            name="handle"
            pattern="[a-z0-9]+(?:-[a-z0-9]+)*"
            required
          />
        </Field>
        <Field label="Given name">
          <Input
            defaultValue={String(detail.person.givenName ?? "")}
            maxLength={80}
            name="givenName"
          />
        </Field>
        <Field label="Family name">
          <Input
            defaultValue={String(detail.person.familyName ?? "")}
            maxLength={80}
            name="familyName"
          />
        </Field>
        <Field label="Home market">
          <Input
            defaultValue={String(detail.person.homeMarket ?? "")}
            maxLength={120}
            name="homeMarket"
            placeholder="Honolulu, Hawaii"
          />
        </Field>
        <Field label="Height, centimeters">
          <Input
            defaultValue={String(
              heightMillimeters ? heightMillimeters / 10 : undefined,
            )}
            max="260"
            min="60"
            name="heightCentimeters"
            step="0.1"
            type="number"
          />
        </Field>
      </div>
      <footer className="adm-actions">
        <Field label="Identity verification note">
          <Input
            minLength={10}
            name="reason"
            placeholder="Official source used to verify this identity"
            required
          />
        </Field>
        <div>
          <Button disabled={pending} variant="primary" type="submit">
            {pending ? null : null}
            {pending ? "Saving identity…" : "Save canonical identity"}
          </Button>
        </div>
        <ActionFeedback state={state} />
      </footer>
    </form>
  );
}
function ProfileEditor({
  detail,
}: {
  readonly detail: PlayerIntelligenceDetail;
}) {
  const [state, action, pending] = useActionState(
    savePlayerPublicProfileAction,
    initialState,
  );
  const profile = detail.profile;
  const proposal = profile?.proposal;
  const stats = profile?.careerStats ?? {};
  const proposedStats = proposal?.careerStats ?? {};
  const country = profileValue(
    profile?.countryCode,
    proposal?.countryCode ?? detail.ranking?.countryCode,
  );
  return (
    <form action={action} className="adm-card">
      <input name="personId" type="hidden" value={detail.person.id} />
      <header className="adm-card__head">
        <div>
          <span className="td-meta">Reviewed Duna editorial layer</span>
          <h2>Public profile story</h2>
        </div>
        <Chip tone={statusTone(profile?.publicationStatus ?? "draft")}>
          {profile?.publicationStatus ?? "draft"}
        </Chip>
      </header>
      <div className="adm-fields">
        <Field label="One-line introduction" className="adm-wide">
          <Textarea
            defaultValue={profileValue(profile?.shortBio, proposal?.shortBio)}
            maxLength={700}
            name="shortBio"
            placeholder="The concise answer a fan or search engine needs first."
            rows={2}
          />
        </Field>
        <Field label="Biography" className="adm-wide">
          <Textarea
            defaultValue={profileValue(profile?.biography, proposal?.biography)}
            maxLength={2500}
            name="biography"
            placeholder="Verified career story, playing identity, and context."
            rows={7}
          />
        </Field>
        <Field label="Country code">
          <Input
            defaultValue={String(country)}
            maxLength={3}
            name="countryCode"
          />
        </Field>
        <Field label="Hometown">
          <Input
            defaultValue={String(
              profileValue(profile?.hometown, proposal?.hometown),
            )}
            name="hometown"
          />
        </Field>
        <Field label="College / university">
          <Input
            defaultValue={String(
              profileValue(
                profile?.collegeName,
                proposal?.collegeName ?? detail.person.collegeName,
              ),
            )}
            name="collegeName"
          />
        </Field>
        <Field label="College logo URL">
          <Input
            defaultValue={String(profile?.collegeLogoUrl ?? "")}
            name="collegeLogoUrl"
          />
        </Field>
        <Field label="Playing role">
          <Input
            defaultValue={String(
              profileValue(profile?.playingRole, proposal?.playingRole),
            )}
            name="playingRole"
            placeholder="Blocker, defender, or all-around"
          />
        </Field>
        <Field label="Accessible image description">
          <Input
            defaultValue={String(profile?.imageAlt ?? "")}
            name="imageAlt"
            placeholder={`${detail.person.displayName} playing beach volleyball`}
          />
        </Field>
      </div>
      <fieldset className="adm-fields">
        <legend>Career record</legend>
        {(
          [
            ["events", "Events"],
            ["wins", "Event wins"],
            ["podiums", "Podiums"],
            ["gold", "Gold"],
            ["silver", "Silver"],
            ["bronze", "Bronze"],
          ] as const
        ).map(([key, label]) => (
          <Field label={<>{label}</>}>
            <Input
              defaultValue={String(stats[key] ?? proposedStats[key])}
              min="0"
              name={key}
              type="number"
            />
          </Field>
        ))}
        <Field label="Career earnings, minor units">
          <Input
            defaultValue={String(
              stats.earningsMinor ?? proposedStats.earningsMinor,
            )}
            min="0"
            name="earningsMinor"
            type="number"
          />
        </Field>
        <Field label="Currency">
          <Input
            defaultValue={String(
              stats.earningsCurrency ?? proposedStats.earningsCurrency,
            )}
            maxLength={3}
            name="earningsCurrency"
            placeholder="USD"
          />
        </Field>
      </fieldset>
      <div className="adm-fields">
        <Field
          label="Profile links · one per line"
          hint="Format: Label | URL | website, instagram, youtube, or news"
          className="adm-wide"
        >
          <Textarea
            defaultValue={linksAsText(detail)}
            name="links"
            placeholder="Instagram | https://instagram.com/player | instagram"
            rows={4}
          />
        </Field>
        <Field
          label="Recent coverage · one per line"
          hint="Only add reporting that is genuinely about this player."
          className="adm-wide"
        >
          <Textarea
            defaultValue={newsAsText(detail)}
            name="news"
            placeholder="Headline | https://article.com | Publisher | 2026-08-05"
            rows={4}
          />
        </Field>
      </div>
      <section>
        <header>
          <span className="adm-row-main">
            <strong>Approved public artwork</strong>
            <small>
              These editorial URLs override generated or source imagery.
            </small>
          </span>
        </header>
        <div className="adm-fields">
          <Field label="Transparent player cutout">
            <Input
              defaultValue={String(profile?.cutoutImageUrl ?? "")}
              name="cutoutImageUrl"
            />
          </Field>
          <Field label="Poster / profile hero">
            <Input
              defaultValue={String(profile?.heroImageUrl ?? "")}
              name="heroImageUrl"
            />
          </Field>
          <Field label="Profile hero video" className="adm-wide">
            <Input
              defaultValue={String(profile?.heroVideoUrl ?? "")}
              name="heroVideoUrl"
            />
          </Field>
        </div>
      </section>
      <footer className="adm-actions">
        <Field label="Editorial review note">
          <Input
            minLength={10}
            name="reason"
            placeholder="What was verified, changed, and why"
            required
          />
        </Field>
        <div>
          <Button
            disabled={pending}
            name="publicationStatus"
            value="draft"
            variant="secondary"
            type="submit"
          >
            Save private draft
          </Button>
          <Button
            disabled={pending}
            name="publicationStatus"
            value="published"
            variant="primary"
            type="submit"
          >
            {pending ? null : null}
            Publish reviewed profile
          </Button>
        </div>
        <ActionFeedback state={state} />
      </footer>
    </form>
  );
}
function EvidencePanel({
  detail,
}: {
  readonly detail: PlayerIntelligenceDetail;
}) {
  const proposal = detail.profile?.proposal;
  const evidence = proposal?.evidence ?? detail.profile?.researchEvidence ?? [];
  return (
    <section className="adm-card">
      <header className="adm-card__head">
        <div>
          <span className="td-meta">Source-by-source verification</span>
          <h2>Research evidence</h2>
        </div>
        <Chip>{evidence.length}</Chip>
      </header>
      {proposal && (
        <div>
          <span className="adm-row-main">
            <strong>{proposal.model}</strong>
            <small>
              Generated {new Date(proposal.generatedAt).toLocaleString()}{" "}
              through Vercel AI Gateway
            </small>
          </span>
        </div>
      )}
      <div>
        {evidence.map((item) => (
          <a href={item.url} key={item.url} rel="noreferrer" target="_blank">
            <span className="adm-row-main">
              <strong>{item.title}</strong>
              <small>{item.description ?? new URL(item.url).hostname}</small>
            </span>
          </a>
        ))}
        {evidence.length === 0 && (
          <p>
            No research dossier exists yet. Run research before publishing
            biography claims.
          </p>
        )}
      </div>
      {proposal?.claims.length ? (
        <details>
          <summary>{proposal.claims.length} field-level claims</summary>
          <div>
            {proposal.claims.map((claim, index) => (
              <article key={`${claim.field}-${index}`}>
                <span>{claim.field}</span>
                <strong>{claim.value}</strong>
                <small>{claim.confidence}% source confidence</small>
              </article>
            ))}
          </div>
        </details>
      ) : null}
    </section>
  );
}
function MediaWorkflow({
  detail,
  workflow,
}: {
  readonly detail: PlayerIntelligenceDetail;
  readonly workflow: PlayerIntelligenceDetail["workflows"][number];
}) {
  const [state, action, pending] = useActionState(
    reviewPlayerMediaWorkflowAction,
    initialState,
  );
  const cutout = workflow.outputImages.find((item) => item.kind === "cutout");
  const poster = workflow.outputImages.find((item) => item.kind === "poster");
  const background = workflow.outputImages.find(
    (item) => item.kind === "background",
  );
  return (
    <article>
      <header>
        <span className="adm-row-main">
          <strong>Identity-faithful artwork brief</strong>
          <small>{new Date(workflow.createdAt).toLocaleString()}</small>
        </span>
        <Chip tone={statusTone(workflow.status)}>{workflow.status}</Chip>
      </header>
      <div className="adm-grid">
        {workflow.referenceImages.map((reference) => (
          <figure key={reference.url}>
            <Image alt="" fill sizes="120px" src={reference.url} />
            <figcaption>{reference.kind}</figcaption>
          </figure>
        ))}
      </div>
      <details>
        <summary>Generation brief and models</summary>
        <p>{workflow.brief ?? "No additional player direction."}</p>
        <pre>{workflow.generationPrompt}</pre>
        <small>
          Cutout: {workflow.models.cutout ?? "not set"} · Poster:{" "}
          {workflow.models.poster ?? "not set"}
        </small>
      </details>
      <form action={action}>
        <input name="workflowId" type="hidden" value={workflow.id} />
        <input name="personId" type="hidden" value={detail.person.id} />
        <Field label="Transparent cutout output">
          <Input
            defaultValue={String(cutout?.url)}
            name="cutoutUrl"
            placeholder="https://…"
          />
        </Field>
        <Field label="Poster / hero output">
          <Input
            defaultValue={String(poster?.url)}
            name="posterUrl"
            placeholder="https://…"
          />
        </Field>
        <Field label="Background artwork output">
          <Input
            defaultValue={String(background?.url)}
            name="backgroundUrl"
            placeholder="https://…"
          />
        </Field>
        <Field label="Review note" className="adm-wide">
          <Input
            minLength={10}
            name="reason"
            placeholder="Identity fidelity, rights, composition, and publishing decision"
            required
          />
        </Field>
        <footer>
          <Button
            disabled={pending}
            name="decision"
            value="review"
            variant="secondary"
            type="submit"
          >
            Keep in review
          </Button>
          <Button
            disabled={pending}
            name="decision"
            value="rejected"
            variant="danger"
            type="submit"
          >
            Reject
          </Button>
          <Button
            disabled={pending}
            name="decision"
            value="published"
            variant="primary"
            type="submit"
          >
            {pending ? null : null}
            Approve artwork
          </Button>
        </footer>
        <ActionFeedback state={state} />
      </form>
    </article>
  );
}
function PlayerDetail({
  detail,
  filters,
}: {
  readonly detail: PlayerIntelligenceDetail;
  readonly filters: {
    readonly query?: string;
    readonly gender?: "men" | "women";
    readonly status?: "all" | "not-started" | "review" | "published" | "failed";
  };
}) {
  return (
    <section>
      <header>
        <Link href={buildHref(filters, {})}>Back to queue</Link>
        <div>
          <span>
            {flagEmoji(
              detail.profile?.countryCode ?? detail.ranking?.countryCode,
            )}
          </span>
          <span>
            <small>
              {detail.ranking
                ? `World #${detail.ranking.rank} · ${detail.ranking.genderCategory}`
                : "Canonical Duna player"}
            </small>
            <h2>{detail.person.displayName}</h2>
            <p>
              @{detail.person.handle} ·{" "}
              {detail.profile?.hometown ??
                detail.person.homeMarket ??
                "Home market pending"}
            </p>
          </span>
        </div>
        <nav>
          <ResearchPlayer personId={detail.person.id} />
          <Button
            href={`${consumerOrigin}${detail.publicPath}`}
            rel="noreferrer"
            target="_blank"
            variant="secondary"
          >
            Public page
          </Button>
        </nav>
      </header>
      <CanonicalIdentityEditor detail={detail} />
      <div>
        <ProfileEditor detail={detail} />
        <EvidencePanel detail={detail} />
      </div>
      <section className="adm-card">
        <header className="adm-card__head">
          <div>
            <span className="td-meta">Player-submitted references</span>
            <h2>Higgsfield artwork review</h2>
          </div>
          <Chip>{detail.workflows.length}</Chip>
        </header>
        <p>
          One action photo and two or three portraits establish facial dynamics.
          Generated assets remain private until identity fidelity, image rights,
          and composition are approved here.
        </p>
        <div>
          {detail.workflows.map((workflow) => (
            <MediaWorkflow
              detail={detail}
              key={workflow.id}
              workflow={workflow}
            />
          ))}
          {detail.workflows.length === 0 && (
            <div>
              <strong>No player artwork request yet.</strong>
              <span>
                The player can submit references from their Profile artwork
                settings.
              </span>
            </div>
          )}
        </div>
      </section>
    </section>
  );
}
export function PlayerIntelligenceAdminPanel({
  data,
  detail,
  query,
  gender,
  status,
}: {
  readonly data: PlayerIntelligenceAdmin;
  readonly detail?: PlayerIntelligenceDetail;
  readonly query?: string;
  readonly gender?: "men" | "women";
  readonly status?: "all" | "not-started" | "review" | "published" | "failed";
}) {
  const filters = { query, gender, status };
  return (
    <div>
      <section className="adm-grid">
        {metricCards(data).map(([label, number, description]) => (
          <article key={label} className="adm-card">
            <span>{label}</span>
            <span className="td-num">{number}</span>
            <small>{description}</small>
          </article>
        ))}
      </section>
      <BatchResearch />
      {detail ? (
        <PlayerDetail detail={detail} filters={filters} />
      ) : (
        <PlayerQueue data={data} filters={filters} />
      )}
    </div>
  );
}
