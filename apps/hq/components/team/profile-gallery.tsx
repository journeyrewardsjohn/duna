"use client";

import type { StaffMediaKind, StaffProfileMediaItem } from "@duna/api";
import { report } from "@duna/observability";
import {
  Button,
  Checkbox,
  Chip,
  Dialog,
  DialogActions,
  DialogClose,
  DialogContent,
  EmptyState,
  errorToast,
  Field,
  Icon,
  IconButton,
  Input,
  Segmented,
  Switch,
  Textarea,
  useAction,
  useConfirm,
} from "@duna/ui/tideline";
import { useRouter } from "next/navigation";
import { type DragEvent, useEffect, useRef, useState } from "react";
import {
  addStaffMediaAction,
  removeStaffMediaAction,
  reorderStaffMediaAction,
  restoreStaffMediaAction,
  updateStaffMediaAction,
} from "@/app/(next)/(hq)/team/actions";
import { unwrap } from "../money/money-action-result";
import {
  type StaffUploadTarget,
  staffFileProblem,
  uploadStaffFile,
} from "./profile-upload";
import { firstName } from "./team-model";
import { reportFailure } from "./team-report";

const kindOptions = [
  { value: "playing", label: "Playing" },
  { value: "coaching", label: "Coaching" },
  { value: "other", label: "Other" },
] as const;

const kindLabel: Record<StaffMediaKind, string> = {
  playing: "Playing",
  coaching: "Coaching",
  other: "Other",
};

function moved<T>(list: readonly T[], from: number, to: number): T[] {
  const next = [...list];
  const [item] = next.splice(from, 1);
  if (item !== undefined) next.splice(to, 0, item);
  return next;
}

/** One photo or clip, drawn the same in the grid and the dialogs. */
function MediaPreview({
  item,
  className,
}: {
  readonly item: Pick<
    StaffProfileMediaItem,
    "url" | "mediaType" | "altText" | "caption"
  >;
  readonly className: string;
}) {
  const alt = item.altText ?? item.caption ?? "";
  return item.mediaType === "video" ? (
    <video
      aria-label={alt || "Clip"}
      className={className}
      controls
      muted
      playsInline
      preload="metadata"
      src={item.url}
    />
  ) : (
    <img alt={alt} className={className} loading="lazy" src={item.url} />
  );
}

/**
 * A member's playing and coaching gallery: photos and short clips with a
 * caption and a kind, in the order they choose (drag, or the arrows), each
 * shown on their public coach page only when they say so. Every item is also
 * in the club media library, tagged with the member.
 */
export function ProfileGallery({
  name,
  items,
  limit,
  canEdit,
  isMinor,
  target,
}: {
  readonly name: string;
  readonly items: readonly StaffProfileMediaItem[];
  readonly limit: number;
  readonly canEdit: boolean;
  readonly isMinor: boolean;
  readonly target: StaffUploadTarget;
}) {
  const router = useRouter();
  const confirm = useConfirm();
  const [order, setOrder] = useState(items);
  const [adding, setAdding] = useState(false);
  const [editing, setEditing] = useState<StaffProfileMediaItem>();
  const dragFrom = useRef<number | null>(null);
  const [dropAt, setDropAt] = useState<number | null>(null);
  const first = firstName(name);

  useEffect(() => setOrder(items), [items]);

  const saveOrder = async (next: StaffProfileMediaItem[]) => {
    const before = order;
    setOrder(next);
    const result = await reorderStaffMediaAction({
      personId: target.personId,
      order: next.map((item) => item.id),
    });
    if (!result.ok) {
      setOrder(before);
      errorToast("The new order wasn't saved", {
        description: result.message,
        reference: result.reference,
      });
      return;
    }
    router.refresh();
  };

  const move = (index: number, by: -1 | 1) => {
    const to = index + by;
    if (to < 0 || to >= order.length) return;
    void saveOrder(moved(order, index, to));
  };

  const remove = (item: StaffProfileMediaItem) =>
    void confirm
      .run({
        tier: "undo",
        title: "Removed from the gallery",
        description:
          "It stays in the club media library, so a page already using it keeps working.",
        undoneMessage: "Back in the gallery",
        optimistic: () => {
          const before = order;
          setOrder(order.filter((row) => row.id !== item.id));
          return () => setOrder(before);
        },
        perform: async () =>
          unwrap(
            await removeStaffMediaAction({
              personId: target.personId,
              mediaId: item.id,
            }),
          ),
        reverse: async () =>
          unwrap(
            await restoreStaffMediaAction({
              personId: target.personId,
              mediaId: item.id,
            }),
          ),
        onUndone: () => router.refresh(),
        report: reportFailure("hq.team.gallery_remove_failed"),
      })
      .then(() => router.refresh());

  const onDragStart = (index: number) => (event: DragEvent<HTMLLIElement>) => {
    dragFrom.current = index;
    event.dataTransfer.effectAllowed = "move";
    event.dataTransfer.setData("text/plain", String(index));
  };
  const onDragOver = (index: number) => (event: DragEvent<HTMLLIElement>) => {
    if (dragFrom.current === null) return;
    event.preventDefault();
    setDropAt(index);
  };
  const onDrop = (index: number) => (event: DragEvent<HTMLLIElement>) => {
    event.preventDefault();
    const from = dragFrom.current;
    dragFrom.current = null;
    setDropAt(null);
    if (from === null || from === index) return;
    void saveOrder(moved(order, from, index));
  };

  const full = order.length >= limit;

  return (
    <div className="team-gallery">
      <div className="team-gallery__head">
        <p className="team-quiet">
          {order.length === 0
            ? "Photos and short clips of " + first + " playing or coaching."
            : `${order.length} of ${limit}${canEdit && order.length > 1 ? " · drag to reorder" : ""}`}
        </p>
        {canEdit && order.length > 0 ? (
          <Button
            disabled={full}
            icon={<Icon name="plus" />}
            onClick={() => setAdding(true)}
            size="sm"
            variant="secondary"
          >
            Add photos or clips
          </Button>
        ) : null}
      </div>

      {order.length === 0 ? (
        <EmptyState
          actions={
            canEdit ? (
              <Button
                icon={<Icon name="upload" />}
                onClick={() => setAdding(true)}
                variant="primary"
              >
                Add photos or clips
              </Button>
            ) : undefined
          }
          description={
            canEdit
              ? "Action shots and sessions make a coach page come alive. Each one also goes to the club media library for the club's site and offerings."
              : `Only ${first}, a manager or the owner can add them.`
          }
          icon="film"
          title="No photos or clips yet"
        />
      ) : (
        <ul aria-label={`${first}'s gallery`} className="team-gallery__grid">
          {order.map((item, index) => (
            <li
              className="team-tile"
              data-drop={dropAt === index ? "" : undefined}
              draggable={canEdit}
              key={item.id}
              onDragEnd={() => {
                dragFrom.current = null;
                setDropAt(null);
              }}
              onDragOver={canEdit ? onDragOver(index) : undefined}
              onDragStart={canEdit ? onDragStart(index) : undefined}
              onDrop={canEdit ? onDrop(index) : undefined}
            >
              <div className="team-tile__media">
                <MediaPreview className="team-tile__img" item={item} />
                <span className="team-tile__chips">
                  <Chip kind="taxonomy">{kindLabel[item.kind]}</Chip>
                  {item.showOnProfile ? (
                    <Chip tone="positive">
                      <Icon name="eye" size="chip" /> On coach page
                    </Chip>
                  ) : item.showsMinors ? (
                    <Chip tone="attention">
                      <Icon name="junior-guardian" size="chip" /> Juniors
                    </Chip>
                  ) : null}
                </span>
              </div>
              <p className="team-tile__caption">
                {item.caption ?? <span className="team-quiet">No caption</span>}
              </p>
              {canEdit ? (
                <div className="team-tile__actions">
                  <IconButton
                    disabled={index === 0}
                    label="Move earlier"
                    onClick={() => move(index, -1)}
                    size="sm"
                  >
                    <Icon name="chevron-left" />
                  </IconButton>
                  <IconButton
                    disabled={index === order.length - 1}
                    label="Move later"
                    onClick={() => move(index, 1)}
                    size="sm"
                  >
                    <Icon name="chevron-right" />
                  </IconButton>
                  <span className="team-tile__spacer" />
                  <IconButton
                    label={`Edit ${item.caption ?? "this item"}`}
                    onClick={() => setEditing(item)}
                    size="sm"
                  >
                    <Icon name="more" />
                  </IconButton>
                  <IconButton
                    label={`Remove ${item.caption ?? "this item"}`}
                    onClick={() => remove(item)}
                    size="sm"
                  >
                    <Icon name="delete" />
                  </IconButton>
                </div>
              ) : null}
            </li>
          ))}
        </ul>
      )}

      <p className="team-note">
        Everything here is also in the club media library, tagged with {first},
        so the club can use it on its site and offerings. Removing it here
        doesn&apos;t take it off a page already using it. Add only what you have
        permission to share.
      </p>

      {canEdit ? (
        <AddMediaDialog
          isMinor={isMinor}
          name={name}
          onClose={() => setAdding(false)}
          onDone={() => {
            setAdding(false);
            router.refresh();
          }}
          open={adding}
          room={limit - order.length}
          target={target}
        />
      ) : null}
      {editing ? (
        <EditMediaDialog
          isMinor={isMinor}
          item={editing}
          onClose={() => setEditing(undefined)}
          onSaved={() => {
            setEditing(undefined);
            router.refresh();
          }}
          personId={target.personId}
        />
      ) : null}
      {confirm.dialog}
    </div>
  );
}

interface Chosen {
  readonly key: string;
  readonly file: File;
  readonly preview: string;
  readonly video: boolean;
}

function AddMediaDialog({
  open,
  name,
  room,
  isMinor,
  target,
  onClose,
  onDone,
}: {
  readonly open: boolean;
  readonly name: string;
  readonly room: number;
  readonly isMinor: boolean;
  readonly target: StaffUploadTarget;
  readonly onClose: () => void;
  readonly onDone: () => void;
}) {
  const input = useRef<HTMLInputElement>(null);
  const [chosen, setChosen] = useState<Chosen[]>([]);
  const [problems, setProblems] = useState<string[]>([]);
  const [kind, setKind] = useState<StaffMediaKind>("coaching");
  const [caption, setCaption] = useState("");
  const [showOnProfile, setShowOnProfile] = useState(!isMinor);
  const [showsMinors, setShowsMinors] = useState(false);
  const [status, setStatus] = useState<string>();
  const [busy, setBusy] = useState(false);
  const [over, setOver] = useState(false);
  const first = firstName(name);

  const reset = () => {
    for (const item of chosen) URL.revokeObjectURL(item.preview);
    setChosen([]);
    setProblems([]);
    setCaption("");
    setStatus(undefined);
    setShowOnProfile(!isMinor);
    setShowsMinors(false);
    if (input.current) input.current.value = "";
  };

  const pick = async (files: FileList | null | undefined) => {
    if (!files) return;
    const next: Chosen[] = [];
    const wrong: string[] = [];
    for (const file of Array.from(files)) {
      if (chosen.length + next.length >= room) {
        wrong.push(`The gallery has room for ${room} more.`);
        break;
      }
      const problem = await staffFileProblem(file, { allowVideo: true });
      if (problem) {
        wrong.push(problem);
        continue;
      }
      next.push({
        key: crypto.randomUUID(),
        file,
        preview: URL.createObjectURL(file),
        video: file.type.startsWith("video/"),
      });
    }
    setChosen((current) => [...current, ...next]);
    setProblems(wrong);
  };

  const add = async () => {
    setBusy(true);
    let done = 0;
    const failed: string[] = [];
    for (const item of chosen) {
      try {
        setStatus(`Uploading ${done + 1} of ${chosen.length}…`);
        const stored = await uploadStaffFile(target, item.file, (percentage) =>
          setStatus(
            `Uploading ${done + 1} of ${chosen.length}… ${Math.round(percentage)}%`,
          ),
        );
        unwrap(
          await addStaffMediaAction({
            personId: target.personId,
            url: stored.url,
            width: stored.width,
            height: stored.height,
            kind,
            caption: chosen.length === 1 ? caption.trim() : undefined,
            showOnProfile: showOnProfile && !showsMinors,
            showsMinors,
          }),
        );
        done += 1;
      } catch (error) {
        report(error, { event: "hq.team.gallery_add_failed" });
        failed.push(item.file.name);
      }
    }
    setBusy(false);
    if (failed.length === 0) {
      reset();
      onDone();
      return;
    }
    setChosen((current) =>
      current.filter((item) => failed.includes(item.file.name)),
    );
    setStatus(
      `${done} added. ${failed.join(", ")} didn't upload; try ${failed.length === 1 ? "it" : "them"} again.`,
    );
  };

  return (
    <Dialog
      onOpenChange={(next) => {
        if (!next && !busy) {
          reset();
          onClose();
        }
      }}
      open={open}
    >
      <DialogContent
        description={`Photos (JPEG, PNG, WebP) or clips up to a minute. They go to ${first}'s gallery and the club media library.`}
        title="Add photos or clips"
      >
        <div className="team-form">
          <label
            className="team-drop"
            data-over={over ? "" : undefined}
            onDragLeave={() => setOver(false)}
            onDragOver={(event) => {
              event.preventDefault();
              setOver(true);
            }}
            onDrop={(event) => {
              event.preventDefault();
              setOver(false);
              void pick(event.dataTransfer.files);
            }}
          >
            <Icon name="upload" size="nav" />
            <span className="team-drop__title">
              Drop files here, or choose them
            </span>
            <span className="team-quiet">Up to {room} more</span>
            <input
              accept="image/jpeg,image/png,image/webp,image/avif,video/mp4,video/quicktime,video/webm"
              className="td-sr"
              multiple
              onChange={(event) => void pick(event.currentTarget.files)}
              ref={input}
              type="file"
            />
          </label>
          {problems.length > 0 ? (
            <ul className="team-problems" role="alert">
              {problems.map((problem) => (
                <li key={problem}>{problem}</li>
              ))}
            </ul>
          ) : null}
          {chosen.length > 0 ? (
            <ul aria-label="Chosen files" className="team-chosen">
              {chosen.map((item) => (
                <li className="team-chosen__item" key={item.key}>
                  {item.video ? (
                    <video
                      aria-label={item.file.name}
                      className="team-chosen__img"
                      muted
                      playsInline
                      preload="metadata"
                      src={item.preview}
                    />
                  ) : (
                    <img
                      alt={item.file.name}
                      className="team-chosen__img"
                      src={item.preview}
                    />
                  )}
                  <IconButton
                    disabled={busy}
                    label={`Leave out ${item.file.name}`}
                    onClick={() => {
                      URL.revokeObjectURL(item.preview);
                      setChosen((current) =>
                        current.filter((row) => row.key !== item.key),
                      );
                    }}
                    size="sm"
                    variant="tonal"
                  >
                    <Icon name="close" />
                  </IconButton>
                </li>
              ))}
            </ul>
          ) : null}
          <Field label="What it shows">
            <Segmented
              aria-label="What it shows"
              onValueChange={(value) => setKind(value as StaffMediaKind)}
              options={kindOptions}
              value={kind}
            />
          </Field>
          {chosen.length <= 1 ? (
            <Field
              hint="A few words, like “Finals at Hermosa, 2025”."
              label="Caption"
              optional
            >
              <Input
                maxLength={280}
                onChange={(event) => setCaption(event.currentTarget.value)}
                value={caption}
              />
            </Field>
          ) : (
            <p className="team-quiet">
              Add captions one by one after they&apos;re in the gallery.
            </p>
          )}
          <Checkbox
            checked={showsMinors}
            description="Juniors' pictures are kept off public pages, here and in the media library."
            label="Juniors appear in this"
            onCheckedChange={(value) => setShowsMinors(value === true)}
          />
          <Switch
            checked={showOnProfile && !showsMinors}
            description={
              isMinor
                ? "A junior team member's media stays off public pages."
                : showsMinors
                  ? "Not with juniors in it."
                  : `Shown on ${first}'s public coach page.`
            }
            disabled={isMinor || showsMinors}
            label="Show on the coach page"
            onCheckedChange={setShowOnProfile}
          />
          <p aria-live="polite" className="team-quiet">
            {status ?? ""}
          </p>
        </div>
        <DialogActions>
          <DialogClose disabled={busy} variant="ghost">
            Cancel
          </DialogClose>
          <Button
            disabled={chosen.length === 0}
            loading={busy}
            onClick={() => void add()}
            variant="primary"
          >
            {chosen.length > 1
              ? `Add ${chosen.length} to the gallery`
              : "Add to the gallery"}
          </Button>
        </DialogActions>
      </DialogContent>
    </Dialog>
  );
}

function EditMediaDialog({
  item,
  personId,
  isMinor,
  onClose,
  onSaved,
}: {
  readonly item: StaffProfileMediaItem;
  readonly personId: string;
  readonly isMinor: boolean;
  readonly onClose: () => void;
  readonly onSaved: () => void;
}) {
  const [kind, setKind] = useState<StaffMediaKind>(item.kind);
  const [caption, setCaption] = useState(item.caption ?? "");
  const [altText, setAltText] = useState(item.altText ?? "");
  const [showOnProfile, setShowOnProfile] = useState(item.showOnProfile);
  const [showsMinors, setShowsMinors] = useState(item.showsMinors);

  const save = useAction(
    async () =>
      unwrap(
        await updateStaffMediaAction({
          personId,
          mediaId: item.id,
          kind,
          caption: caption.trim() || null,
          altText: altText.trim() || null,
          showsMinors,
          showOnProfile: showOnProfile && !showsMinors,
        }),
      ),
    {
      messages: {
        success: "Saved",
        error: "It wasn't saved. Nothing changed.",
      },
      report: reportFailure("hq.team.gallery_edit_failed"),
      onSuccess: onSaved,
    },
  );

  return (
    <Dialog
      onOpenChange={(next) => {
        if (!next) onClose();
      }}
      open
    >
      <DialogContent title="Edit this item">
        <form
          className="team-form"
          onSubmit={(event) => {
            event.preventDefault();
            void save.run();
          }}
        >
          <MediaPreview className="team-edit__preview" item={item} />
          <Field label="What it shows">
            <Segmented
              aria-label="What it shows"
              onValueChange={(value) => setKind(value as StaffMediaKind)}
              options={kindOptions}
              value={kind}
            />
          </Field>
          <Field label="Caption" optional>
            <Textarea
              maxLength={280}
              onChange={(event) => setCaption(event.currentTarget.value)}
              rows={2}
              value={caption}
            />
          </Field>
          <Field
            hint="Read aloud by screen readers: who, doing what, where."
            label="Description"
            optional
          >
            <Input
              maxLength={200}
              onChange={(event) => setAltText(event.currentTarget.value)}
              value={altText}
            />
          </Field>
          <Checkbox
            checked={showsMinors}
            description="Juniors' pictures are kept off public pages."
            label="Juniors appear in this"
            onCheckedChange={(value) => setShowsMinors(value === true)}
          />
          <Switch
            checked={showOnProfile && !showsMinors}
            disabled={isMinor || showsMinors}
            label="Show on the coach page"
            onCheckedChange={setShowOnProfile}
          />
          <DialogActions>
            <DialogClose variant="ghost">Cancel</DialogClose>
            <Button loading={save.showPending} type="submit" variant="primary">
              Save
            </Button>
          </DialogActions>
        </form>
      </DialogContent>
    </Dialog>
  );
}
