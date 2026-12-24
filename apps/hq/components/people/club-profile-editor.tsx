"use client";

import {
  CLUB_TEXT_LIMITS,
  clubSharingWords,
  type ClubSharingState,
  isFilmFile,
} from "@duna/core";
import type { ClubProfile } from "@duna/api";
import { hqHref } from "@duna/core/hq-routes";
import {
  Avatar,
  Button,
  Chip,
  Field,
  Icon,
  Input,
  Notice,
  Select,
  Textarea,
  useAction,
  useConfirm,
} from "@duna/ui/tideline";
import { upload } from "@vercel/blob/client";
import { useRouter } from "next/navigation";
import { useId, useState } from "react";
import {
  askToShareProfileAction,
  saveClubProfileAction,
  setLeftClubAction,
} from "@/app/(next)/(hq)/people/actions";
import {
  createPlayerMediaPath,
  optimizeImageUpload,
} from "@/lib/media-storage";
import { report } from "@duna/observability";
import { PageSection } from "../shell/page-header";
import { reportFailure, unwrap } from "./people-result";

type Answer = ClubProfile["answers"][number];
type Shared = NonNullable<ClubProfile["sharing"]["asked"]>;

const TONES: Readonly<
  Record<ClubSharingState, "positive" | "neutral" | "attention">
> = {
  private: "neutral",
  asked: "attention",
  shared: "positive",
  changed: "attention",
  declined: "neutral",
};

function messageOf(error: unknown, fallback: string): string {
  return (error as { userMessage?: string } | null)?.userMessage ?? fallback;
}

function draftOf(profile: ClubProfile) {
  return {
    jerseyNumber: profile.jerseyNumber?.toString() ?? "",
    position: profile.position ?? "",
    headline: profile.headline ?? "",
    photoUrl: profile.photoUrl ?? "",
    filmUrl: profile.filmUrl ?? "",
    answers: Object.fromEntries(
      profile.answers
        .filter((field) => field.filledBy === "staff")
        .map((field) => [field.id, field.value ?? ""]),
    ) as Record<string, string>,
  };
}

/** One club's page about its player, from the staff side. */
export function ClubProfileEditor({
  initial,
  firstName,
  isJunior,
  canManage,
  timeZone,
}: {
  readonly initial: ClubProfile;
  readonly firstName: string;
  readonly isJunior: boolean;
  /** Owners and managers ask the family and say when a player left. */
  readonly canManage: boolean;
  readonly timeZone: string;
}) {
  const router = useRouter();
  const confirm = useConfirm();
  const [profile, setProfile] = useState(initial);
  const [draft, setDraft] = useState(() => draftOf(initial));
  const [problem, setProblem] = useState<string>();
  const formId = useId();
  const readOnly = !profile.canEdit;
  const dirty = JSON.stringify(draft) !== JSON.stringify(draftOf(profile));
  const staffFields = profile.answers.filter((a) => a.filledBy === "staff");
  const familyFields = profile.answers.filter((a) => a.filledBy === "player");
  const who = isJunior ? "their parent or guardian" : firstName;

  const change = (next: Partial<typeof draft>) => {
    setDraft((current) => ({ ...current, ...next }));
    setProblem(undefined);
  };
  const take = (next: ClubProfile) => {
    setProfile(next);
    setDraft(draftOf(next));
    router.refresh();
  };
  const save = useAction(
    async ({ idempotencyKey }) =>
      unwrap(
        await saveClubProfileAction({
          personId: profile.person.personId,
          jerseyNumber: draft.jerseyNumber ? Number(draft.jerseyNumber) : null,
          position: draft.position,
          headline: draft.headline,
          photoUrl: draft.photoUrl.trim() || null,
          filmUrl: draft.filmUrl.trim() || null,
          answers: Object.entries(draft.answers).map(([fieldId, value]) => ({
            fieldId,
            value,
          })),
          idempotencyKey,
        }),
      ),
    {
      messages: { success: "Club profile saved" },
      report: reportFailure("hq.people.club_profile_failed"),
      onSuccess: take,
      onError: (error) =>
        setProblem(messageOf(error, "The page wasn't saved. Try again.")),
    },
  );

  const ask = () =>
    void confirm.run({
      tier: "confirm",
      title: `Ask to show ${firstName} on your website?`,
      description: `Everything marked for the website, as it is saved now, waits on their Duna profile for a yes from ${who}. Nothing shows before that.`,
      affected:
        "Duna doesn't message anyone: tell the family it is waiting for them.",
      verb: "Ask the family",
      cancelLabel: "Not now",
      agentConfirm: `Asks the family to show ${firstName}'s club profile on the website`,
      perform: async ({ idempotencyKey }) =>
        take(
          unwrap(
            await askToShareProfileAction({
              personId: profile.person.personId,
              idempotencyKey,
            }),
          ),
        ),
      success: "Waiting for the family's answer",
      errorMessage: "The family wasn't asked.",
      report: reportFailure("hq.people.club_profile_ask_failed"),
    });
  const setLeft = (left: boolean) =>
    void confirm.run({
      tier: "confirm",
      title: left ? `${firstName} left the club?` : `${firstName} is back?`,
      description: left
        ? `Their club profile comes off your website now and can't be changed. Your club keeps it, and ${firstName} still finds it under past clubs.`
        : "The page opens for changes again. It starts private: ask the family before it goes back on the website.",
      affected: "Their Duna profile, bookings and plans don't change.",
      verb: left ? "They left the club" : "They're back",
      cancelLabel: "Cancel",
      agentConfirm: left
        ? `Marks ${firstName} as having left the club`
        : `Marks ${firstName} as back at the club`,
      perform: async ({ idempotencyKey }) =>
        take(
          unwrap(
            await setLeftClubAction({
              personId: profile.person.personId,
              left,
              idempotencyKey,
            }),
          ),
        ),
      success: left ? "Closed and off the website" : "Open for changes again",
      errorMessage: "Nothing was changed.",
      report: reportFailure("hq.people.club_profile_left_failed"),
    });

  const { sharing } = profile;
  return (
    <>
      {profile.leftAt ? (
        <Notice
          action={
            canManage ? (
              <Button
                onClick={() => setLeft(false)}
                size="sm"
                variant="secondary"
              >
                They&apos;re back
              </Button>
            ) : undefined
          }
          title={`${firstName} left the club`}
        >
          This page stays with your club as it was. It is not on your website.
        </Notice>
      ) : null}
      <PageSection
        aside={
          <Chip kind="status" tone={TONES[sharing.state]}>
            {clubSharingWords(sharing.state)}
          </Chip>
        }
        id="website"
        title="On your website"
      >
        <SharingWords profile={profile} timeZone={timeZone} who={who} />
        {canManage && !profile.leftAt ? (
          <div className="people-actions">
            <Button
              disabled={dirty || !sharing.newer}
              onClick={ask}
              variant="secondary"
            >
              {sharing.state === "asked" || sharing.state === "changed"
                ? "Ask again with the latest"
                : sharing.state === "shared"
                  ? "Ask to show the changes"
                  : "Ask the family"}
            </Button>
            {dirty ? (
              <p className="people-quiet">Save your changes first.</p>
            ) : null}
          </div>
        ) : null}
      </PageSection>
      <form
        aria-label="Club profile"
        className="people-stack"
        id={formId}
        onSubmit={(event) => {
          event.preventDefault();
          if (dirty) void save.run();
        }}
      >
        <PageSection id="page" title="Their page at your club">
          <p className="people-body">
            {profile.person.height
              ? `Name and height (${profile.person.height}) come from ${firstName}'s own Duna profile and stay up to date.`
              : `The name comes from ${firstName}'s own Duna profile and stays up to date.`}
          </p>
          <div className="people-form people-form--grid">
            <Field label="Number" optional>
              <Input
                disabled={readOnly}
                inputMode="numeric"
                maxLength={2}
                onChange={(event) =>
                  change({ jerseyNumber: event.currentTarget.value })
                }
                pattern="[0-9]{1,2}"
                title="A number from 0 to 99"
                value={draft.jerseyNumber}
              />
            </Field>
            <Field label="Position" optional>
              <Input
                autoComplete="off"
                disabled={readOnly}
                maxLength={40}
                onChange={(event) =>
                  change({ position: event.currentTarget.value })
                }
                placeholder="Outside hitter"
                value={draft.position}
              />
            </Field>
            <Field
              className="people-form__wide"
              hint="One line under their name."
              label="Introduction"
              optional
            >
              <Input
                autoComplete="off"
                disabled={readOnly}
                maxLength={120}
                onChange={(event) =>
                  change({ headline: event.currentTarget.value })
                }
                value={draft.headline}
              />
            </Field>
            <MediaField
              disabled={readOnly}
              kind="image"
              label="Club photo"
              name={profile.person.displayName}
              onChange={(photoUrl) => change({ photoUrl })}
              organizationId={profile.organization.id}
              value={draft.photoUrl}
            />
            <MediaField
              disabled={readOnly}
              kind="video"
              label="Introduction film"
              name={profile.person.displayName}
              onChange={(filmUrl) => change({ filmUrl })}
              organizationId={profile.organization.id}
              value={draft.filmUrl}
            />
          </div>
        </PageSection>
        {staffFields.length > 0 ? (
          <PageSection id="staff-fields" title="Your club's fields">
            <div className="people-form people-form--grid">
              {staffFields.map((field) => (
                <AnswerField
                  disabled={readOnly}
                  field={field}
                  key={field.id}
                  onChange={(value) =>
                    change({ answers: { ...draft.answers, [field.id]: value } })
                  }
                  value={draft.answers[field.id] ?? ""}
                />
              ))}
            </div>
          </PageSection>
        ) : null}
        {problem ? (
          <Notice role="alert" tone="danger">
            {problem}
          </Notice>
        ) : null}
        {readOnly ? null : (
          <div className="people-actions">
            <Button
              disabled={!dirty}
              loading={save.showPending}
              type="submit"
              variant="primary"
            >
              Save the page
            </Button>
          </div>
        )}
      </form>
      {familyFields.length > 0 ? (
        <PageSection
          id="family-fields"
          title={isJunior ? "Filled in by the family" : `From ${firstName}`}
        >
          <dl className="people-answers">
            {familyFields.map((field) => (
              <div key={field.id}>
                <dt>{field.label}</dt>
                <dd className={field.value ? undefined : "people-quiet"}>
                  {field.value ?? "Not filled in yet"}
                </dd>
              </div>
            ))}
          </dl>
        </PageSection>
      ) : null}
      {canManage ? (
        <div className="people-actions">
          <Button href={hqHref("peopleFields")} size="sm" variant="ghost">
            Change your club&apos;s fields
          </Button>
          {profile.leftAt ? null : (
            <Button onClick={() => setLeft(true)} size="sm" variant="ghost">
              {`${firstName} left the club`}
            </Button>
          )}
        </div>
      ) : null}
      {confirm.dialog}
    </>
  );
}

function SharingWords({
  profile,
  who,
  timeZone,
}: {
  readonly profile: ClubProfile;
  readonly who: string;
  readonly timeZone: string;
}) {
  const { sharing } = profile;
  const day = (iso: string | undefined) =>
    iso
      ? new Intl.DateTimeFormat("en-US", {
          month: "short",
          day: "numeric",
          timeZone,
        }).format(new Date(iso))
      : "";
  const words: Record<ClubSharingState, string> = {
    private: `Only your staff and the family see this page. It goes on your website after a yes from ${who}.`,
    asked: `You asked on ${day(sharing.askedAt)}. Nothing shows until ${who} says yes.`,
    shared: `Allowed on ${day(sharing.sharedAt)}. ${who[0]!.toUpperCase()}${who.slice(1)} can take it down at any time.`,
    changed: `What was allowed on ${day(sharing.sharedAt)} stays up while the newer version waits for a yes.`,
    declined: `The answer was no, so nothing is on your website.`,
  };
  return (
    <>
      <p className="people-body">{words[sharing.state]}</p>
      {sharing.newer &&
      (sharing.state === "shared" ||
        sharing.state === "asked" ||
        sharing.state === "changed") ? (
        <p className="people-quiet">
          The page changed since you asked. The website keeps to what was asked
          for.
        </p>
      ) : null}
      {sharing.asked ? (
        <SharedFacts content={sharing.asked} title="Waiting for a yes" />
      ) : null}
      {sharing.shared ? (
        <SharedFacts content={sharing.shared} title="On the website now" />
      ) : null}
    </>
  );
}

/** Exactly what a website shows, in words. */
function SharedFacts({
  content,
  title,
}: {
  readonly content: Shared;
  readonly title: string;
}) {
  const media = [
    content.photoUrl ? "Photo" : undefined,
    content.filmUrl ? "Introduction film" : undefined,
  ].filter(Boolean);
  const facts = [
    { label: "Number", value: content.jerseyNumber?.toString() },
    { label: "Team", value: content.teams?.map((t) => t.name).join(", ") },
    { label: "Position", value: content.position },
    { label: "Introduction", value: content.headline },
    { label: "Media", value: media.join(" and ") },
    ...content.values,
  ].filter((fact) => fact.value);
  return (
    <div className="people-shared">
      <h3>{title}</h3>
      <dl className="people-answers people-answers--grid">
        {facts.map((fact) => (
          <div key={fact.label}>
            <dt>{fact.label}</dt>
            <dd>{fact.value}</dd>
          </div>
        ))}
      </dl>
    </div>
  );
}

function AnswerField({
  field,
  value,
  disabled,
  onChange,
}: {
  readonly field: Answer;
  readonly value: string;
  readonly disabled: boolean;
  readonly onChange: (value: string) => void;
}) {
  const seen =
    field.audience === "staff"
      ? "Staff only."
      : field.audience === "public"
        ? "For the website, once the family says yes."
        : "The family sees this.";
  return (
    <Field
      className={field.kind === "long-text" ? "people-form__wide" : undefined}
      hint={field.help ? `${field.help} ${seen}` : seen}
      label={field.unit ? `${field.label} (${field.unit})` : field.label}
      optional
    >
      {field.kind === "choice" ? (
        <Select
          disabled={disabled}
          onValueChange={(next) => onChange(next ?? "")}
          options={[
            { value: "", label: "Not chosen" },
            ...field.options.map((option) => ({
              value: option,
              label: option,
            })),
          ]}
          value={value}
        />
      ) : field.kind === "long-text" ? (
        <Textarea
          disabled={disabled}
          maxLength={CLUB_TEXT_LIMITS["long-text"]}
          onChange={(event) => onChange(event.currentTarget.value)}
          rows={3}
          value={value}
        />
      ) : (
        <Input
          autoComplete="off"
          disabled={disabled}
          inputMode={field.kind === "number" ? "decimal" : undefined}
          maxLength={
            field.kind === "short-text" ? CLUB_TEXT_LIMITS["short-text"] : 1000
          }
          onChange={(event) => onChange(event.currentTarget.value)}
          type={field.kind === "link" ? "url" : "text"}
          value={value}
        />
      )}
    </Field>
  );
}

/** A photo or a film: upload a file, or paste a link to one. */
function MediaField({
  kind,
  label,
  name,
  value,
  organizationId,
  disabled,
  onChange,
}: {
  readonly kind: "image" | "video";
  readonly label: string;
  readonly name: string;
  readonly value: string;
  readonly organizationId: string;
  readonly disabled: boolean;
  readonly onChange: (url: string) => void;
}) {
  const inputId = useId();
  const [state, setState] = useState<{
    readonly words: string;
    readonly busy: boolean;
    readonly failed?: boolean;
  }>();
  const send = async (file: File | undefined) => {
    if (!file) return;
    setState({ words: `Preparing ${file.name}`, busy: true });
    try {
      const prepared =
        kind === "image" ? await optimizeImageUpload(file) : file;
      const stored = await upload(
        createPlayerMediaPath(organizationId, prepared.type),
        prepared,
        {
          access: "public",
          clientPayload: JSON.stringify({
            organizationId,
            fileName: prepared.name,
            contentType: prepared.type,
            size: prepared.size,
            purpose: "player",
          }),
          contentType: prepared.type,
          handleUploadUrl: "/api/media/upload",
          multipart: prepared.size > 100_000_000,
          onUploadProgress: ({ percentage }) =>
            setState({
              words: `Uploading ${Math.round(percentage)}%`,
              busy: true,
            }),
        },
      );
      onChange(stored.url);
      setState({ words: "Uploaded. Save the page to keep it.", busy: false });
    } catch (error) {
      void report(error, { event: "hq.people.club_media_failed" });
      setState({
        words: "The upload didn't finish. Try again, or paste a link instead.",
        busy: false,
        failed: true,
      });
    }
  };
  return (
    <div className="people-media">
      <span aria-hidden="true" className="people-media__thumb">
        {kind === "image" ? (
          <Avatar decorative name={name} size="lg" src={value || undefined} />
        ) : value && isFilmFile(value) ? (
          <video muted playsInline preload="metadata" src={value} />
        ) : (
          <Icon name="film" size="nav" />
        )}
      </span>
      <Field
        hint={
          kind === "image"
            ? "For your website, which never uses their Duna photo."
            : "A short film that introduces them. Up to 250 MB."
        }
        label={label}
        optional
      >
        <Input
          autoComplete="off"
          disabled={disabled}
          maxLength={1000}
          onChange={(event) => onChange(event.currentTarget.value)}
          placeholder="Paste a link"
          type="url"
          value={value}
        />
      </Field>
      {disabled ? null : (
        <div className="people-actions">
          <input
            accept={
              kind === "image"
                ? "image/jpeg,image/png,image/webp,image/avif"
                : "video/mp4,video/quicktime,video/webm"
            }
            aria-label={`Upload: ${label}`}
            className="people-media__file"
            id={inputId}
            onChange={(event) => {
              void send(event.currentTarget.files?.[0]);
              event.currentTarget.value = "";
            }}
            type="file"
          />
          <Button
            loading={state?.busy}
            onClick={() => document.getElementById(inputId)?.click()}
            size="sm"
            variant="secondary"
          >
            {value ? "Upload another" : "Upload a file"}
          </Button>
          {value ? (
            <Button onClick={() => onChange("")} size="sm" variant="ghost">
              Remove
            </Button>
          ) : null}
        </div>
      )}
      <p
        aria-live="polite"
        className="people-quiet"
        data-failed={state?.failed}
      >
        {state?.words}
      </p>
    </div>
  );
}
