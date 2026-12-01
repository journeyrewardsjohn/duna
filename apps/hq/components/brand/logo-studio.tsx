"use client";

import type { BrandAsset, BrandLogoVersion } from "@duna/api";
import {
  Button,
  ClubLockup,
  ClubMark,
  MembershipCard,
  Notice,
  Segmented,
  Tideline,
  useAction,
  useLeaveGuard,
} from "@duna/ui/tideline";
import { report } from "@duna/observability";
import { useRouter } from "next/navigation";
import {
  useCallback,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent,
  type PointerEvent,
} from "react";
import { SetupActionError } from "@/components/setup/setup-result";
import { SetupNeeded } from "@/components/shell/setup-needed";
import {
  clampCrop,
  defaultCrop,
  drawLogoShape,
  LOGO_ACCEPT,
  logoFileProblem,
  logoShapes,
  ZOOM_MAX,
  ZOOM_MIN,
  type LogoCrop,
  type LogoGround,
  type LogoShape,
} from "./logo-crop";

type Drawable = HTMLImageElement;

interface Source {
  readonly assetId: string;
  readonly image: Drawable;
  readonly improved: boolean;
  /** An SVG stays sharp at any size: there is nothing to improve. */
  readonly vector: boolean;
}

interface LogoAnswer<T> {
  readonly ok: boolean;
  readonly data?: T;
  readonly code?: string;
  readonly message?: string;
  readonly reference?: string;
}

async function send<T>(form: FormData): Promise<T> {
  const response = await fetch("/api/brand/logo", {
    method: "POST",
    body: form,
  });
  const answer = (await response
    .json()
    .catch(() => null)) as LogoAnswer<T> | null;
  if (answer?.ok && answer.data) return answer.data;
  throw new SetupActionError(
    answer?.message ?? "That didn't go through. Your logo is unchanged.",
    answer?.code ?? "failed",
    answer?.reference,
  );
}

function loadImage(src: string, crossOrigin = false): Promise<Drawable> {
  return new Promise((resolve, reject) => {
    const image = new Image();
    if (crossOrigin) image.crossOrigin = "anonymous";
    image.onload = () => resolve(image);
    image.onerror = () => reject(new Error("The image could not be shown."));
    image.src = src;
  });
}

function render(
  source: Source,
  shape: LogoShape,
  crop: LogoCrop,
  ground: LogoGround,
  scale: number,
): HTMLCanvasElement {
  const { width, height } = logoShapes[shape];
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(width * scale);
  canvas.height = Math.round(height * scale);
  const context = canvas.getContext("2d");
  if (context) {
    context.scale(scale, scale);
    const natural = {
      width: source.image.naturalWidth || source.image.width || 1,
      height: source.image.naturalHeight || source.image.height || 1,
    };
    drawLogoShape(
      context,
      source.image,
      natural,
      { width, height },
      crop,
      ground,
    );
  }
  return canvas;
}

const toBlob = (canvas: HTMLCanvasElement) =>
  new Promise<Blob>((resolve, reject) =>
    canvas.toBlob(
      (blob) =>
        blob ? resolve(blob) : reject(new Error("The crop could not be made.")),
      "image/png",
    ),
  );

const groundOptions = [
  { value: "transparent", label: "Clear" },
  { value: "light", label: "Light" },
  { value: "dark", label: "Dark" },
];

/** One shape of the logo: drag to place it, a slider for its size, its ground. */
function ShapeCrop({
  shape,
  source,
  crop,
  ground,
  onCrop,
  onGround,
}: {
  readonly shape: LogoShape;
  readonly source: Source;
  readonly crop: LogoCrop;
  readonly ground: LogoGround;
  readonly onCrop: (crop: LogoCrop) => void;
  readonly onGround: (ground: LogoGround) => void;
}) {
  const id = useId();
  const canvas = useRef<HTMLCanvasElement>(null);
  const drag = useRef<{ x: number; y: number; crop: LogoCrop } | null>(null);
  const { label, hint, width, height } = logoShapes[shape];

  useEffect(() => {
    const target = canvas.current;
    const context = target?.getContext("2d");
    if (!target || !context) return;
    const drawn = render(source, shape, crop, ground, target.width / width);
    context.clearRect(0, 0, target.width, target.height);
    context.drawImage(drawn, 0, 0);
  }, [crop, ground, shape, source, width]);

  const move = (event: PointerEvent<HTMLCanvasElement>) => {
    const start = drag.current;
    const box = canvas.current?.getBoundingClientRect();
    if (!start || !box?.width) return;
    onCrop(
      clampCrop({
        ...start.crop,
        x: start.crop.x + (event.clientX - start.x) / box.width,
        y: start.crop.y + (event.clientY - start.y) / box.height,
      }),
    );
  };
  const keys = (event: KeyboardEvent<HTMLCanvasElement>) => {
    const step = event.shiftKey ? 0.05 : 0.01;
    const by: Record<string, Partial<LogoCrop>> = {
      ArrowLeft: { x: crop.x - step },
      ArrowRight: { x: crop.x + step },
      ArrowUp: { y: crop.y - step },
      ArrowDown: { y: crop.y + step },
      "+": { zoom: crop.zoom + 0.05 },
      "=": { zoom: crop.zoom + 0.05 },
      "-": { zoom: crop.zoom - 0.05 },
    };
    const change = by[event.key];
    if (!change) return;
    event.preventDefault();
    onCrop(clampCrop({ ...crop, ...change }));
  };

  return (
    <fieldset className="brand-crop" data-shape={shape}>
      <legend className="brand-crop__title">{label}</legend>
      <p className="setup-quiet" id={`${id}-hint`}>
        {hint}
      </p>
      <canvas
        aria-describedby={`${id}-hint`}
        aria-label={`${label}. Drag or use the arrow keys to move your logo.`}
        className="brand-crop__canvas"
        data-ground={ground}
        height={Math.round(height / 2)}
        onKeyDown={keys}
        onPointerCancel={() => (drag.current = null)}
        onPointerDown={(event) => {
          event.currentTarget.setPointerCapture(event.pointerId);
          drag.current = { x: event.clientX, y: event.clientY, crop };
        }}
        onPointerMove={move}
        onPointerUp={() => (drag.current = null)}
        ref={canvas}
        role="img"
        tabIndex={0}
        width={Math.round(width / 2)}
      />
      <div className="brand-crop__controls">
        <label className="brand-crop__size" htmlFor={`${id}-size`}>
          <span className="setup-brand__label">Size</span>
          <input
            id={`${id}-size`}
            max={ZOOM_MAX}
            min={ZOOM_MIN}
            onChange={(event) =>
              onCrop(
                clampCrop({ ...crop, zoom: Number(event.currentTarget.value) }),
              )
            }
            step={0.01}
            type="range"
            value={crop.zoom}
          />
          <output className="brand-crop__value" htmlFor={`${id}-size`}>
            {Math.round(crop.zoom * 100)}%
          </output>
        </label>
        <div className="brand-crop__ground">
          <span className="setup-brand__label" id={`${id}-ground`}>
            Background
          </span>
          <Segmented
            aria-labelledby={`${id}-ground`}
            onValueChange={(next) => {
              if (next === "transparent" || next === "light" || next === "dark")
                onGround(next);
            }}
            options={groundOptions}
            value={ground}
          />
        </div>
        <Button
          disabled={crop.zoom === 1 && crop.x === 0 && crop.y === 0}
          onClick={() => onCrop(defaultCrop)}
          size="sm"
          type="button"
          variant="ghost"
        >
          Centre it
        </Button>
      </div>
    </fieldset>
  );
}

export interface LogoStudioProps {
  readonly clubName: string;
  readonly color: string | null;
  readonly membershipName?: string | null;
  readonly canEdit: boolean;
  readonly storageConfigured: boolean;
  readonly improveAvailable: boolean;
  readonly demo: boolean;
  readonly version: BrandLogoVersion | null;
  readonly source: BrandAsset | null;
  readonly original: BrandAsset | null;
}

/**
 * The club's logo: upload it, crop and pad it into the two shapes Duna
 * uses, choose each shape's background, and see it on the real surfaces
 * before saving. "Improve it" offers a cleaner copy beside the original to
 * accept or reject; the original is always kept. Duna makes every size on
 * the server when the logo is saved.
 */
export function LogoStudio(props: LogoStudioProps) {
  const router = useRouter();
  const picker = useRef<HTMLInputElement>(null);
  const [source, setSource] = useState<Source | null>(null);
  const [originalSource, setOriginalSource] = useState<Source | null>(null);
  const [crops, setCrops] = useState({
    square: defaultCrop,
    wide: defaultCrop,
  });
  const [grounds, setGrounds] = useState<Record<LogoShape, LogoGround>>({
    square: props.version?.squareGround ?? "transparent",
    wide: props.version?.wideGround ?? "transparent",
  });
  const [saved, setSaved] = useState(props.version);
  const [dirty, setDirty] = useState(false);
  const [problem, setProblem] = useState<{
    text: string;
    reference?: string;
  }>();
  const [compare, setCompare] = useState<{
    readonly asset: BrandAsset;
    readonly image: Drawable;
  } | null>(null);
  useLeaveGuard(dirty);

  const fail = useCallback((error: unknown, fallback: string) => {
    const known = error as { userMessage?: string; reference?: string };
    setProblem({
      text: known.userMessage ?? fallback,
      reference: known.reference,
    });
  }, []);

  const upload = useAction<[File], Source>(
    async (_context, file) => {
      const form = new FormData();
      form.set("intent", "original");
      form.set("file", file);
      const stored = await send<{ asset: BrandAsset; svg?: string }>(form);
      const vector = Boolean(stored.svg);
      const address = stored.svg
        ? URL.createObjectURL(new Blob([stored.svg], { type: "image/svg+xml" }))
        : URL.createObjectURL(file);
      return {
        assetId: stored.asset.id,
        image: await loadImage(address),
        improved: false,
        vector,
      } satisfies Source;
    },
    {
      messages: { success: "Logo uploaded. Crop it, then save." },
      onSuccess: (next) => {
        setSource(next);
        setOriginalSource(next);
        setCrops({ square: defaultCrop, wide: defaultCrop });
        setCompare(null);
        setDirty(true);
        setProblem(undefined);
      },
      onError: (error) => fail(error, "The upload didn't finish. Try again."),
      report,
    },
  );

  const choose = (file: File | undefined) => {
    if (!file) return;
    const found = logoFileProblem(file);
    if (found) setProblem({ text: found });
    else void upload.run(file);
  };

  // Crop the logo that is already saved, when the browser may read it.
  const recrop = useAction(
    async () => {
      const asset = props.source;
      if (!asset) throw new Error("No logo to crop.");
      return {
        assetId: asset.id,
        image: await loadImage(asset.url, !asset.url.startsWith("data:")),
        improved: asset.kind === "logo-improved",
        vector: asset.contentType === "image/svg+xml",
      } satisfies Source;
    },
    {
      onSuccess: (next) => {
        setSource(next);
        setProblem(undefined);
      },
      onError: () =>
        setProblem({ text: "Upload your logo again to change its crop." }),
    },
  );

  const improve = useAction(
    async () => {
      if (!source) throw new Error("No logo to improve.");
      const form = new FormData();
      form.set("intent", "improve");
      form.set("assetId", source.assetId);
      const { asset } = await send<{ asset: BrandAsset }>(form);
      return { asset, image: await loadImage(asset.url, true) };
    },
    {
      onSuccess: (next) => {
        setCompare(next);
        setProblem(undefined);
      },
      onError: (error) =>
        fail(
          error,
          "That didn't produce a usable image. Your logo is unchanged.",
        ),
      report,
    },
  );

  const save = useAction(
    async () => {
      if (!source) throw new Error("No logo to save.");
      const [square, wide] = await Promise.all([
        toBlob(render(source, "square", crops.square, grounds.square, 1)),
        toBlob(render(source, "wide", crops.wide, grounds.wide, 1)),
      ]);
      const form = new FormData();
      form.set("intent", "save");
      form.set("sourceAssetId", source.assetId);
      form.set(
        "square",
        new File([square], "square.png", { type: "image/png" }),
      );
      form.set("wide", new File([wide], "wide.png", { type: "image/png" }));
      form.set("squareGround", grounds.square);
      form.set("wideGround", grounds.wide);
      return (await send<{ version: BrandLogoVersion }>(form)).version;
    },
    {
      messages: { success: "Logo saved" },
      onSuccess: (version) => {
        setSaved(version);
        setDirty(false);
        setSource(null);
        setCompare(null);
        setProblem(undefined);
        router.refresh();
      },
      onError: (error) =>
        fail(error, "That didn't go through. Your logo is unchanged."),
      report,
    },
  );

  // What the surfaces show: the live crop while editing, the saved sizes after.
  const live = useMemo(() => {
    if (!source) return null;
    return {
      square: render(
        source,
        "square",
        crops.square,
        grounds.square,
        0.25,
      ).toDataURL(),
      wide: render(source, "wide", crops.wide, grounds.wide, 0.5).toDataURL(),
    };
  }, [crops, grounds, source]);
  const shown = live ?? {
    square: saved?.sizes.square["256"] ?? null,
    wide: saved?.sizes.wide["800"] ?? null,
  };
  const onColour = grounds.square === "transparent";
  const club = {
    name: props.clubName,
    color: props.color,
    logo: onColour ? shown.square : null,
    tile: onColour ? null : shown.square,
    source: shown.square
      ? onColour
        ? ("logo" as const)
        : ("tile" as const)
      : ("monogram" as const),
  };

  const change = (shape: LogoShape) => (crop: LogoCrop) => {
    setCrops((current) => ({ ...current, [shape]: crop }));
    setDirty(true);
  };
  const reground = (shape: LogoShape) => (ground: LogoGround) => {
    setGrounds((current) => ({ ...current, [shape]: ground }));
    setDirty(true);
  };

  const surfaces = (
    <div
      aria-label="How your logo looks"
      className="brand-surfaces"
      role="group"
    >
      <Tideline className="brand-surface" ground theme="light" zone="hq">
        <span className="setup-brand__tile-label">Duna HQ, top bar</span>
        <span className="brand-surface__bar">
          <ClubMark {...club} decorative size="sm" />
          <span className="brand-surface__name">{props.clubName}</span>
        </span>
      </Tideline>
      <Tideline className="brand-surface" ground theme="light" zone="hq">
        <span className="setup-brand__tile-label">Club page</span>
        <ClubLockup {...club} location={undefined} size="lg" />
      </Tideline>
      <Tideline
        className="brand-surface brand-surface--card"
        ground
        theme="light"
        zone="hq"
      >
        <span className="setup-brand__tile-label">Membership card</span>
        <MembershipCard
          club={club}
          kind="member"
          member="Member name"
          motion="still"
          plan={props.membershipName || "Membership"}
          status="active"
        />
      </Tideline>
      <Tideline className="brand-surface" ground theme="light" zone="hq">
        <span className="setup-brand__tile-label">On a light ground</span>
        <ClubMark {...club} size="xl" />
        {shown.wide ? (
          // eslint-disable-next-line @next/next/no-img-element -- a club's own logo, any host, already sized
          <img
            alt={`${props.clubName} wordmark`}
            className="brand-surface__wide"
            src={shown.wide}
          />
        ) : null}
      </Tideline>
      <Tideline className="brand-surface" ground theme="dark" zone="hq">
        <span className="setup-brand__tile-label">On a dark ground</span>
        <ClubMark {...club} size="xl" />
        {shown.wide ? (
          // eslint-disable-next-line @next/next/no-img-element -- a club's own logo, any host, already sized
          <img
            alt={`${props.clubName} wordmark`}
            className="brand-surface__wide"
            src={shown.wide}
          />
        ) : null}
      </Tideline>
    </div>
  );

  if (!props.storageConfigured) {
    return (
      <SetupNeeded feature="Logo upload" needs="Duna Hosting's file storage" />
    );
  }

  return (
    <div className="brand-logo" data-editing={source ? "" : undefined}>
      <p className="setup-section-lead">
        Upload your logo once. Duna crops it into a square mark and a wide
        wordmark, makes every size it needs, and uses them in the app, on your
        club page and on members&apos; cards.
      </p>
      {props.canEdit ? (
        <div className="brand-logo__actions">
          <input
            accept={LOGO_ACCEPT}
            aria-label="Logo file"
            className="td-sr"
            onChange={(event) => {
              choose(event.currentTarget.files?.[0]);
              event.currentTarget.value = "";
            }}
            ref={picker}
            type="file"
          />
          <Button
            loading={upload.pending}
            onClick={() => picker.current?.click()}
            type="button"
            variant="secondary"
          >
            {saved || source ? "Upload a different logo" : "Upload a logo"}
          </Button>
          {saved && !source && props.source ? (
            <Button
              loading={recrop.pending}
              onClick={() => void recrop.run()}
              type="button"
              variant="ghost"
            >
              Change the crop
            </Button>
          ) : null}
          <span className="setup-quiet">
            PNG, JPG, SVG or WebP, up to 4 MB. A clear background works best.
          </span>
        </div>
      ) : (
        <p className="setup-quiet">
          Only an owner or admin of {props.clubName} can change the logo.
        </p>
      )}
      {problem ? (
        <p className="setup-editor__error" role="alert">
          {problem.text}
          {problem.reference ? ` Reference ${problem.reference}.` : ""}
        </p>
      ) : null}

      {source ? (
        <>
          <div className="brand-logo__crops">
            <ShapeCrop
              crop={crops.square}
              ground={grounds.square}
              onCrop={change("square")}
              onGround={reground("square")}
              shape="square"
              source={source}
            />
            <ShapeCrop
              crop={crops.wide}
              ground={grounds.wide}
              onCrop={change("wide")}
              onGround={reground("wide")}
              shape="wide"
              source={source}
            />
          </div>
          {compare ? (
            <div
              className="brand-compare"
              role="group"
              aria-label="Improved logo"
            >
              <figure className="brand-compare__side">
                {/* eslint-disable-next-line @next/next/no-img-element -- a local preview */}
                <img alt="Your logo as uploaded" src={source.image.src} />
                <figcaption>Before</figcaption>
              </figure>
              <figure className="brand-compare__side">
                {/* eslint-disable-next-line @next/next/no-img-element -- a local preview */}
                <img alt="The improved logo" src={compare.image.src} />
                <figcaption>After</figcaption>
              </figure>
              <div className="brand-compare__choice">
                <p className="setup-quiet">
                  Check the letters and shapes closely. Your original is kept
                  either way.
                </p>
                <Button
                  onClick={() => {
                    setSource({
                      assetId: compare.asset.id,
                      image: compare.image,
                      improved: true,
                      vector: false,
                    });
                    setCompare(null);
                    setDirty(true);
                  }}
                  type="button"
                  variant="secondary"
                >
                  Use the improved logo
                </Button>
                <Button
                  onClick={() => setCompare(null)}
                  type="button"
                  variant="ghost"
                >
                  Keep my original
                </Button>
              </div>
            </div>
          ) : null}
          <div className="brand-logo__bar">
            <span aria-live="polite" className="setup-quiet">
              {dirty ? "Your logo isn't saved yet." : "Saved."}
            </span>
            {props.improveAvailable &&
            !props.demo &&
            !source.vector &&
            !source.improved &&
            !compare ? (
              <Button
                loading={improve.pending}
                onClick={() => void improve.run()}
                type="button"
                variant="ghost"
              >
                Improve it
              </Button>
            ) : null}
            {source.improved && originalSource ? (
              <Button
                onClick={() => {
                  setSource(originalSource);
                  setDirty(true);
                }}
                type="button"
                variant="ghost"
              >
                Use my original again
              </Button>
            ) : null}
            <Button
              loading={save.pending}
              onClick={() => void save.run()}
              type="button"
              variant="secondary"
            >
              Save logo
            </Button>
          </div>
          {improve.pending ? (
            <Notice tone="info">
              Making a cleaner copy to compare. This can take a minute or two;
              nothing changes until you choose.
            </Notice>
          ) : null}
        </>
      ) : null}

      {shown.square ? (
        surfaces
      ) : (
        <p className="setup-quiet">
          No logo yet. Until you add one, your club shows its initials on your
          colour.
        </p>
      )}
    </div>
  );
}
