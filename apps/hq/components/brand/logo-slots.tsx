"use client";

import type { BrandAsset } from "@duna/api";
import {
  CLUB_LOGO_SLOTS,
  logoLegibility,
  logoTone,
  partsOfSlot,
  resolveClubLogo,
  slotFallbackNote,
  type ClubLogoEntry,
  type ClubLogoSlot,
  type ClubLogoTone,
  type LogoLegibility,
} from "@duna/tideline-core";
import { Button, Segmented, useAction } from "@duna/ui/tideline";
import { report } from "@duna/observability";
import {
  useEffect,
  useId,
  useRef,
  useState,
  type KeyboardEvent,
  type PointerEvent,
} from "react";
import { SetupActionError } from "@/components/setup/setup-result";
import {
  clampCrop,
  defaultCrop,
  draftLogoSet,
  drawLogoShape,
  isUntouched,
  LOGO_ACCEPT,
  logoFileProblem,
  logoShapes,
  rescueGround,
  slotLabels,
  ZOOM_MAX,
  ZOOM_MIN,
  type LogoCrop,
  type LogoGround,
  type LogoShape,
} from "./logo-crop";

/** An uploaded logo the browser can draw. */
export interface LogoSource {
  readonly assetId: string;
  readonly image: HTMLImageElement;
  readonly size: { readonly width: number; readonly height: number };
  /** An SVG: used as it came, it stays a vector where a surface can draw one. */
  readonly vector: boolean;
  readonly improved?: boolean;
}

export type SlotDraft =
  | {
      readonly kind: "saved";
      readonly entry: ClubLogoEntry;
      /** Null for a logo from the club's earlier brand settings. */
      readonly assetId: string | null;
    }
  | {
      readonly kind: "new";
      readonly source: LogoSource;
      readonly crop: LogoCrop;
      readonly backing: LogoGround;
      readonly url: string;
      /** Light, dark or mixed: the same measure the server stores on save. */
      readonly tone: ClubLogoTone;
    };

export type SlotDrafts = Partial<Record<ClubLogoSlot, SlotDraft>>;

interface LogoAnswer<T> {
  readonly ok: boolean;
  readonly data?: T;
  readonly code?: string;
  readonly message?: string;
  readonly reference?: string;
}

/** One call to the logo route; throws the plain message it answered with. */
export async function sendLogo<T>(form: FormData): Promise<T> {
  const response = await fetch("/api/brand/logo", {
    method: "POST",
    body: form,
  });
  const answer = (await response
    .json()
    .catch(() => null)) as LogoAnswer<T> | null;
  if (answer?.ok && answer.data) return answer.data;
  throw new SetupActionError(
    answer?.message ?? "That didn't go through. Your logos are unchanged.",
    answer?.code ?? "failed",
    answer?.reference,
  );
}

function loadImage(
  src: string,
  crossOrigin = false,
): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const image = new Image();
    if (crossOrigin) image.crossOrigin = "anonymous";
    image.onload = () => resolve(image);
    image.onerror = () => reject(new Error("The image could not be shown."));
    image.src = src;
  });
}

export function renderSlot(
  source: LogoSource,
  shape: LogoShape,
  crop: LogoCrop,
  backing: LogoGround,
  scale: number,
): HTMLCanvasElement {
  const { width, height } = logoShapes[shape];
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(width * scale);
  canvas.height = Math.round(height * scale);
  const context = canvas.getContext("2d", { willReadFrequently: true });
  if (context) {
    context.scale(scale, scale);
    drawLogoShape(
      context,
      source.image,
      source.size,
      { width, height },
      crop,
      backing,
    );
  }
  return canvas;
}

const previewScale = (shape: LogoShape) => (shape === "square" ? 0.25 : 0.5);

/** A new draft for a slot from a source, placed to fit. */
export function placeLogo(
  slot: ClubLogoSlot,
  source: LogoSource,
  backing: LogoGround = "transparent",
  crop: LogoCrop = defaultCrop,
): Extract<SlotDraft, { kind: "new" }> {
  const { shape } = partsOfSlot(slot);
  const clear = renderSlot(source, shape, crop, "transparent", 0.1);
  const pixels = clear
    .getContext("2d")
    ?.getImageData(0, 0, clear.width, clear.height);
  return {
    kind: "new",
    source,
    crop,
    backing,
    tone: pixels ? logoTone(pixels) : "mixed",
    url: renderSlot(
      source,
      shape,
      crop,
      backing,
      previewScale(shape),
    ).toDataURL(),
  };
}

/** A new slot keeps its SVG as a vector when nothing was changed about it. */
export const usesVector = (draft: Extract<SlotDraft, { kind: "new" }>) =>
  draft.source.vector &&
  draft.backing === "transparent" &&
  isUntouched(draft.crop);

/** The logo's own pixels (no ground), when the browser may read them. */
async function clearPixels(
  draft: SlotDraft,
  shape: LogoShape,
): Promise<ImageData | null> {
  try {
    if (draft.kind === "new") {
      const canvas = renderSlot(
        draft.source,
        shape,
        draft.crop,
        "transparent",
        0.1,
      );
      return (
        canvas
          .getContext("2d")
          ?.getImageData(0, 0, canvas.width, canvas.height) ?? null
      );
    }
    // A saved logo on its own ground cannot be told apart from that ground.
    if (draft.entry.backing !== "transparent") return null;
    const image = await loadImage(
      draft.entry.url,
      !draft.entry.url.startsWith("data:"),
    );
    const canvas = document.createElement("canvas");
    canvas.width = 96;
    canvas.height = Math.max(
      1,
      Math.round((96 * image.naturalHeight) / image.naturalWidth),
    );
    const context = canvas.getContext("2d", { willReadFrequently: true });
    context?.drawImage(image, 0, 0, canvas.width, canvas.height);
    return context?.getImageData(0, 0, canvas.width, canvas.height) ?? null;
  } catch {
    return null;
  }
}

const backingOf = (draft: SlotDraft) =>
  draft.kind === "new" ? draft.backing : draft.entry.backing;

const groundOptions = [
  { value: "transparent", label: "None" },
  { value: "light", label: "Light" },
  { value: "dark", label: "Dark" },
];

function SlotCard({
  slot,
  drafts,
  assets,
  canEdit,
  improveAvailable,
  onDraft,
  onProblem,
}: {
  readonly slot: ClubLogoSlot;
  readonly drafts: SlotDrafts;
  readonly assets: readonly BrandAsset[];
  readonly canEdit: boolean;
  readonly improveAvailable: boolean;
  readonly onDraft: (slot: ClubLogoSlot, draft: SlotDraft | undefined) => void;
  readonly onProblem: (problem?: { text: string; reference?: string }) => void;
}) {
  const id = useId();
  const picker = useRef<HTMLInputElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const drag = useRef<{ x: number; y: number; crop: LogoCrop } | null>(null);
  const { shape, ground } = partsOfSlot(slot);
  const own = drafts[slot];
  const set = draftLogoSet(drafts);
  const resolved = resolveClubLogo(set, { shape, ground });
  const shown = resolved ? drafts[resolved.from] : undefined;
  const [adjusting, setAdjusting] = useState(false);
  const [legibility, setLegibility] = useState<LogoLegibility | null>(null);
  const [compare, setCompare] = useState<LogoSource | null>(null);
  const label = slotLabels[slot];
  const editing = adjusting && own?.kind === "new";

  // Can the logo shown here be seen on this ground (or on its own backing)?
  useEffect(() => {
    let live = true;
    if (!shown) {
      setLegibility(null);
      return;
    }
    const backing = backingOf(shown);
    void clearPixels(shown, partsOfSlot(resolved!.from).shape).then(
      (pixels) => {
        if (!live) return;
        setLegibility(
          pixels
            ? logoLegibility(
                pixels,
                backing === "transparent" ? ground : backing,
              )
            : null,
        );
      },
    );
    return () => {
      live = false;
    };
    // The draft object changes whenever what is shown changes.
  }, [shown, ground]);

  useEffect(() => {
    const target = canvas.current;
    const context = target?.getContext("2d");
    if (!target || !context || own?.kind !== "new") return;
    const drawn = renderSlot(
      own.source,
      shape,
      own.crop,
      own.backing,
      target.width / logoShapes[shape].width,
    );
    context.clearRect(0, 0, target.width, target.height);
    context.drawImage(drawn, 0, 0);
  }, [own, shape, editing]);

  const fail = (error: unknown, fallback: string) => {
    const known = error as { userMessage?: string; reference?: string };
    onProblem({
      text: known.userMessage ?? fallback,
      reference: known.reference,
    });
  };

  const upload = useAction<[File], LogoSource>(
    async (_context, file) => {
      const form = new FormData();
      form.set("intent", "original");
      form.set("file", file);
      const stored = await sendLogo<{ asset: BrandAsset; svg?: string }>(form);
      const image = await loadImage(
        stored.svg
          ? URL.createObjectURL(
              new Blob([stored.svg], { type: "image/svg+xml" }),
            )
          : URL.createObjectURL(file),
      );
      return {
        assetId: stored.asset.id,
        image,
        size: {
          width: stored.asset.width ?? (image.naturalWidth || 1),
          height: stored.asset.height ?? (image.naturalHeight || 1),
        },
        vector: Boolean(stored.svg),
      };
    },
    {
      onSuccess: (source) => {
        onDraft(slot, placeLogo(slot, source));
        setCompare(null);
        onProblem(undefined);
      },
      onError: (error) => fail(error, "The upload didn't finish. Try again."),
      report,
    },
  );

  /** The upload behind a draft, loaded for placing (a saved one comes from storage). */
  const sourceOf = async (draft: SlotDraft): Promise<LogoSource> => {
    if (draft.kind === "new") return draft.source;
    const asset = assets.find((item) => item.id === draft.assetId);
    if (!asset) throw new Error("no upload");
    const image = await loadImage(asset.url, !asset.url.startsWith("data:"));
    return {
      assetId: asset.id,
      image,
      size: {
        width: asset.width ?? (image.naturalWidth || 1),
        height: asset.height ?? (image.naturalHeight || 1),
      },
      vector: asset.contentType === "image/svg+xml",
      improved: asset.kind === "logo-improved",
    };
  };

  /** Makes this slot its own from the logo it shows, with a ground or to adjust. */
  const adopt = useAction<[LogoGround | undefined], SlotDraft>(
    async (_context, backing) => {
      if (!shown) throw new Error("nothing to use");
      return placeLogo(
        slot,
        await sourceOf(shown),
        backing ?? backingOf(shown),
        shown.kind === "new" && own === shown ? shown.crop : defaultCrop,
      );
    },
    {
      onSuccess: (draft) => {
        onDraft(slot, draft);
        onProblem(undefined);
      },
      onError: () =>
        onProblem({ text: `Upload a logo for "${label}" to change it here.` }),
    },
  );

  const improve = useAction<[], LogoSource>(
    async () => {
      if (own?.kind !== "new") throw new Error("nothing to improve");
      const form = new FormData();
      form.set("intent", "improve");
      form.set("assetId", own.source.assetId);
      const { asset } = await sendLogo<{ asset: BrandAsset }>(form);
      const image = await loadImage(asset.url, true);
      return {
        assetId: asset.id,
        image,
        size: {
          width: image.naturalWidth || 1,
          height: image.naturalHeight || 1,
        },
        vector: false,
        improved: true,
      };
    },
    {
      onSuccess: (source) => {
        setCompare(source);
        onProblem(undefined);
      },
      onError: (error) =>
        fail(
          error,
          "That didn't produce a usable image. Your logo is unchanged.",
        ),
      report,
    },
  );

  const change = (
    next: Partial<
      Pick<Extract<SlotDraft, { kind: "new" }>, "crop" | "backing">
    >,
  ) => {
    if (own?.kind !== "new") return;
    onDraft(
      slot,
      placeLogo(
        slot,
        own.source,
        next.backing ?? own.backing,
        next.crop ?? own.crop,
      ),
    );
  };
  const move = (event: PointerEvent<HTMLCanvasElement>) => {
    const start = drag.current;
    const box = canvas.current?.getBoundingClientRect();
    if (!start || !box?.width) return;
    change({
      crop: clampCrop({
        ...start.crop,
        x: start.crop.x + (event.clientX - start.x) / box.width,
        y: start.crop.y + (event.clientY - start.y) / box.height,
      }),
    });
  };
  const keys = (event: KeyboardEvent<HTMLCanvasElement>) => {
    if (own?.kind !== "new") return;
    const step = event.shiftKey ? 0.05 : 0.01;
    const by: Record<string, Partial<LogoCrop>> = {
      ArrowLeft: { x: own.crop.x - step },
      ArrowRight: { x: own.crop.x + step },
      ArrowUp: { y: own.crop.y - step },
      ArrowDown: { y: own.crop.y + step },
      "+": { zoom: own.crop.zoom + 0.05 },
      "=": { zoom: own.crop.zoom + 0.05 },
      "-": { zoom: own.crop.zoom - 0.05 },
    };
    const nudge = by[event.key];
    if (!nudge) return;
    event.preventDefault();
    change({ crop: clampCrop({ ...own.crop, ...nudge }) });
  };

  const rescue = rescueGround(ground);
  const note = own
    ? own.kind === "new"
      ? usesVector(own)
        ? "Your SVG, kept as a vector."
        : own.source.improved
          ? "The improved copy of your upload."
          : "Your upload."
      : own.assetId
        ? "Your logo."
        : "From your earlier brand settings. Saving new logos replaces it."
    : slotFallbackNote(set, slot);
  const { width, height } = logoShapes[shape];

  return (
    <section
      aria-label={label}
      className="brand-slot"
      data-ground={ground}
      data-shape={shape}
      data-state={own ? "own" : "automatic"}
    >
      <h3 className="brand-slot__title">{label}</h3>
      <div className="brand-slot__stage" data-ground={ground}>
        {editing ? (
          <canvas
            aria-label={`${label}. Drag or use the arrow keys to move your logo.`}
            className="brand-slot__canvas"
            height={Math.round(height / 2)}
            onKeyDown={keys}
            onPointerCancel={() => (drag.current = null)}
            onPointerDown={(event) => {
              if (own?.kind !== "new") return;
              event.currentTarget.setPointerCapture(event.pointerId);
              drag.current = {
                x: event.clientX,
                y: event.clientY,
                crop: own.crop,
              };
            }}
            onPointerMove={move}
            onPointerUp={() => (drag.current = null)}
            ref={canvas}
            role="img"
            tabIndex={0}
            width={Math.round(width / 2)}
          />
        ) : resolved ? (
          <img
            alt={`${label}: ${own ? "your logo" : "the logo used here"}`}
            className="brand-slot__image"
            data-borrowed={own ? undefined : ""}
            src={resolved.entry.url}
          />
        ) : (
          <span className="brand-slot__empty">No logo</span>
        )}
      </div>
      <p className="brand-slot__note" data-automatic={own ? undefined : ""}>
        {own ? null : <span className="brand-slot__auto">Automatic. </span>}
        {note}
      </p>
      {legibility?.warning ? (
        <p className="brand-slot__warning" role="status">
          {backingOf(shown!) === "transparent"
            ? legibility.warning
            : "This logo is hard to see on the ground behind it. Try the other ground."}
        </p>
      ) : null}

      {canEdit ? (
        <div className="brand-slot__actions">
          <input
            accept={LOGO_ACCEPT}
            aria-label={`Logo file for ${label}`}
            className="td-sr"
            onChange={(event) => {
              const file = event.currentTarget.files?.[0];
              event.currentTarget.value = "";
              if (!file) return;
              const found = logoFileProblem(file);
              if (found) onProblem({ text: found });
              else void upload.run(file);
            }}
            ref={picker}
            type="file"
          />
          <Button
            loading={upload.pending}
            onClick={() => picker.current?.click()}
            size="sm"
            type="button"
            variant="secondary"
          >
            {own ? "Replace" : "Upload"}
          </Button>
          {legibility?.hardToSee &&
          shown &&
          backingOf(shown) === "transparent" ? (
            <Button
              loading={adopt.pending}
              onClick={() =>
                own?.kind === "new"
                  ? change({ backing: rescue })
                  : void adopt.run(rescue)
              }
              size="sm"
              type="button"
              variant="secondary"
            >
              Put a {rescue} ground behind it
            </Button>
          ) : null}
          {own?.kind === "new" &&
          improveAvailable &&
          !own.source.vector &&
          !own.source.improved &&
          !compare ? (
            <Button
              loading={improve.pending}
              onClick={() => void improve.run()}
              size="sm"
              type="button"
              variant="ghost"
            >
              Improve it
            </Button>
          ) : null}
          {own ? (
            <Button
              aria-expanded={editing}
              loading={adopt.pending && !legibility?.hardToSee}
              onClick={() => {
                if (own.kind === "new") setAdjusting((open) => !open);
                else {
                  setAdjusting(true);
                  void adopt.run(undefined);
                }
              }}
              size="sm"
              type="button"
              variant="ghost"
            >
              {editing ? "Done adjusting" : "Adjust"}
            </Button>
          ) : null}
          {own ? (
            <Button
              onClick={() => {
                onDraft(slot, undefined);
                setAdjusting(false);
                setCompare(null);
              }}
              size="sm"
              type="button"
              variant="ghost"
            >
              Use automatic
            </Button>
          ) : null}
        </div>
      ) : null}

      {editing && own?.kind === "new" ? (
        <div className="brand-slot__adjust">
          <label className="brand-crop__size" htmlFor={`${id}-size`}>
            <span className="setup-brand__label">Size</span>
            <input
              id={`${id}-size`}
              max={ZOOM_MAX}
              min={ZOOM_MIN}
              onChange={(event) =>
                change({
                  crop: clampCrop({
                    ...own.crop,
                    zoom: Number(event.currentTarget.value),
                  }),
                })
              }
              step={0.01}
              type="range"
              value={own.crop.zoom}
            />
            <output className="brand-crop__value" htmlFor={`${id}-size`}>
              {Math.round(own.crop.zoom * 100)}%
            </output>
          </label>
          <div className="brand-crop__ground">
            <span className="setup-brand__label" id={`${id}-ground`}>
              Ground behind it
            </span>
            <Segmented
              aria-labelledby={`${id}-ground`}
              onValueChange={(next) => {
                if (
                  next === "transparent" ||
                  next === "light" ||
                  next === "dark"
                )
                  change({ backing: next });
              }}
              options={groundOptions}
              value={own.backing}
            />
          </div>
          <Button
            disabled={isUntouched(own.crop)}
            onClick={() => change({ crop: defaultCrop })}
            size="sm"
            type="button"
            variant="ghost"
          >
            Fit it again
          </Button>
        </div>
      ) : null}

      {compare && own?.kind === "new" ? (
        <div aria-label="Improved logo" className="brand-compare" role="group">
          <figure className="brand-compare__side">
            <img alt="Your logo as uploaded" src={own.source.image.src} />
            <figcaption>Before</figcaption>
          </figure>
          <figure className="brand-compare__side">
            <img alt="The improved logo" src={compare.image.src} />
            <figcaption>After</figcaption>
          </figure>
          <div className="brand-compare__choice">
            <p className="setup-quiet">
              Check the letters and shapes closely. Your original is kept either
              way.
            </p>
            <Button
              onClick={() => {
                onDraft(slot, placeLogo(slot, compare, own.backing, own.crop));
                setCompare(null);
              }}
              size="sm"
              type="button"
              variant="secondary"
            >
              Use the improved logo
            </Button>
            <Button
              onClick={() => setCompare(null)}
              size="sm"
              type="button"
              variant="ghost"
            >
              Keep my original
            </Button>
          </div>
        </div>
      ) : null}
    </section>
  );
}

/**
 * The club's four logo slots: square and horizontal, each for light and for
 * dark backgrounds. One upload is enough: an empty slot is automatic and
 * says which logo it borrows. Each slot warns when its logo is hard to see
 * and offers the fix; a logo that fits is never forced through a crop.
 */
export function LogoSlots(props: {
  readonly drafts: SlotDrafts;
  readonly assets: readonly BrandAsset[];
  readonly canEdit: boolean;
  readonly improveAvailable: boolean;
  readonly onDraft: (slot: ClubLogoSlot, draft: SlotDraft | undefined) => void;
  readonly onProblem: (problem?: { text: string; reference?: string }) => void;
}) {
  return (
    <div aria-label="Logos" className="brand-slots" role="group">
      {CLUB_LOGO_SLOTS.map((slot) => (
        <SlotCard key={slot} slot={slot} {...props} />
      ))}
    </div>
  );
}
