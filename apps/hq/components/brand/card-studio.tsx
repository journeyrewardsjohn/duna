"use client";

import type { BrandAsset, CardBackground } from "@duna/api";
import {
  CARD_LOOP_CELLULAR_CAP_BYTES,
  CARD_RATIO,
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
  addCardVideoAction,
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
/** The largest a club's own finished video may be (checked again on the server). */
const OWN_VIDEO_MAX_BYTES = 12_000_000;
/** How far (0 to 255) the most changed part may move from last frame to first. */
const LOOP_TOLERANCE = 16;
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
    // The part a card shows: cropped to its shape, never stretched into it.
    const { naturalWidth: wide, naturalHeight: tall } = image;
    const width = Math.min(wide, tall * CARD_RATIO);
    const height = Math.min(tall, wide / CARD_RATIO);
    context.drawImage(
      image,
      (wide - width) / 2,
      (tall - height) / 2,
      width,
      height,
      0,
      0,
      160,
      101,
    );
    return measureCardContrast(context.getImageData(0, 0, 160, 101));
  } catch {
    return undefined;
  }
}

/** Opens a chosen video file, hands it to `read`, and lets it go again. */
async function withVideo<T>(
  file: File,
  read: (
    video: HTMLVideoElement,
    seek: (seconds: number) => Promise<void>,
  ) => Promise<T>,
): Promise<T> {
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
    return await read(
      video,
      (seconds) =>
        new Promise<void>((resolve, reject) => {
          video.onseeked = () => resolve();
          video.onerror = () => reject(new Error("unreadable"));
          video.currentTime = seconds;
        }),
    );
  } finally {
    URL.revokeObjectURL(address);
  }
}

async function frameOf(
  video: HTMLVideoElement,
  type: "image/jpeg" | "image/png",
): Promise<File> {
  const canvas = document.createElement("canvas");
  const scale = Math.min(1, 1280 / Math.max(video.videoWidth, 1));
  canvas.width = Math.max(1, Math.round(video.videoWidth * scale));
  canvas.height = Math.max(1, Math.round(video.videoHeight * scale));
  canvas.getContext("2d")?.drawImage(video, 0, 0, canvas.width, canvas.height);
  const blob = await new Promise<Blob | null>((resolve) =>
    canvas.toBlob(resolve, type, 0.86),
  );
  if (!blob) throw new Error("unreadable");
  return new File([blob], type === "image/png" ? "poster.png" : "frame.jpg", {
    type,
  });
}

/** A still frame of a video, for Duna to read as inspiration. */
const videoFrame = (file: File) =>
  withVideo(file, async (video, seek) => {
    await seek(Math.min(1, (video.duration || 2) / 2));
    return frameOf(video, "image/jpeg");
  });

/** A small copy of the frame showing now, to compare with another. */
function thumbnail(video: HTMLVideoElement): Uint8ClampedArray | undefined {
  const canvas = document.createElement("canvas");
  canvas.width = 64;
  canvas.height = 40;
  const context = canvas.getContext("2d", { willReadFrequently: true });
  context?.drawImage(video, 0, 0, 64, 40);
  return context?.getImageData(0, 0, 64, 40).data;
}

/**
 * How far apart two frames are where they differ most (the top twentieth).
 * A card video is mostly dark, so an average would hide a light that jumps.
 */
function furthestApart(one: Uint8ClampedArray, two: Uint8ClampedArray) {
  const apart = Array.from(one, (value, at) => Math.abs(value - two[at]!))
    .sort((a, b) => b - a)
    .slice(0, Math.ceil(one.length / 20));
  return apart.reduce((sum, value) => sum + value, 0) / apart.length;
}

/**
 * The opening frame of a finished card video (a PNG, so Duna can measure how
 * bright it is), and whether its end meets its start closely enough to loop.
 */
const openingFrame = (file: File) =>
  withVideo(file, async (video, seek) => {
    await seek(0);
    const poster = await frameOf(video, "image/png");
    const first = thumbnail(video);
    await seek(Math.max(0, video.duration - 0.05));
    const last = thumbnail(video);
    const apart = first && last ? furthestApart(first, last) : 0;
    return { poster, loops: apart <= LOOP_TOLERANCE };
  });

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
 * logo always; its own images or a short video and its own idea if it
 * likes), Generate, the queue, and each result as a real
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
  const [prompt, setPrompt] = useState("");
  const [chosen, setChosen] = useState<readonly string[]>([]);
  const [playing, setPlaying] = useState<string | null>(null);
  const [problem, setProblem] = useState<{
    text: string;
    reference?: string;
  }>();
  const [uploadNote, setUploadNote] = useState<string>();
  const videoPicker = useRef<HTMLInputElement>(null);
  const [videoNote, setVideoNote] = useState<string>();
  const [videoProblem, setVideoProblem] = useState<string>();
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

  /** Puts a file in the club's own brand folder and answers its address. */
  const store = async (item: File, onProgress: (percentage: number) => void) =>
    (
      await upload(createBrandMediaPath(organizationId, item.type), item, {
        access: "public",
        clientPayload: JSON.stringify({
          organizationId,
          fileName: item.name,
          contentType: item.type,
          size: item.size,
          purpose: "brand",
        }),
        contentType: item.type,
        handleUploadUrl: "/api/media/upload",
        onUploadProgress: ({ percentage }) => onProgress(percentage),
      })
    ).url;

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
      const progress = (percentage: number) =>
        setUploadNote(`Uploading… ${Math.round(percentage)}%`);
      const frameUrl = video
        ? await store(
            await optimizeImageUpload(await videoFrame(file)),
            progress,
          )
        : undefined;
      const url = await store(
        image ? await optimizeImageUpload(file) : file,
        progress,
      );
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

  const addVideo = useAction<[File], { loops: boolean; bytes: number }>(
    async ({ idempotencyKey }, file) => {
      const plain = (userMessage: string) =>
        Object.assign(new Error("video"), { userMessage });
      if (file.type !== "video/mp4") throw plain("Use an MP4 video.");
      if (file.size > OWN_VIDEO_MAX_BYTES)
        throw plain("Videos must be under 12 MB.");
      setVideoNote("Checking your video…");
      const { poster, loops } = await openingFrame(file).catch(() => {
        throw plain("This browser couldn't read that video. Use an H.264 MP4.");
      });
      const posterUrl = await store(poster, () => undefined);
      const url = await store(file, (percentage) =>
        setVideoNote(`Uploading… ${Math.round(percentage)}%`),
      );
      const added = unwrap(
        await addCardVideoAction({ url, posterUrl, idempotencyKey }),
      );
      setView((current) => ({
        ...current,
        results: [
          added,
          ...current.results.filter((item) => item.id !== added.id),
        ],
      }));
      setPlaying(added.id);
      return { loops, bytes: file.size };
    },
    {
      messages: { success: "Added. Publish it when you're ready." },
      onSuccess: ({ loops, bytes }) => {
        setVideoProblem(undefined);
        setVideoNote(
          [
            loops
              ? undefined
              : "The last frame doesn't match the first, so it may jump each time it starts again.",
            bytes > CARD_LOOP_CELLULAR_CAP_BYTES
              ? "It's over 1.5 MB, so on mobile data members see a still picture until they're on Wi-Fi."
              : undefined,
          ]
            .filter(Boolean)
            .join(" ") || undefined,
        );
      },
      onError: (error) => {
        setVideoNote(undefined);
        const known = error as { userMessage?: string; reference?: string };
        setVideoProblem(
          `${known.userMessage ?? "The upload didn't finish. Try again."}${known.reference ? ` Reference ${known.reference}.` : ""}`,
        );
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
          : result.uploaded
            ? "It is removed from your list. You can add the video again."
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
        members&apos; cards. Duna draws it from your club&apos;s own world: your
        name, logo, place and colours. It stays abstract, slow and easy to read
        over.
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
              {Object.keys(studio.logo.logos).length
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
                      {picture ? <img alt="" src={picture} /> : null}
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

        <Field
          hint={`A pattern, a material or a light that is yours. Leave it empty and Duna finds one. ${prompt.length} of ${view.limits.promptMaxLength}.`}
          label="Describe the idea"
          optional
        >
          <Textarea
            disabled={!canEdit}
            maxLength={view.limits.promptMaxLength}
            onChange={(event) => {
              setPrompt(event.currentTarget.value);
              if (problem) setProblem(undefined);
            }}
            placeholder="A honeycomb wall, its cells lighting up gold and fading"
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

        {canEdit && !studio.demo && studio.storageConfigured ? (
          <div className="brand-studio__block">
            <span className="setup-brand__label" id={`${id}-video`}>
              Already have a finished video?
            </span>
            <span className="brand-studio__upload">
              <input
                accept="video/mp4"
                aria-label="Finished card video"
                className="td-sr"
                onChange={(event) => {
                  const file = event.currentTarget.files?.[0];
                  event.currentTarget.value = "";
                  setVideoProblem(undefined);
                  if (file) void addVideo.run(file);
                }}
                ref={videoPicker}
                type="file"
              />
              <Button
                aria-describedby={`${id}-video`}
                loading={addVideo.pending}
                onClick={() => videoPicker.current?.click()}
                size="sm"
                type="button"
                variant="secondary"
              >
                Add a finished video
              </Button>
              <span aria-live="polite" className="setup-quiet">
                {videoNote ??
                  "A wide MP4 that loops, 3 to 30 seconds and up to 12 MB. Under 1.5 MB it also plays on mobile data. It's played without sound and doesn't use your allowance."}
              </span>
            </span>
            {videoProblem ? (
              <p className="setup-editor__error" role="alert">
                {videoProblem}
              </p>
            ) : null}
          </div>
        ) : null}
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
                {result.uploaded ? "Your own video." : null}
                {result.idea ??
                  (inFlight(result) ? "Duna is finding your idea." : "")}
                {result.prompt ? ` You asked for “${result.prompt}”.` : ""}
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
