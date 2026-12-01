"use client";

import type { BrandAsset, CardBackground } from "@duna/api";
import {
  measureCardContrast,
  storedCardContrast,
  UNMEASURED_CARD_CONTRAST,
  type CardContrast,
} from "@duna/tideline-core";
import {
  Button,
  creditsFact,
  Field,
  MembershipCard,
  StatusChip,
  Textarea,
  Tideline,
  UpdatingLine,
  useAction,
  useConfirm,
  useLeaveGuard,
  type MembershipCardProps,
} from "@duna/ui/tideline";
import { report } from "@duna/observability";
import { upload } from "@vercel/blob/client";
import { useRouter } from "next/navigation";
import { useEffect, useId, useRef, useState } from "react";
import { unwrap } from "@/components/setup/setup-result";
import { SetupNeeded } from "@/components/shell/setup-needed";
import { createBrandMediaPath, optimizeImageUpload } from "@/lib/media-storage";
import {
  discardCardBackgroundAction,
  publishCardBackgroundAction,
  refreshBrandStudioAction,
  registerInspirationAction,
  removeInspirationAction,
  requestCardBackgroundAction,
  restoreCardBackgroundAction,
} from "./brand-actions";
import type { BrandStudioView } from "./brand-data";
import { allowanceLine } from "./logo-crop";

type Studio = BrandStudioView["cardBackground"];
type Club = MembershipCardProps["club"];

const POLL_MS = 3_000;
const inFlight = (result: CardBackground) =>
  result.status === "queued" || result.status === "making";

const stateWords: Record<CardBackground["status"], string> = {
  queued: "Queued",
  making: "Making it",
  ready: "Ready",
  failed: "Couldn't be made",
  discarded: "Discarded",
};

/** The scrim for a poster the browser may read; undefined when it may not. */
async function measurePoster(url: string): Promise<CardContrast | undefined> {
  try {
    const image = new Image();
    if (!url.startsWith("/") && !url.startsWith("data:"))
      image.crossOrigin = "anonymous";
    await new Promise<void>((resolve, reject) => {
      image.onload = () => resolve();
      image.onerror = () => reject(new Error("unreadable"));
      image.src = url;
    });
    const canvas = document.createElement("canvas");
    canvas.width = 160;
    canvas.height = 101;
    const context = canvas.getContext("2d", { willReadFrequently: true });
    if (!context) return undefined;
    context.drawImage(image, 0, 0, 160, 101);
    return measureCardContrast(context.getImageData(0, 0, 160, 101));
  } catch {
    return undefined;
  }
}

/** A still frame of a video, for Duna to read as inspiration. */
async function videoFrame(file: File): Promise<File> {
  const address = URL.createObjectURL(file);
  try {
    const video = document.createElement("video");
    video.muted = true;
    video.playsInline = true;
    video.preload = "auto";
    await new Promise<void>((resolve, reject) => {
      video.onloadeddata = () => resolve();
      video.onerror = () => reject(new Error("unreadable"));
      video.src = address;
    });
    await new Promise<void>((resolve) => {
      video.onseeked = () => resolve();
      video.currentTime = Math.min(1, (video.duration || 2) / 2);
    });
    const canvas = document.createElement("canvas");
    const scale = Math.min(1, 1280 / Math.max(video.videoWidth, 1));
    canvas.width = Math.max(1, Math.round(video.videoWidth * scale));
    canvas.height = Math.max(1, Math.round(video.videoHeight * scale));
    canvas
      .getContext("2d")
      ?.drawImage(video, 0, 0, canvas.width, canvas.height);
    const blob = await new Promise<Blob | null>((resolve) =>
      canvas.toBlob(resolve, "image/jpeg", 0.86),
    );
    if (!blob) throw new Error("unreadable");
    return new File([blob], "frame.jpg", { type: "image/jpeg" });
  } finally {
    URL.revokeObjectURL(address);
  }
}

function CardPreview({
  result,
  club,
  membershipName,
  playing,
}: {
  readonly result: CardBackground;
  readonly club: Club;
  readonly membershipName: string;
  readonly playing: boolean;
}) {
  return (
    <Tideline className="brand-result__card" ground theme="light" zone="hq">
      <MembershipCard
        art={{
          source: "upload",
          poster: result.posterUrl!,
          still: result.stillUrl ?? result.posterUrl!,
          loop: { mp4: result.loopUrl!, bytes: result.loopBytes ?? undefined },
        }}
        chip="Annual"
        club={club}
        contrast={
          storedCardContrast(result.contrast) ?? UNMEASURED_CARD_CONTRAST
        }
        fact={creditsFact(8)}
        kind="member"
        label={`Preview: ${club.name} membership card with this background`}
        member="Member name"
        motion={playing ? "auto" : "still"}
        number={null}
        plan={membershipName}
        status="active"
      />
    </Tideline>
  );
}

export interface CardStudioProps {
  readonly studio: BrandStudioView;
  readonly clubName: string;
  readonly club: Club;
  readonly membershipName: string;
  readonly organizationId: string;
}

/**
 * The card background studio: what inspires it (the club's colours and
 * logo always; its own images or a short video and its own words if it
 * likes), a motion style, Generate, the queue, and each result as a real
 * card to publish or discard. Duna writes the direction; the club's inputs
 * only ever style it.
 */
export function CardStudio({
  studio,
  clubName,
  club,
  membershipName,
  organizationId,
}: CardStudioProps) {
  const router = useRouter();
  const id = useId();
  const picker = useRef<HTMLInputElement>(null);
  const [view, setView] = useState<Studio>(studio.cardBackground);
  const [style, setStyle] = useState(view.motionStyles[0]!.key);
  const [prompt, setPrompt] = useState("");
  const [chosen, setChosen] = useState<readonly string[]>([]);
  const [playing, setPlaying] = useState<string | null>(null);
  const [problem, setProblem] = useState<{
    text: string;
    reference?: string;
  }>();
  const [uploadNote, setUploadNote] = useState<string>();
  const confirm = useConfirm();
  const canEdit = studio.canEdit;
  useLeaveGuard(prompt.trim().length > 0);
  useEffect(() => setView(studio.cardBackground), [studio.cardBackground]);

  const waiting = view.results.some(inFlight);
  const check = async () => {
    const answer = await refreshBrandStudioAction();
    if (answer.ok) setView(answer.data.cardBackground);
    return answer.ok;
  };
  // While a video is queued or being made, ask how it is going.
  useEffect(() => {
    if (!waiting) return;
    const timer = window.setInterval(() => void check(), POLL_MS);
    return () => window.clearInterval(timer);
  }, [waiting]);

  const fail = (error: unknown, fallback: string) => {
    const known = error as { userMessage?: string; reference?: string };
    setProblem({
      text: known.userMessage ?? fallback,
      reference: known.reference,
    });
  };

  const generate = useAction(
    async ({ idempotencyKey }) =>
      unwrap(
        await requestCardBackgroundAction({
          motionStyle: style,
          prompt: prompt.trim() || undefined,
          inspirationAssetIds: chosen,
          idempotencyKey,
        }),
      ),
    {
      messages: { success: "Queued. Duna is making your card background." },
      onSuccess: () => {
        setProblem(undefined);
        setPrompt("");
        void check();
      },
      onError: (error) =>
        fail(error, "That didn't go through. Nothing was used."),
      report,
    },
  );

  const addMedia = useAction<[File], BrandAsset>(
    async (_context, file) => {
      const image = ["image/png", "image/jpeg", "image/webp"].includes(
        file.type,
      );
      const video = file.type === "video/mp4";
      if (!image && !video)
        throw Object.assign(new Error("type"), {
          userMessage: "Use a PNG, JPG or WebP image, or an MP4 video.",
        });
      if (file.size > (image ? 15_000_000 : 50_000_000))
        throw Object.assign(new Error("size"), {
          userMessage: image
            ? "Images must be under 15 MB."
            : "Videos must be under 50 MB.",
        });
      const store = async (item: File) => {
        const prepared = item.type.startsWith("image/")
          ? await optimizeImageUpload(item)
          : item;
        return (
          await upload(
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
                setUploadNote(`Uploading… ${Math.round(percentage)}%`),
            },
          )
        ).url;
      };
      const frameUrl = video ? await store(await videoFrame(file)) : undefined;
      const url = await store(file);
      return unwrap(await registerInspirationAction({ url, frameUrl }));
    },
    {
      messages: { success: "Added to your inspiration" },
      onSuccess: (asset) => {
        setUploadNote(undefined);
        setProblem(undefined);
        setView((current) => ({
          ...current,
          inspirations: [asset, ...current.inspirations],
        }));
        setChosen((current) =>
          current.length < view.limits.inspirationMax
            ? [...current, asset.id]
            : current,
        );
      },
      onError: (error) => {
        setUploadNote(undefined);
        fail(error, "The upload didn't finish. Try again.");
      },
      report,
    },
  );

  const toggle = (assetId: string) =>
    setChosen((current) =>
      current.includes(assetId)
        ? current.filter((item) => item !== assetId)
        : current.length < view.limits.inspirationMax
          ? [...current, assetId]
          : current,
    );

  const ask = (
    request: Omit<
      Extract<
        Parameters<typeof confirm.run>[0],
        { tier: "confirm" | "strong" }
      >,
      "tier" | "report"
    >,
  ) =>
    void confirm
      .run({ tier: "confirm", report, ...request })
      .then(async (outcome) => {
        if (outcome.status === "done") {
          await check();
          router.refresh();
        }
      });

  const publish = (result: CardBackground) =>
    ask({
      title: "Put this background on members' cards?",
      description: `Every ${clubName} membership card in the Duna app and on the web shows this video behind the member's name and balance.`,
      affected:
        "Members see it the next time they open their wallet. Nobody is notified. The background you have now is kept, so you can go back.",
      verb: "Publish background",
      cancelLabel: "Not yet",
      agentConfirm:
        "Publishes this video as the club's membership card background",
      perform: async ({ idempotencyKey }) =>
        unwrap(
          await publishCardBackgroundAction({
            id: result.id,
            contrast: result.contrast
              ? undefined
              : await measurePoster(result.posterUrl!),
            idempotencyKey,
          }),
        ),
      success: "Published to members' cards",
    });

  const discard = (result: CardBackground) =>
    ask({
      title:
        result.status === "failed"
          ? "Remove this from the list?"
          : "Discard this background?",
      description:
        result.status === "failed"
          ? "It didn't count toward this month's allowance."
          : "It is removed from your list. It still counts toward this month's allowance.",
      affected: "Members' cards don't change.",
      verb: result.status === "failed" ? "Remove" : "Discard",
      cancelLabel: "Keep it",
      agentConfirm: "Discards this card background result",
      perform: async ({ idempotencyKey }) =>
        unwrap(await discardCardBackgroundAction(result.id, idempotencyKey)),
      success: result.status === "failed" ? "Removed" : "Discarded",
    });

  const goBack = (to: "previous" | "none") =>
    ask({
      title:
        to === "previous"
          ? "Go back to your previous background?"
          : "Use Duna's card art again?",
      description:
        to === "previous"
          ? "Members' cards show the background you had before this one."
          : "Members' cards go back to Duna's art in your colours.",
      affected:
        "Members see it the next time they open their wallet. This background is kept, so you can return to it.",
      verb: to === "previous" ? "Go back" : "Use Duna's art",
      cancelLabel: "Not now",
      agentConfirm: "Changes the club's published membership card background",
      perform: async ({ idempotencyKey }) =>
        unwrap(await restoreCardBackgroundAction(to, idempotencyKey)),
      success:
        to === "previous"
          ? "Back to your previous background"
          : "Back to Duna's art",
    });

  const removeMedia = (asset: BrandAsset) =>
    ask({
      title: "Remove this from your inspiration?",
      description:
        "It is no longer offered here. Backgrounds already made keep it.",
      affected: "Nothing members see changes.",
      verb: "Remove",
      cancelLabel: "Keep it",
      agentConfirm: "Removes an inspiration image or video",
      perform: async ({ idempotencyKey }) => {
        const removed = unwrap(
          await removeInspirationAction(asset.id, idempotencyKey),
        );
        setChosen((current) => current.filter((item) => item !== asset.id));
        setView((current) => ({
          ...current,
          inspirations: current.inspirations.filter(
            (item) => item.id !== asset.id,
          ),
        }));
        return removed;
      },
      success: "Removed",
    });

  const firstReady = view.results.find((result) => result.status === "ready");
  const moving = playing ?? firstReady?.id ?? null;
  const spent = view.allowance.left <= 0;

  return (
    <div className="brand-studio">
      {confirm.dialog}
      <p className="setup-section-lead">
        A short, slow, looping video behind the name and balance on your
        members&apos; cards, made from your colours and logo. Duna sets the
        rules that keep it calm and readable; you set the mood.
      </p>

      <div className="brand-studio__form">
        <div className="brand-studio__block">
          <span className="setup-brand__label">Always included</span>
          <div className="brand-studio__always">
            {studio.colors.map((color) => (
              <span className="brand-swatch" key={color}>
                <span
                  aria-hidden="true"
                  className="brand-swatch__chip"
                  style={{ background: color }}
                />
                {color.toUpperCase()}
              </span>
            ))}
            <span className="brand-swatch">
              {studio.logo.version
                ? "Your logo"
                : "No logo yet (your colours only)"}
            </span>
          </div>
        </div>

        <div className="brand-studio__block">
          <span className="setup-brand__label" id={`${id}-media`}>
            Your own images or a short video (optional, up to{" "}
            {view.limits.inspirationMax})
          </span>
          {view.inspirations.length ? (
            <ul aria-labelledby={`${id}-media`} className="brand-media">
              {view.inspirations.map((asset) => {
                const on = chosen.includes(asset.id);
                const picture =
                  asset.kind === "inspiration-video"
                    ? asset.frameUrl
                    : asset.url;
                return (
                  <li className="brand-media__item" key={asset.id}>
                    <button
                      aria-label={`${asset.kind === "inspiration-video" ? "Video" : "Image"} added ${new Date(asset.createdAt).toLocaleDateString("en-US", { month: "short", day: "numeric" })}`}
                      aria-pressed={on}
                      className="brand-media__pick"
                      disabled={!canEdit}
                      onClick={() => toggle(asset.id)}
                      type="button"
                    >
                      {picture ? (
                        // eslint-disable-next-line @next/next/no-img-element -- the club's own upload
                        <img alt="" src={picture} />
                      ) : null}
                      <span className="brand-media__state">
                        {on ? "Using" : "Use"}
                      </span>
                    </button>
                    {canEdit ? (
                      <Button
                        onClick={() => removeMedia(asset)}
                        size="sm"
                        type="button"
                        variant="ghost"
                      >
                        Remove
                      </Button>
                    ) : null}
                  </li>
                );
              })}
            </ul>
          ) : null}
          {canEdit && !studio.demo && studio.storageConfigured ? (
            <span className="brand-studio__upload">
              <input
                accept="image/png,image/jpeg,image/webp,video/mp4"
                aria-label="Inspiration image or video"
                className="td-sr"
                onChange={(event) => {
                  const file = event.currentTarget.files?.[0];
                  event.currentTarget.value = "";
                  if (file) void addMedia.run(file);
                }}
                ref={picker}
                type="file"
              />
              <Button
                loading={addMedia.pending}
                onClick={() => picker.current?.click()}
                size="sm"
                type="button"
                variant="secondary"
              >
                Add an image or video
              </Button>
              <span aria-live="polite" className="setup-quiet">
                {uploadNote ??
                  "Only media your club uploads here can be used. Images up to 15 MB, MP4 video up to 50 MB."}
              </span>
            </span>
          ) : studio.demo ? (
            <span className="setup-quiet">
              Uploads are off in this demo; your colours are used.
            </span>
          ) : null}
        </div>

        <fieldset className="brand-studio__block brand-styles">
          <legend className="setup-brand__label">Motion</legend>
          <div className="brand-styles__grid">
            {view.motionStyles.map((item) => (
              <label className="brand-style" key={item.key}>
                <input
                  checked={style === item.key}
                  className="brand-style__input"
                  disabled={!canEdit}
                  name={`${id}-style`}
                  onChange={() => setStyle(item.key)}
                  type="radio"
                  value={item.key}
                />
                <span className="brand-style__body">
                  <span className="brand-style__label">{item.label}</span>
                  <span className="brand-style__hint">{item.description}</span>
                </span>
              </label>
            ))}
          </div>
        </fieldset>

        <Field
          hint={`Colour, light and mood, in your own words. ${prompt.length} of ${view.limits.promptMaxLength}.`}
          label="Describe the mood"
          optional
        >
          <Textarea
            disabled={!canEdit}
            maxLength={view.limits.promptMaxLength}
            onChange={(event) => {
              setPrompt(event.currentTarget.value);
              if (problem) setProblem(undefined);
            }}
            placeholder="Early morning, pale gold light, very still"
            rows={2}
            value={prompt}
          />
        </Field>

        {problem ? (
          <p className="setup-editor__error" role="alert">
            {problem.text}
            {problem.reference ? ` Reference ${problem.reference}.` : ""}
          </p>
        ) : null}

        {!view.configured ? (
          <SetupNeeded
            feature="Making card backgrounds"
            needs="Duna's video service and file storage"
          />
        ) : canEdit ? (
          <div className="brand-studio__bar">
            <span
              className="brand-studio__allowance"
              data-spent={spent || undefined}
            >
              {allowanceLine(view.allowance)}
            </span>
            <span aria-live="polite" className="setup-quiet">
              {waiting
                ? "One is being made. You can ask for another when it's done."
                : spent
                  ? "More are available next month."
                  : "Each one you ask for uses one. One that can't be made isn't counted."}
            </span>
            <Button
              disabled={waiting || spent}
              loading={generate.pending}
              onClick={() => void generate.run()}
              type="button"
              variant="secondary"
            >
              Generate
            </Button>
          </div>
        ) : (
          <p className="setup-quiet">
            Only an owner or admin of {clubName} can make or publish a card
            background. {allowanceLine(view.allowance)}.
          </p>
        )}
      </div>

      {view.published || view.previous ? (
        <div className="brand-studio__now">
          <span className="setup-quiet">
            {view.published
              ? "A background you made is on members' cards."
              : "Members' cards show Duna's art in your colours."}
          </span>
          {canEdit && view.previous ? (
            <Button
              onClick={() => goBack("previous")}
              size="sm"
              type="button"
              variant="ghost"
            >
              Go back to the previous background
            </Button>
          ) : null}
          {canEdit && view.published ? (
            <Button
              onClick={() => goBack("none")}
              size="sm"
              type="button"
              variant="ghost"
            >
              Use Duna&apos;s art again
            </Button>
          ) : null}
        </div>
      ) : null}

      <ul
        aria-label="Card backgrounds"
        aria-live="polite"
        className="brand-results"
      >
        {view.results.map((result) => (
          <li
            className="brand-result"
            data-status={result.status}
            data-testid="card-background"
            key={result.id}
          >
            {result.status === "ready" ? (
              <CardPreview
                club={club}
                membershipName={membershipName}
                playing={moving === result.id}
                result={result}
              />
            ) : (
              <div
                className="brand-result__placeholder"
                data-status={result.status}
              >
                {inFlight(result) ? (
                  <UpdatingLine label={stateWords[result.status]} />
                ) : null}
              </div>
            )}
            <div className="brand-result__meta">
              <StatusChip
                tone={
                  result.published
                    ? "ok"
                    : result.status === "failed"
                      ? "warn"
                      : "neutral"
                }
              >
                {result.published
                  ? "On members' cards"
                  : stateWords[result.status]}
              </StatusChip>
              <span className="setup-quiet">
                {
                  view.motionStyles.find(
                    (item) => item.key === result.motionStyle,
                  )?.label
                }
                {result.prompt ? ` · “${result.prompt}”` : ""}
              </span>
              {result.status === "queued" ? (
                <span className="setup-quiet">
                  Waiting its turn. This page updates by itself.
                </span>
              ) : null}
              {result.status === "making" ? (
                <span className="setup-quiet">
                  This usually takes a few minutes. You can leave and come back.
                </span>
              ) : null}
              {result.failure ? (
                <p className="brand-result__failure">
                  {result.failure.reason} Reference {result.failure.reference}.
                </p>
              ) : null}
            </div>
            {canEdit &&
            (result.status === "ready" || result.status === "failed") ? (
              <div className="brand-result__actions">
                {result.status === "ready" && moving !== result.id ? (
                  <Button
                    onClick={() => setPlaying(result.id)}
                    size="sm"
                    type="button"
                    variant="ghost"
                  >
                    Play preview
                  </Button>
                ) : null}
                {result.status === "ready" && !result.published ? (
                  <Button
                    disabled={confirm.open}
                    onClick={() => publish(result)}
                    size="sm"
                    type="button"
                    variant="secondary"
                  >
                    Publish to members&apos; cards
                  </Button>
                ) : null}
                {!result.published ? (
                  <Button
                    disabled={confirm.open}
                    onClick={() => discard(result)}
                    size="sm"
                    type="button"
                    variant="ghost"
                  >
                    {result.status === "failed" ? "Remove" : "Discard"}
                  </Button>
                ) : null}
              </div>
            ) : null}
          </li>
        ))}
      </ul>
      {view.results.length === 0 ? (
        <p className="setup-quiet">
          Nothing made yet. Members&apos; cards show Duna&apos;s art in your
          colours until you publish one.
        </p>
      ) : null}
    </div>
  );
}
