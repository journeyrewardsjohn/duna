"use client";

import { report } from "@duna/observability";
import { Icon } from "@duna/ui/icons";
import {
  Button,
  Field,
  IconButton,
  Notice,
  Spinner,
  Textarea,
  useAction,
} from "@duna/ui/tideline";
import { upload } from "@vercel/blob/client";
import { type ReactNode, useId, useRef, useState } from "react";
import { attachAction } from "@/app/(next)/(hq)/website/actions";
import { SetupNeeded } from "@/components/shell/setup-needed";
import { optimizeImageUpload } from "@/lib/media-storage";
import type { WebsiteFrame } from "./website-data";
import {
  messageOf,
  reportFailure,
  unwrap,
  type WebsiteActionResult,
} from "./website-result";
import { askBlocked, fileSize } from "./website-words";

const ACCEPT = [
  "image/png",
  "image/jpeg",
  "image/webp",
  "image/avif",
  "image/gif",
  "video/mp4",
  "video/webm",
  "application/pdf",
  "text/plain",
  "text/markdown",
  "text/csv",
].join(",");
const MOST_FILES = 12;

/** What the box needs to know about the site. */
export type PromptFrame = Pick<
  WebsiteFrame,
  "demo" | "setup" | "uploadFolder"
> & {
  readonly site: { readonly siteId: string };
  readonly plan: Pick<
    WebsiteFrame["plan"],
    "active" | "creditsAvailable" | "changeCredits"
  >;
};

type Attached = {
  readonly key: string;
  readonly name: string;
  readonly image?: string;
  readonly bytes: number;
  readonly state: "uploading" | "ready" | "failed";
  readonly progress?: number;
  readonly attachmentId?: string;
  readonly problem?: string;
};

/**
 * The one way a club changes its site: say it in words, with pictures,
 * videos or documents. Files upload straight to Duna's storage as they are
 * added, by the button, by dropping them or by pasting. Sending makes a
 * preview; nothing goes live.
 */
export function PromptBox({
  frame,
  label,
  placeholder,
  send,
  sendLabel,
  onSent,
  attach = attachAction,
  uploadHeaders,
  rows = 4,
  sendVariant = "primary",
  children,
}: {
  readonly frame: PromptFrame;
  readonly label: string;
  readonly placeholder: string;
  readonly sendLabel: string;
  readonly send: (
    input: { readonly text: string; readonly attachmentIds: string[] },
    idempotencyKey: string,
  ) => Promise<WebsiteActionResult<{ readonly changeId: string }>>;
  readonly onSent: (changeId: string) => void;
  /** Registers an uploaded file; the on-site editor has its own way in. */
  readonly attach?: typeof attachAction;
  readonly uploadHeaders?: Record<string, string>;
  readonly rows?: number;
  /** Secondary where another button, like Publish, is the screen's main one. */
  readonly sendVariant?: "primary" | "secondary";
  /** Under the box: examples, or what this costs. */
  readonly children?: ReactNode;
}) {
  const picker = useRef<HTMLInputElement>(null);
  const listId = useId();
  const [text, setText] = useState("");
  const [problem, setProblem] = useState<string>();
  const [files, setFiles] = useState<readonly Attached[]>([]);
  const [dropping, setDropping] = useState(false);
  const { site, setup, plan, uploadFolder } = frame;

  const patch = (key: string, change: Partial<Attached>) =>
    setFiles((all) =>
      all.map((file) => (file.key === key ? { ...file, ...change } : file)),
    );
  async function add(chosen: File) {
    const key = crypto.randomUUID();
    setFiles((all) => [
      ...all,
      {
        key,
        name: chosen.name,
        image: chosen.type.startsWith("image/")
          ? URL.createObjectURL(chosen)
          : undefined,
        bytes: chosen.size,
        state: "uploading",
      },
    ]);
    try {
      const file =
        chosen.type === "image/gif"
          ? chosen
          : await optimizeImageUpload(chosen);
      const extension = file.name.split(".").pop()?.toLowerCase() ?? "file";
      const details = {
        siteId: site.siteId,
        fileName: file.name,
        contentType: file.type,
        bytes: file.size,
      };
      const stored = await upload(
        `${uploadFolder}${key}.${extension.replace(/[^a-z0-9]/g, "")}`,
        file,
        {
          access: "public",
          clientPayload: JSON.stringify(details),
          contentType: file.type,
          handleUploadUrl: "/api/website/upload",
          headers: uploadHeaders,
          onUploadProgress: ({ percentage }) =>
            patch(key, { progress: Math.round(percentage) }),
        },
      );
      const attached = unwrap(await attach({ ...details, url: stored.url }));
      patch(key, {
        state: "ready",
        bytes: file.size,
        attachmentId: attached.attachmentId,
      });
    } catch (error) {
      report(error, { event: "hq.website.attach_failed" });
      patch(key, {
        state: "failed",
        problem: messageOf(
          error,
          "It didn't upload. Use a picture under 10 MB, a video under 40 MB, or a PDF, text or CSV file.",
        ),
      });
    }
  }
  function choose(list: FileList | null) {
    if (!list?.length) return;
    if (frame.demo) {
      setProblem(
        "The demo club can't take files. On your club, Duna uses them.",
      );
      return;
    }
    if (!setup.uploads) {
      setProblem("Attaching files isn't set up here yet. Contact Duna.");
      return;
    }
    const room = MOST_FILES - files.length;
    if (list.length > room) {
      setProblem(`Attach up to ${MOST_FILES} files to one request.`);
    } else setProblem(undefined);
    for (const file of [...list].slice(0, Math.max(0, room))) void add(file);
  }

  const ask = useAction(
    async ({ idempotencyKey }) =>
      unwrap(
        await send(
          {
            text: text.trim(),
            attachmentIds: files.flatMap((file) => file.attachmentId ?? []),
          },
          idempotencyKey,
        ),
      ),
    {
      onSuccess: ({ changeId }) => {
        setText("");
        setFiles([]);
        onSent(changeId);
      },
      onError: (error) =>
        setProblem(
          messageOf(error, "Duna couldn't take that request. Try again."),
        ),
      report: reportFailure("hq.website.ask_failed"),
    },
  );

  const blocked = askBlocked(plan, setup);
  if (blocked === "setup")
    return (
      <SetupNeeded
        compact
        feature="Asking Duna for website changes"
        fixer="duna"
        needs={
          setup.editor
            ? "Duna Hosting, connected to this site"
            : "Duna's AI service"
        }
      />
    );
  const uploading = files.some((file) => file.state === "uploading");

  return (
    <form
      className="ws-prompt"
      data-dropping={dropping || undefined}
      noValidate
      onDragLeave={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget as Node | null))
          setDropping(false);
      }}
      onDragOver={(event) => {
        if (!event.dataTransfer.types.includes("Files")) return;
        event.preventDefault();
        setDropping(true);
      }}
      onDrop={(event) => {
        event.preventDefault();
        setDropping(false);
        choose(event.dataTransfer.files);
      }}
      onSubmit={(event) => {
        event.preventDefault();
        if (text.trim().length < 3) {
          setProblem("Say what to change, in a sentence or more.");
          return;
        }
        if (uploading) {
          setProblem("Wait for your files to finish uploading.");
          return;
        }
        setProblem(undefined);
        void ask.run();
      }}
    >
      {blocked ? (
        <Notice
          tone="attention"
          title={
            blocked === "plan"
              ? "Duna's changes need the website plan"
              : "This month's credits are used"
          }
        >
          {blocked === "plan"
            ? "An owner can start it under Address and plan. Your own assistant can still send changes."
            : `Each change uses ${plan.changeCredits} credits and ${plan.creditsAvailable} are left. They refill with the next billing period.`}
        </Notice>
      ) : null}
      <Field error={problem} label={label}>
        <Textarea
          aria-describedby={files.length ? listId : undefined}
          disabled={Boolean(blocked)}
          maxLength={4000}
          name="request"
          onChange={(event) => {
            setText(event.currentTarget.value);
            if (problem) setProblem(undefined);
          }}
          onKeyDown={(event) => {
            if (event.key === "Enter" && (event.metaKey || event.ctrlKey))
              event.currentTarget.form?.requestSubmit();
          }}
          onPaste={(event) => {
            if (!event.clipboardData.files.length) return;
            event.preventDefault();
            choose(event.clipboardData.files);
          }}
          placeholder={placeholder}
          rows={rows}
          value={text}
        />
      </Field>
      {files.length ? (
        <ul aria-label="Attached files" className="ws-files" id={listId}>
          {files.map((file) => (
            <li className="ws-file" data-state={file.state} key={file.key}>
              <span
                aria-hidden="true"
                className="ws-file__thumb"
                style={
                  file.image
                    ? { backgroundImage: `url("${file.image}")` }
                    : undefined
                }
              >
                {file.image ? null : (
                  <Icon
                    name={/\.(mp4|webm)$/i.test(file.name) ? "film" : "record"}
                  />
                )}
              </span>
              <span className="ws-file__text">
                <span className="ws-file__name">{file.name}</span>
                <span className="ws-file__meta" role="status">
                  {file.state === "uploading" ? (
                    <>
                      <Spinner /> Uploading
                      {file.progress ? ` ${file.progress}%` : "…"}
                    </>
                  ) : file.state === "failed" ? (
                    file.problem
                  ) : (
                    <>
                      <Icon name="check" size="chip" /> {fileSize(file.bytes)}
                    </>
                  )}
                </span>
              </span>
              <IconButton
                label={`Remove ${file.name}`}
                onClick={() => {
                  if (file.image) URL.revokeObjectURL(file.image);
                  setFiles((all) => all.filter((one) => one.key !== file.key));
                }}
                size="sm"
                type="button"
                variant="ghost"
              >
                <Icon name="close" size="inline" />
              </IconButton>
            </li>
          ))}
        </ul>
      ) : null}
      <div className="ws-prompt__actions">
        <Button
          disabled={Boolean(blocked) || files.length >= MOST_FILES}
          icon={<Icon name="upload" size="inline" />}
          onClick={() => picker.current?.click()}
          type="button"
          variant="ghost"
        >
          Add files
        </Button>
        <input
          accept={ACCEPT}
          aria-label="Add pictures, videos or documents"
          className="td-sr"
          multiple
          onChange={(event) => {
            choose(event.currentTarget.files);
            event.currentTarget.value = "";
          }}
          ref={picker}
          tabIndex={-1}
          type="file"
        />
        <Button
          disabled={Boolean(blocked)}
          loading={ask.pending}
          type="submit"
          variant={sendVariant}
        >
          {sendLabel}
        </Button>
      </div>
      {children}
    </form>
  );
}
