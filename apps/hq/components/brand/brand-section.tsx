"use client";

import type { BrandLogoVersion, OperatorWorkspace } from "@duna/api";
import {
  CLUB_LOGO_SLOTS,
  clubMarkLogo,
  clubWordmark,
  type ClubLogoSet,
  type ClubLogoSlot,
} from "@duna/tideline-core";
import {
  Button,
  ClubLockup,
  ClubMark,
  Field,
  Input,
  MembershipCard,
  Segmented,
  Textarea,
  Tideline,
  useAction,
  useConfirm,
  useLeaveGuard,
} from "@duna/ui/tideline";
import { report } from "@duna/observability";
import { upload } from "@vercel/blob/client";
import { useRouter } from "next/navigation";
import { useMemo, useState } from "react";
import { type BrandUpdate, saveBrandAction } from "@/components/setup/actions";
import { BrandPreview } from "@/components/setup/brand-preview";
import { checkColour } from "@/components/setup/setup-model";
import { unwrap } from "@/components/setup/setup-result";
import { SetupNeeded } from "@/components/shell/setup-needed";
import { createBrandMediaPath, optimizeImageUpload } from "@/lib/media-storage";
import type { BrandStudioView } from "./brand-data";
import { draftLogoSet } from "./logo-crop";
import {
  LogoSlots,
  renderSlot,
  sendLogo,
  usesVector,
  type SlotDraft,
  type SlotDrafts,
} from "./logo-slots";

type Theme = OperatorWorkspace["theme"];

interface Draft {
  brandDisplayName: string;
  membershipProgramName: string;
  primary: string;
  heroMediaUrl: string;
  heroPosterUrl: string;
  cardStyle: "soft" | "crisp" | "borderless";
  profileLayout: "editorial" | "immersive" | "compact";
  brandVoice: string;
}

const draftOf = (theme: Theme, clubName: string): Draft => ({
  brandDisplayName: theme.brandDisplayName ?? clubName,
  membershipProgramName: theme.membershipProgramName ?? "",
  primary: theme.palette.primary.toUpperCase(),
  heroMediaUrl: theme.heroMediaUrl ?? "",
  heroPosterUrl: theme.heroPosterUrl ?? "",
  cardStyle: theme.cardStyle,
  profileLayout:
    theme.profileLayout === "immersive" || theme.profileLayout === "compact"
      ? theme.profileLayout
      : "editorial",
  brandVoice: theme.brandVoice ?? "",
});

/** The saved logos as the slots the screen starts from. */
function savedDrafts(
  logos: ClubLogoSet,
  version: BrandLogoVersion | null,
): SlotDrafts {
  const drafts: SlotDrafts = {};
  for (const slot of CLUB_LOGO_SLOTS) {
    const entry = logos[slot];
    if (entry)
      drafts[slot] = {
        kind: "saved",
        entry,
        assetId: version?.slots[slot]?.assetId ?? null,
      };
  }
  return drafts;
}

const isVideo = (url: string) => /\.(mp4|webm|mov|m4v)(\?|$)/i.test(url);

/** A photo or video for the club page, shown as soon as it is uploaded. */
function MediaField({
  label,
  hint,
  value,
  organizationId,
  onChange,
  video = false,
  disabled,
}: {
  readonly label: string;
  readonly hint: string;
  readonly value: string;
  readonly organizationId: string;
  readonly onChange: (url: string) => void;
  readonly video?: boolean;
  readonly disabled: boolean;
}) {
  const [status, setStatus] = useState<{
    tone: "info" | "error";
    text: string;
  }>();
  const send = async (file: File | undefined) => {
    if (!file) return;
    if (
      !file.type.startsWith("image/") &&
      !(video && file.type.startsWith("video/"))
    ) {
      setStatus({
        tone: "error",
        text: video ? "Choose an image or a video." : "Choose an image.",
      });
      return;
    }
    setStatus({ tone: "info", text: "Preparing…" });
    try {
      const prepared = file.type.startsWith("image/")
        ? await optimizeImageUpload(file)
        : file;
      const stored = await upload(
        createBrandMediaPath(organizationId, prepared.type),
        prepared,
        {
          access: "public",
          clientPayload: JSON.stringify({
            organizationId,
            fileName: prepared.name,
            contentType: prepared.type,
            size: prepared.size,
            purpose: "brand",
          }),
          contentType: prepared.type,
          handleUploadUrl: "/api/media/upload",
          onUploadProgress: ({ percentage }) =>
            setStatus({
              tone: "info",
              text: `Uploading… ${Math.round(percentage)}%`,
            }),
        },
      );
      onChange(stored.url);
      setStatus({ tone: "info", text: "Uploaded. Save to use it." });
    } catch (error) {
      report(error, { event: "hq.setup.brand_upload_failed" });
      setStatus({
        tone: "error",
        text: "The upload didn't finish. Try again, or paste its address.",
      });
    }
  };
  return (
    <Field
      error={status?.tone === "error" ? status.text : undefined}
      hint={status?.tone === "info" ? status.text : hint}
      label={label}
      optional
    >
      <span className="setup-media">
        <Input
          disabled={disabled}
          inputMode="url"
          onChange={(event) => onChange(event.currentTarget.value)}
          placeholder="https://"
          value={value}
        />
        {disabled ? null : (
          <label className="setup-media__upload">
            <span>Upload</span>
            <input
              accept={video ? "image/*,video/*" : "image/*"}
              className="td-sr"
              onChange={(event) => void send(event.currentTarget.files?.[0])}
              type="file"
            />
          </label>
        )}
      </span>
      {value ? (
        isVideo(value) ? (
          <video
            aria-label={`${label} preview`}
            className="brand-media-preview"
            muted
            playsInline
            preload="metadata"
            src={value}
          />
        ) : (
          <img
            alt={`${label} preview`}
            className="brand-media-preview"
            src={value}
          />
        )
      ) : null}
    </Field>
  );
}

/** The real surfaces, drawn from the logos as they would be saved. */
function Surfaces({
  set,
  name,
  color,
  membershipName,
}: {
  readonly set: ClubLogoSet;
  readonly name: string;
  readonly color: string | null;
  readonly membershipName: string;
}) {
  const [mode, setMode] = useState<"light" | "dark">("light");
  const mark = { name, color, ...clubMarkLogo(set, color) };
  const wordmark = clubWordmark(set, mode);
  const lockup = wordmark ? (
    <img
      alt={name}
      className="brand-surface__wide"
      data-backing={wordmark.backing}
      src={wordmark.url}
    />
  ) : null;
  return (
    <div className="brand-preview">
      <div className="brand-preview__head">
        <span className="setup-brand__label" id="brand-surfaces-mode">
          How it looks
        </span>
        <Segmented
          aria-labelledby="brand-surfaces-mode"
          onValueChange={(next) => {
            if (next === "light" || next === "dark") setMode(next);
          }}
          options={[
            { value: "light", label: "Light" },
            { value: "dark", label: "Dark" },
          ]}
          value={mode}
        />
      </div>
      <div
        aria-label={`How your logos look in ${mode}`}
        className="brand-surfaces"
        role="group"
      >
        <Tideline className="brand-surface" ground theme={mode} zone="hq">
          <span className="setup-brand__tile-label">Duna HQ sidebar</span>
          <span className="brand-surface__bar">
            {lockup ?? (
              <>
                <ClubMark {...mark} decorative size="sm" />
                <span className="brand-surface__name">{name}</span>
              </>
            )}
          </span>
        </Tideline>
        <Tideline className="brand-surface" ground theme={mode} zone="hq">
          <span className="setup-brand__tile-label">Club page</span>
          {lockup ?? <ClubLockup {...mark} location={undefined} size="lg" />}
        </Tideline>
        <Tideline className="brand-surface" ground theme={mode} zone="hq">
          <span className="setup-brand__tile-label">Player app</span>
          <ClubLockup {...mark} location="Club home" size="md" />
        </Tideline>
        <Tideline
          className="brand-surface brand-surface--card"
          ground
          theme={mode}
          zone="hq"
        >
          <span className="setup-brand__tile-label">Membership card</span>
          <MembershipCard
            club={mark}
            kind="member"
            member="Member name"
            motion="still"
            plan={membershipName || "Membership"}
            status="active"
          />
        </Tideline>
      </div>
    </div>
  );
}

/**
 * The club's brand, in one place: its logos (four slots, one upload is
 * enough), its colour with the contrast checked, its names, its club page
 * photo, layout and voice, all previewed on the real surfaces as they
 * change. One Save keeps everything; publishing to the club page is its
 * own confirmed step. Only an owner or admin changes it.
 */
export function BrandSection({
  theme,
  clubName,
  organizationId,
  studio,
}: {
  readonly theme: Theme;
  readonly clubName: string;
  readonly organizationId: string;
  readonly studio: BrandStudioView;
}) {
  const router = useRouter();
  const canEdit = studio.canEdit;
  const [saved, setSaved] = useState(() => draftOf(theme, clubName));
  const [draft, setDraft] = useState(saved);
  const [slots, setSlots] = useState<SlotDrafts>(() =>
    savedDrafts(studio.logo.logos, studio.logo.version),
  );
  const [logosDirty, setLogosDirty] = useState(false);
  const [problem, setProblem] = useState<{
    text: string;
    reference?: string;
  }>();
  const confirm = useConfirm();
  const themeDirty = JSON.stringify(saved) !== JSON.stringify(draft);
  const dirty = themeDirty || logosDirty;
  useLeaveGuard(dirty);
  const colour = checkColour(draft.primary);
  const set = useMemo(() => draftLogoSet(slots), [slots]);
  const name = draft.brandDisplayName || clubName;
  const color = colour.valid ? colour.hex : null;
  const mark = clubMarkLogo(set, color);

  const update = (publish: boolean): BrandUpdate => ({
    ...draft,
    primary: colour.hex,
    heroMediaType: isVideo(draft.heroMediaUrl) ? "video" : "image",
    publish,
  });
  const invalid = () => {
    if (!colour.valid) return "Use a colour like #1A2B3C.";
    if (colour.nearLive)
      return "That colour is too close to Duna's live colour. Choose another.";
    return undefined;
  };

  /** All four slots in one request; Duna makes the sizes. */
  const saveLogos = async () => {
    const form = new FormData();
    form.set("intent", "save");
    const wanted: Record<string, unknown> = {};
    const kept: Record<string, unknown> = {};
    for (const slot of CLUB_LOGO_SLOTS) {
      const value = slots[slot];
      if (!value) continue;
      if (value.kind === "saved") {
        // A logo from the earlier settings has no slot record to keep.
        if (value.assetId) {
          wanted[slot] = "keep";
          kept[slot] = value;
        }
        continue;
      }
      const shape = slot.startsWith("square") ? "square" : "wide";
      const canvas = renderSlot(
        value.source,
        shape,
        value.crop,
        value.backing,
        1,
      );
      const blob = await new Promise<Blob>((resolve, reject) =>
        canvas.toBlob(
          (made) =>
            made
              ? resolve(made)
              : reject(new Error("The logo could not be made.")),
          "image/png",
        ),
      );
      form.set(
        `master:${slot}`,
        new File([blob], `${slot}.png`, { type: "image/png" }),
      );
      wanted[slot] = {
        assetId: value.source.assetId,
        backing: value.backing,
        vector: usesVector(value),
      };
    }
    form.set("slots", JSON.stringify(wanted));
    const result = await sendLogo<{
      version: BrandLogoVersion | null;
      logos: ClubLogoSet;
    }>(form);
    const next = savedDrafts(result.logos, result.version);
    // The demo stores nothing, so what was kept is carried on this page.
    if (studio.demo)
      for (const slot of Object.keys(kept) as ClubLogoSlot[])
        next[slot] = kept[slot] as SlotDraft;
    setSlots(next);
    setLogosDirty(false);
  };

  const save = useAction(
    async ({ idempotencyKey }) => {
      if (logosDirty) await saveLogos();
      if (themeDirty)
        unwrap(await saveBrandAction(update(false), idempotencyKey));
      return true;
    },
    {
      messages: { success: "Brand saved" },
      onSuccess: () => {
        setSaved(draft);
        setProblem(undefined);
        router.refresh();
      },
      onError: (error) => {
        const known = error as { userMessage?: string; reference?: string };
        setProblem({
          text: known.userMessage ?? "Nothing was saved. Try again.",
          reference: known.reference,
        });
      },
      report,
    },
  );

  const publish = () => {
    const found = invalid();
    if (found) return setProblem({ text: found });
    void confirm
      .run({
        tier: "confirm",
        title: "Publish your brand to your club page?",
        description:
          "Your logos, colour and names show on your public club page and in the player app.",
        affected:
          "Anyone who opens your club page sees the change. Nobody is notified.",
        verb: "Publish brand",
        cancelLabel: "Not yet",
        agentConfirm: "Publishes the club's brand to its public club page",
        perform: async ({ idempotencyKey }) => {
          if (logosDirty) await saveLogos();
          return unwrap(await saveBrandAction(update(true), idempotencyKey));
        },
        success: "Brand published to your club page",
        report,
      })
      .then((outcome) => {
        if (outcome.status === "done") {
          setSaved(draft);
          router.refresh();
        }
      });
  };

  const set_ = <K extends keyof Draft>(key: K, value: Draft[K]) => {
    setDraft((current) => ({ ...current, [key]: value }));
    if (problem) setProblem(undefined);
  };

  return (
    <div className="brand-section">
      {confirm.dialog}
      {canEdit ? null : (
        <p className="brand-section__readonly" role="note">
          Only your club&apos;s owner or an admin can change the brand. Ask your
          club&apos;s owner if something here needs to change.
        </p>
      )}

      <div className="brand-section__part">
        <h3 className="brand-section__heading">Logos</h3>
        <p className="setup-section-lead">
          One logo is enough. Add a horizontal one for wide spaces, or a version
          for dark backgrounds, when you have them: Duna picks the right one for
          each place. PNG, JPG, WebP or SVG, up to 4 MB.
        </p>
        {studio.storageConfigured ? (
          <LogoSlots
            assets={studio.logo.assets}
            canEdit={canEdit}
            drafts={slots}
            improveAvailable={studio.logo.improveAvailable && !studio.demo}
            onDraft={(slot, next) => {
              setSlots((current) => {
                const copy = { ...current };
                if (next) copy[slot] = next;
                else delete copy[slot];
                return copy;
              });
              setLogosDirty(true);
            }}
            onProblem={setProblem}
          />
        ) : (
          <SetupNeeded
            feature="Logo upload"
            needs="Duna Hosting's file storage"
          />
        )}
        <Surfaces
          color={color}
          membershipName={draft.membershipProgramName}
          name={name}
          set={set}
        />
      </div>

      <form
        className="brand-section__part brand-section__form"
        noValidate
        onSubmit={(event) => {
          event.preventDefault();
          const found = invalid();
          if (found) setProblem({ text: found });
          else void save.run();
        }}
      >
        <h3 className="brand-section__heading">Colour and names</h3>
        <div className="brand-section__columns">
          <div className="brand-section__fields">
            <Field label="Name on your mark and card">
              <Input
                disabled={!canEdit}
                onChange={(event) =>
                  set_("brandDisplayName", event.currentTarget.value)
                }
                value={draft.brandDisplayName}
              />
            </Field>
            <Field
              hint="Chosen by you; Duna picks dark or light text on it."
              label="Club colour"
            >
              <span className="setup-colour-input">
                <input
                  aria-label="Club colour picker"
                  className="setup-colour-input__swatch"
                  disabled={!canEdit}
                  onChange={(event) =>
                    set_("primary", event.currentTarget.value.toUpperCase())
                  }
                  type="color"
                  value={colour.valid ? colour.hex : "#0E1A22"}
                />
                <Input
                  disabled={!canEdit}
                  onChange={(event) =>
                    set_("primary", event.currentTarget.value)
                  }
                  value={draft.primary}
                />
              </span>
            </Field>
            <Field
              hint="What your members call their membership, like Club Pass."
              label="Membership name"
              optional
            >
              <Input
                disabled={!canEdit}
                onChange={(event) =>
                  set_("membershipProgramName", event.currentTarget.value)
                }
                value={draft.membershipProgramName}
              />
            </Field>
          </div>
          <BrandPreview
            color={draft.primary}
            form={mark.source}
            idPrefix="brand"
            logo={mark.logo}
            name={name}
            tile={mark.tile}
          />
        </div>

        <h3 className="brand-section__heading">Club page</h3>
        <MediaField
          disabled={!canEdit}
          hint="The big image or short video at the top of your club page."
          label="Club page photo or video"
          onChange={(url) => set_("heroMediaUrl", url)}
          organizationId={organizationId}
          value={draft.heroMediaUrl}
          video
        />
        {isVideo(draft.heroMediaUrl) ? (
          <MediaField
            disabled={!canEdit}
            hint="Shown before the video plays."
            label="Video cover image"
            onChange={(url) => set_("heroPosterUrl", url)}
            organizationId={organizationId}
            value={draft.heroPosterUrl}
          />
        ) : null}
        <div className="setup-brand-editor__choice">
          <span className="setup-brand__label" id="brand-layout">
            Club page layout
          </span>
          <Segmented
            aria-labelledby="brand-layout"
            onValueChange={(next) => {
              if (
                canEdit &&
                (next === "editorial" ||
                  next === "immersive" ||
                  next === "compact")
              )
                set_("profileLayout", next);
            }}
            options={[
              { value: "editorial", label: "Editorial" },
              { value: "immersive", label: "Immersive" },
              { value: "compact", label: "Compact" },
            ]}
            value={draft.profileLayout}
          />
        </div>
        <div className="setup-brand-editor__choice">
          <span className="setup-brand__label" id="brand-cards">
            Cards on your page
          </span>
          <Segmented
            aria-labelledby="brand-cards"
            onValueChange={(next) => {
              if (
                canEdit &&
                (next === "soft" || next === "crisp" || next === "borderless")
              )
                set_("cardStyle", next);
            }}
            options={[
              { value: "soft", label: "Soft" },
              { value: "crisp", label: "Crisp" },
              { value: "borderless", label: "No border" },
            ]}
            value={draft.cardStyle}
          />
        </div>
        <Field
          hint="How Duna should sound when it writes for your club."
          label="Your club's voice"
          optional
        >
          <Textarea
            disabled={!canEdit}
            onChange={(event) => set_("brandVoice", event.currentTarget.value)}
            rows={3}
            value={draft.brandVoice}
          />
        </Field>

        {problem ? (
          <p className="setup-editor__error" role="alert">
            {problem.text}
            {problem.reference ? ` Reference ${problem.reference}.` : ""}
          </p>
        ) : null}
        {canEdit ? (
          <div className="setup-brand-editor__bar">
            <span aria-live="polite" className="setup-quiet">
              {dirty
                ? "Brand changes aren't saved yet."
                : theme.publishedAt
                  ? "Your brand is published."
                  : "Saved as a draft."}
            </span>
            <Button
              disabled={!dirty}
              loading={save.pending}
              type="submit"
              variant="secondary"
            >
              Save brand
            </Button>
            <Button
              disabled={confirm.open}
              onClick={publish}
              type="button"
              variant="primary"
            >
              Publish brand
            </Button>
          </div>
        ) : null}
      </form>
    </div>
  );
}
