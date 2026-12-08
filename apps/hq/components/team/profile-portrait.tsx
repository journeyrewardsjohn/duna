"use client";

import { report } from "@duna/observability";
import {
  Avatar,
  Button,
  Dialog,
  DialogActions,
  DialogClose,
  DialogContent,
  Icon,
  useConfirm,
} from "@duna/ui/tideline";
import { useRouter } from "next/navigation";
import {
  type KeyboardEvent,
  type PointerEvent,
  useEffect,
  useRef,
  useState,
} from "react";
import {
  removeStaffPortraitAction,
  setStaffPortraitAction,
} from "@/app/(next)/(hq)/team/actions";
import { unwrap } from "../money/money-action-result";
import {
  type StaffUploadTarget,
  staffFileProblem,
  uploadStaffFile,
} from "./profile-upload";
import { firstName } from "./team-model";

/** The crop frame's side, in CSS pixels, and the saved photo's side. */
const FRAME = 280;
const OUTPUT = 1024;
const MAX_ZOOM = 3;

interface Crop {
  readonly zoom: number;
  readonly x: number;
  readonly y: number;
}

interface Picture {
  readonly url: string;
  readonly width: number;
  readonly height: number;
}

/** The image's scale at a zoom: at 1 its shorter side fills the frame. */
function scaleOf(picture: Picture, zoom: number): number {
  return (FRAME / Math.min(picture.width, picture.height)) * zoom;
}

/** Keeps the frame covered: the image never leaves a gap at an edge. */
function clamp(picture: Picture, crop: Crop): Crop {
  const scale = scaleOf(picture, crop.zoom);
  const minX = FRAME - picture.width * scale;
  const minY = FRAME - picture.height * scale;
  return {
    zoom: crop.zoom,
    x: Math.min(0, Math.max(minX, crop.x)),
    y: Math.min(0, Math.max(minY, crop.y)),
  };
}

function centred(picture: Picture): Crop {
  const scale = scaleOf(picture, 1);
  return {
    zoom: 1,
    x: (FRAME - picture.width * scale) / 2,
    y: (FRAME - picture.height * scale) / 2,
  };
}

/** Zooms about the frame's centre, so what is in the middle stays there. */
function zoomTo(picture: Picture, crop: Crop, zoom: number): Crop {
  const next = Math.min(MAX_ZOOM, Math.max(1, zoom));
  const before = scaleOf(picture, crop.zoom);
  const after = scaleOf(picture, next);
  const centreX = (FRAME / 2 - crop.x) / before;
  const centreY = (FRAME / 2 - crop.y) / before;
  return clamp(picture, {
    zoom: next,
    x: FRAME / 2 - centreX * after,
    y: FRAME / 2 - centreY * after,
  });
}

/** The square the person framed, drawn at 1024 px as WebP. */
async function cropToFile(picture: Picture, crop: Crop): Promise<File> {
  const image = new Image();
  image.src = picture.url;
  await image.decode();
  const scale = scaleOf(picture, crop.zoom);
  const canvas = document.createElement("canvas");
  canvas.width = OUTPUT;
  canvas.height = OUTPUT;
  const context = canvas.getContext("2d");
  if (!context) throw new Error("This browser can't crop images.");
  context.imageSmoothingQuality = "high";
  context.drawImage(
    image,
    -crop.x / scale,
    -crop.y / scale,
    FRAME / scale,
    FRAME / scale,
    0,
    0,
    OUTPUT,
    OUTPUT,
  );
  const blob = await new Promise<Blob | null>((resolve) =>
    canvas.toBlob(resolve, "image/webp", 0.9),
  );
  if (!blob) throw new Error("The photo couldn't be prepared.");
  return new File([blob], "profile-photo.webp", { type: "image/webp" });
}

/**
 * A member's main photo: shown large, with Upload / Change and Remove for
 * the member, an owner or a manager. A new photo is framed to a square
 * (drag to move, zoom with the slider, the arrow keys or + and -) before it
 * is saved.
 */
export function ProfilePortrait({
  name,
  url,
  canEdit,
  target,
}: {
  readonly name: string;
  readonly url?: string;
  readonly canEdit: boolean;
  readonly target: StaffUploadTarget;
}) {
  const router = useRouter();
  const confirm = useConfirm();
  const input = useRef<HTMLInputElement>(null);
  const drag = useRef<{ x: number; y: number; crop: Crop } | null>(null);
  const [picture, setPicture] = useState<Picture>();
  const [crop, setCrop] = useState<Crop>({ zoom: 1, x: 0, y: 0 });
  const [problem, setProblem] = useState<string>();
  const [status, setStatus] = useState<string>();
  const [saving, setSaving] = useState(false);
  const first = firstName(name);

  useEffect(
    () => () => {
      if (picture) URL.revokeObjectURL(picture.url);
    },
    [picture],
  );

  const choose = async (file: File | undefined) => {
    if (!file) return;
    setProblem(undefined);
    const wrong = await staffFileProblem(file, { allowVideo: false });
    if (wrong) {
      setProblem(wrong);
      return;
    }
    const objectUrl = URL.createObjectURL(file);
    try {
      const image = new Image();
      image.src = objectUrl;
      await image.decode();
      const next = {
        url: objectUrl,
        width: image.naturalWidth,
        height: image.naturalHeight,
      };
      setPicture(next);
      setCrop(centred(next));
    } catch {
      URL.revokeObjectURL(objectUrl);
      setProblem(`${file.name} couldn't be opened. Try another photo.`);
    }
  };

  const close = () => {
    setPicture(undefined);
    setStatus(undefined);
    if (input.current) input.current.value = "";
  };

  const save = async () => {
    if (!picture) return;
    setSaving(true);
    setStatus("Preparing…");
    try {
      const file = await cropToFile(picture, crop);
      const stored = await uploadStaffFile(target, file, (percentage) =>
        setStatus(`Uploading… ${Math.round(percentage)}%`),
      );
      setStatus("Saving…");
      unwrap(
        await setStaffPortraitAction({
          personId: target.personId,
          url: stored.url,
          width: OUTPUT,
          height: OUTPUT,
          altText: name,
        }),
      );
      close();
      router.refresh();
    } catch (error) {
      report(error, { event: "hq.team.portrait_failed" });
      setStatus(
        error instanceof Error && "userMessage" in error
          ? String((error as { userMessage: unknown }).userMessage)
          : "The photo wasn't saved. Nothing changed; try again.",
      );
    } finally {
      setSaving(false);
    }
  };

  const remove = () =>
    void confirm
      .run({
        tier: "confirm",
        destructive: true,
        title: `Remove ${first}'s photo?`,
        description: `Duna HQ and the club's pages show ${first}'s initials instead.`,
        affected:
          "The photo stays in the club media library, so a page already using it keeps working.",
        verb: "Remove photo",
        cancelLabel: "Keep photo",
        agentConfirm: `Removes ${name}'s profile photo`,
        perform: async () =>
          unwrap(
            await removeStaffPortraitAction({ personId: target.personId }),
          ),
        success: "Photo removed",
      })
      .then((outcome) => {
        if (outcome.status === "done") router.refresh();
      });

  const onPointerDown = (event: PointerEvent<HTMLDivElement>) => {
    event.currentTarget.setPointerCapture(event.pointerId);
    drag.current = { x: event.clientX, y: event.clientY, crop };
  };
  const onPointerMove = (event: PointerEvent<HTMLDivElement>) => {
    const start = drag.current;
    if (!start || !picture) return;
    setCrop(
      clamp(picture, {
        zoom: start.crop.zoom,
        x: start.crop.x + event.clientX - start.x,
        y: start.crop.y + event.clientY - start.y,
      }),
    );
  };
  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (!picture) return;
    const step = event.shiftKey ? 32 : 8;
    const moves: Record<string, [number, number]> = {
      ArrowLeft: [step, 0],
      ArrowRight: [-step, 0],
      ArrowUp: [0, step],
      ArrowDown: [0, -step],
    };
    const move = moves[event.key];
    if (move) {
      event.preventDefault();
      setCrop((current) =>
        clamp(picture, {
          zoom: current.zoom,
          x: current.x + move[0],
          y: current.y + move[1],
        }),
      );
    } else if (event.key === "+" || event.key === "=") {
      event.preventDefault();
      setCrop((current) => zoomTo(picture, current, current.zoom + 0.1));
    } else if (event.key === "-") {
      event.preventDefault();
      setCrop((current) => zoomTo(picture, current, current.zoom - 0.1));
    }
  };

  const scale = picture ? scaleOf(picture, crop.zoom) : 1;

  return (
    <div className="team-portrait">
      <Avatar className="team-portrait__photo" name={name} src={url} />
      {canEdit ? (
        <div className="team-portrait__actions">
          <Button
            icon={<Icon name="upload" />}
            onClick={() => input.current?.click()}
            size="sm"
            variant={url ? "secondary" : "primary"}
          >
            {url ? "Change photo" : "Add a photo"}
          </Button>
          {url ? (
            <Button onClick={remove} size="sm" variant="ghost">
              Remove
            </Button>
          ) : null}
          <input
            accept="image/jpeg,image/png,image/webp,image/avif"
            aria-label={`Choose a photo of ${first}`}
            className="td-sr"
            onChange={(event) => void choose(event.currentTarget.files?.[0])}
            ref={input}
            type="file"
          />
        </div>
      ) : null}
      {problem ? (
        <p className="team-portrait__problem" role="alert">
          {problem}
        </p>
      ) : null}

      <Dialog
        holdsInput={false}
        onOpenChange={(open) => {
          if (!open && !saving) close();
        }}
        open={Boolean(picture)}
      >
        <DialogContent
          description="Drag to move it, zoom to fill the circle. Arrow keys move it too; + and − zoom."
          title={`Frame ${first}'s photo`}
        >
          {picture ? (
            <div className="team-crop">
              <div
                aria-label="Photo position"
                aria-roledescription="crop frame"
                className="team-crop__frame"
                onKeyDown={onKeyDown}
                onPointerCancel={() => (drag.current = null)}
                onPointerDown={onPointerDown}
                onPointerMove={onPointerMove}
                onPointerUp={() => (drag.current = null)}
                role="group"
                tabIndex={0}
              >
                {/* A local preview of the chosen file; never leaves the browser until saved. */}
                <img
                  alt=""
                  className="team-crop__image"
                  draggable={false}
                  src={picture.url}
                  style={{
                    width: picture.width * scale,
                    height: picture.height * scale,
                    transform: `translate(${crop.x}px, ${crop.y}px)`,
                  }}
                />
                <span aria-hidden="true" className="team-crop__ring" />
              </div>
              <label className="team-crop__zoom">
                <span>Zoom</span>
                <input
                  max={MAX_ZOOM}
                  min={1}
                  onChange={(event) =>
                    setCrop((current) =>
                      zoomTo(
                        picture,
                        current,
                        Number(event.currentTarget.value),
                      ),
                    )
                  }
                  step={0.01}
                  type="range"
                  value={crop.zoom}
                />
              </label>
              <p aria-live="polite" className="team-quiet">
                {status ?? "Saved as a square, 1024 pixels across."}
              </p>
            </div>
          ) : null}
          <DialogActions>
            <DialogClose disabled={saving} variant="ghost">
              Cancel
            </DialogClose>
            <Button
              loading={saving}
              onClick={() => void save()}
              variant="primary"
            >
              Use this photo
            </Button>
          </DialogActions>
        </DialogContent>
      </Dialog>
      {confirm.dialog}
    </div>
  );
}
