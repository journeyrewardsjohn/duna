"use client";

import type { OnSiteView } from "@duna/api/website-workspace";
import { hqHref } from "@duna/core/hq-routes";
import { DunaMark } from "@duna/ui";
import { Icon } from "@duna/ui/icons";
import {
  Button,
  buttonClassName,
  EmptyState,
  HorizonSweep,
  IconButton,
  MicroRally,
  Notice,
  OutcomeMoment,
  Skeleton,
  useAction,
  useConfirm,
} from "@duna/ui/tideline";
import { useCallback, useEffect, useRef, useState } from "react";
import { PromptBox } from "@/components/website/prompt-box";
import {
  messageOf,
  reportFailure,
  unwrap,
  type WebsiteActionResult,
} from "@/components/website/website-result";
import {
  canDiscard,
  PAGE_KIND,
  takesMessages,
} from "@/components/website/website-words";
import { editorNote, forgetEditing, keepEditing, keptEditing } from "./editing";

type Editor = NonNullable<OnSiteView["editor"]>;
type Call = <T = object>(
  action: Readonly<Record<string, unknown>>,
  token?: string,
) => Promise<WebsiteActionResult<T>>;

const failed = {
  ok: false,
  code: "failed",
  message: "Duna can't be reached. Check your connection and try again.",
} as const;

/**
 * A club's site with an unpublished version in it, on the club's own
 * address. Everyone with the link sees the version; an owner or manager who
 * signed in also gets Ask Duna, which knows the page they have open. Every
 * finished request is a saved version, and only an owner's Publish puts one
 * live.
 */
export function OnSiteEditor({
  code,
  path: opened,
  view: first,
}: {
  readonly code: string;
  readonly path: string;
  readonly view?: OnSiteView;
}) {
  const [view, setView] = useState(first);
  const [token, setToken] = useState<string>();
  const [note, setNote] = useState<string>();
  const [path, setPath] = useState(opened);
  const [folded, setFolded] = useState(false);
  const [showing, setShowing] = useState<"preview" | "live">("preview");
  const address = view?.address;
  const at = `/api/site-editor/${encodeURIComponent(code)}`;

  const call = useCallback<Call>(
    async <T,>(action: object, as = token) => {
      try {
        const response = await fetch(at, {
          method: "POST",
          headers: {
            "content-type": "application/json",
            ...(as ? { authorization: `Bearer ${as}` } : {}),
          },
          body: JSON.stringify(action),
        });
        return (await response.json()) as WebsiteActionResult<T>;
      } catch {
        return failed;
      }
    },
    [at, token],
  );
  const look = useCallback(
    async (as: string | undefined) => {
      try {
        const response = await fetch(at, {
          headers: as ? { authorization: `Bearer ${as}` } : {},
        });
        const answer =
          (await response.json()) as WebsiteActionResult<OnSiteView | null>;
        // A failed look keeps what is on the screen; the next one may work.
        if (!answer.ok) return;
        setView(answer.data ?? undefined);
        if (as && answer.data && !answer.data.editor) {
          forgetEditing(answer.data.address);
          setToken(undefined);
          setNote(editorNote("ended"));
        }
      } catch {
        // Offline: the same.
      }
    },
    [at],
  );

  // Signing in: HQ sent the person back with a code after the #.
  const started = useRef(false);
  useEffect(() => {
    if (started.current || !address) return;
    started.current = true;
    const secret = /^#edit=([\w-]{43})$/.exec(location.hash)?.[1];
    if (location.hash)
      history.replaceState(null, "", location.pathname + location.search);
    void (async () => {
      let editing = keptEditing(address);
      if (secret) {
        const answer = await call<{ token: string }>({
          do: "sign-in",
          secret,
        });
        if (answer.ok) {
          editing = answer.data.token;
          keepEditing(address, editing);
        } else if (!editing) setNote(answer.message);
      }
      if (!editing) return;
      setToken(editing);
      await look(editing);
    })();
  }, [address, call, look]);

  const editor = view?.editor;
  const change = editor?.change;
  const working = change?.status === "in-progress";
  const busy = editor?.publishing && editor.publishing.status !== "failed";
  useEffect(() => {
    const timer = setInterval(
      () => {
        if (document.visibilityState === "visible") void look(token);
      },
      working || busy ? 3_000 : 20_000,
    );
    return () => clearInterval(timer);
  }, [busy, look, token, working]);

  // The page inside says where it is; the site's address bar follows.
  const page = useRef<HTMLIFrameElement>(null);
  const scrolled = useRef(0);
  const previewOrigin = view?.previewOrigin;
  const tell = useCallback(
    (what: object) => {
      if (previewOrigin)
        page.current?.contentWindow?.postMessage(what, previewOrigin);
    },
    [previewOrigin],
  );

  // The parts Duna is changing wear a skeleton until the new version is in.
  const doing = change?.jobs.find((job) => job.doing)?.doing;
  const making = JSON.stringify(
    working && showing === "preview" ? (doing?.was ?? []) : [],
  );
  const made = useRef<readonly string[]>([]);
  useEffect(() => {
    if (working) made.current = doing?.now ?? [];
  }, [doing, working]);
  useEffect(() => {
    tell({ duna: "making", places: JSON.parse(making) as string[] });
  }, [making, path, tell]);
  useEffect(() => {
    const hear = (event: MessageEvent) => {
      const said = event.data as {
        duna?: unknown;
        path?: unknown;
        y?: unknown;
      } | null;
      if (
        event.origin !== previewOrigin ||
        event.source !== page.current?.contentWindow
      )
        return;
      if (said?.duna === "scroll" && typeof said.y === "number")
        scrolled.current = said.y;
      if (said?.duna !== "page" || typeof said.path !== "string") return;
      setPath(said.path);
      if (address && window.parent !== window)
        window.parent.postMessage(
          { duna: "page", path: said.path },
          `https://${address}`,
        );
    };
    addEventListener("message", hear);
    return () => removeEventListener("message", hear);
  }, [address, previewOrigin]);

  if (!view)
    return (
      <main className="se-ended">
        <EmptyState
          description="The link was replaced, or it is wrong. Ask the club for a new one."
          title="This preview has ended"
        />
      </main>
    );

  const signIn = `${hqHref("website")}/on-site?${new URLSearchParams({ preview: code, path }).toString()}`;
  const signOut = async () => {
    await call({ do: "sign-out" });
    forgetEditing(view.address);
    setToken(undefined);
    await look(undefined);
  };
  const origin =
    showing === "live" ? `https://${view.address}` : view.previewOrigin;
  return (
    <div className="se" data-panel={editor && !folded ? "" : undefined}>
      <main className="se-page">
        {origin ? (
          <PageFrames
            making={working}
            of={`${showing}:${view.version ?? "live"}`}
            onReady={(again) => {
              if (again && showing === "preview")
                tell({
                  duna: "made",
                  places: made.current,
                  y: scrolled.current,
                });
              made.current = [];
              tell({ duna: "making", places: JSON.parse(making) as string[] });
            }}
            origin={origin}
            page={page}
            path={path}
            title={`${view.name}, ${showing === "live" ? "live now" : "preview"}`}
          />
        ) : (
          <EmptyState
            description="Previews on your own site aren't set up here yet. Open this change in Duna HQ to see it."
            title="Nothing to show here yet"
          />
        )}
      </main>
      {editor && !folded ? (
        <Panel
          call={call}
          code={code}
          editor={editor}
          key={editor.siteId}
          look={() => look(token)}
          onFold={() => setFolded(true)}
          path={path}
          setShowing={setShowing}
          showing={showing}
          signOut={signOut}
          token={token}
          view={view}
        />
      ) : editor ? (
        <Button
          className="se-open"
          icon={working ? <MicroRally /> : <DunaMark size={18} />}
          onClick={() => setFolded(false)}
          variant="secondary"
        >
          {working ? "Duna is working" : "Ask Duna"}
        </Button>
      ) : (
        <aside aria-label="About this preview" className="se-guest">
          <p>
            {note ??
              (view.version
                ? "Preview, not published"
                : "The live site, nothing new yet")}
          </p>
          {view.previewOrigin ? (
            <a
              className={buttonClassName({ variant: "secondary", size: "sm" })}
              href={signIn}
              rel="noopener"
              target="_top"
            >
              Sign in to edit
            </a>
          ) : null}
        </aside>
      )}
    </div>
  );
}

/**
 * The site itself. A new version opens behind the one on the screen and
 * fades in over it once it is there, so the page is never blank in between.
 */
function PageFrames({
  making,
  of,
  onReady,
  origin,
  page,
  path,
  title,
}: {
  readonly making: boolean;
  /** Which page this is: another value opens it again. */
  readonly of: string;
  /** `again` when it took the place of another version. */
  readonly onReady: (again: boolean) => void;
  readonly origin: string;
  readonly page: React.RefObject<HTMLIFrameElement | null>;
  readonly path: string;
  readonly title: string;
}) {
  const [shown, setShown] = useState<string>();
  const [under, setUnder] = useState<string>();
  useEffect(() => {
    if (!under) return;
    const timer = setTimeout(() => setUnder(undefined), 600);
    return () => clearTimeout(timer);
  }, [under]);
  const opening = shown !== of;
  const old = opening ? shown : under === of ? undefined : under;
  return (
    <>
      {[...(old ? [old] : []), of].map((key) => (
        <PageFrame
          key={key}
          onLoad={() => {
            if (key !== of || !opening) return;
            setUnder(shown);
            setShown(of);
            onReady(shown !== undefined);
          }}
          origin={origin}
          page={key === of ? page : undefined}
          path={path}
          ready={key !== of || !opening}
          title={title}
        />
      ))}
      {shown === undefined ? (
        <div className="se-loading" role="status">
          <span className="td-sr">Opening the page</span>
          <Skeleton height="28px" kind="block" width="38%" />
          <Skeleton height="min(38dvh, 380px)" kind="block" />
          <Skeleton height="40px" kind="block" width="62%" />
          <Skeleton lines={3} />
          <div className="se-loading__row">
            <Skeleton kind="card" />
            <Skeleton kind="card" />
            <Skeleton kind="card" />
          </div>
        </div>
      ) : making || opening ? (
        <HorizonSweep
          className="se-sweep"
          label={making ? "Duna is changing the page" : "Opening the page"}
        />
      ) : null}
    </>
  );
}

function PageFrame({
  onLoad,
  origin,
  page,
  path,
  ready,
  title,
}: {
  readonly onLoad: () => void;
  readonly origin: string;
  readonly page?: React.Ref<HTMLIFrameElement>;
  readonly path: string;
  readonly ready: boolean;
  readonly title: string;
}) {
  // Following a link inside must not load the page a second time.
  const [src] = useState(() => new URL(path, origin).toString());
  return (
    <iframe
      className="se-frame"
      data-ready={ready || undefined}
      inert={!page}
      onLoad={onLoad}
      ref={page}
      src={src}
      title={title}
    />
  );
}

/** What Duna is doing right now, step by step, as the work itself says it. */
function Steps({
  jobs,
}: {
  readonly jobs: NonNullable<Editor["change"]>["jobs"];
}) {
  return (
    <div className="se-steps">
      <ol>
        {jobs.map((job) => {
          const now = job.status === "working";
          const words = now && job.doing ? job.doing.say : job.title;
          return (
            <li
              aria-current={now ? "step" : undefined}
              data-status={job.status}
              key={job.jobId}
            >
              <span aria-hidden="true" className="se-steps__mark">
                {now ? (
                  <MicroRally />
                ) : job.status === "done" ? (
                  <Icon name="check" size="inline" />
                ) : null}
              </span>
              <span className="se-steps__say" key={words}>
                {words}
              </span>
            </li>
          );
        })}
      </ol>
      <p className="ws-quiet">
        Usually a few minutes. You can keep looking round, and the page changes
        by itself.
      </p>
      <p className="td-sr" role="status">
        {jobs.find((job) => job.status === "working")?.title ??
          "Duna is starting"}
      </p>
    </div>
  );
}

function Panel({
  call,
  code,
  editor,
  look,
  onFold,
  path,
  setShowing,
  showing,
  signOut,
  token,
  view,
}: {
  readonly call: Call;
  readonly code: string;
  readonly editor: Editor;
  readonly look: () => Promise<void>;
  readonly onFold: () => void;
  readonly path: string;
  readonly setShowing: (showing: "preview" | "live") => void;
  readonly showing: "preview" | "live";
  readonly signOut: () => Promise<void>;
  readonly token?: string;
  readonly view: OnSiteView;
}) {
  const confirm = useConfirm();
  const [problem, setProblem] = useState<string>();
  const [copied, setCopied] = useState(false);
  const { change, permissions, plan, publishing } = editor;
  const working = change?.status === "in-progress";
  const live = change?.status === "published";
  const goingLive = publishing && publishing.status !== "failed";
  const finished = !change || !canDiscard(change.status);

  // The moment it lands, only for someone who watched it go live here.
  const [watched, setWatched] = useState(false);
  if (goingLive && !watched) setWatched(true);
  if (working && watched) setWatched(false);

  const thread = useRef<HTMLDivElement>(null);
  const messages = change?.messages.length ?? 0;
  useEffect(() => {
    thread.current?.scrollTo({ top: thread.current.scrollHeight });
  }, [messages, working, live]);

  const refresh = useAction(async () => unwrap(await call({ do: "refresh" })), {
    onSuccess: () => void look(),
    onError: (error) =>
      setProblem(messageOf(error, "It couldn't be updated. Try again.")),
    report: reportFailure("hq.siteEditor.refresh.failed"),
  });
  const ask = (
    question: {
      readonly title: string;
      readonly description: string;
      readonly affected?: string;
      readonly verb: string;
      readonly cancelLabel: string;
      readonly agentConfirm: string;
      readonly success: string;
      readonly destructive?: boolean;
    },
    action: Readonly<Record<string, unknown>>,
  ) =>
    void confirm
      .run({
        tier: "confirm",
        ...question,
        perform: async ({ idempotencyKey }) => {
          const data = unwrap(
            await call<{ code?: string }>({
              ...action,
              confirmed: true,
              key: idempotencyKey,
            }),
          );
          // The site opens the new link; this one shows nothing any more.
          if (data.code)
            window.parent.postMessage(
              { duna: "code", code: data.code },
              `https://${view.address}`,
            );
          return data;
        },
        report: reportFailure("hq.siteEditor.action.failed"),
      })
      .then(() => look());

  const publish = () =>
    ask(
      {
        title: `Publish “${change!.title}”?`,
        description: change!.pages.length
          ? `It changes ${change!.pages.map((page) => page.title).join(", ")}. It is live in a minute or two, and you can undo it in Duna HQ.`
          : "It is live in a minute or two, and you can undo it in Duna HQ.",
        affected: `Everyone who visits ${view.address} sees it.`,
        verb: "Put it live",
        cancelLabel: "Not yet",
        agentConfirm: `Publishes change ${change!.number} on the club's live website`,
        success: "Going live. It takes a minute or two",
      },
      { do: "publish", version: change!.version },
    );
  const share = async () => {
    await navigator.clipboard?.writeText(
      `https://${view.address}${path}?preview=${code}`,
    );
    setCopied(true);
    setTimeout(() => setCopied(false), 2_000);
  };

  return (
    <aside aria-label="Ask Duna" className="se-panel">
      <header className="se-top">
        <DunaMark size={20} />
        <h1>Ask Duna</h1>
        {view.version ? (
          <Button
            aria-pressed={showing === "live"}
            onClick={() => setShowing(showing === "live" ? "preview" : "live")}
            size="sm"
            variant="ghost"
          >
            {showing === "live" ? "Back to the preview" : "See live now"}
          </Button>
        ) : null}
        <IconButton label="Hide Ask Duna" onClick={onFold} variant="ghost">
          <Icon name="close" />
        </IconButton>
      </header>

      <div className="se-thread" ref={thread}>
        {change ? (
          <ol className="ws-chat">
            {change.messages.map((message) => (
              <li
                className="ws-message"
                data-role={message.role}
                key={message.messageId}
              >
                <p>{message.body}</p>
              </li>
            ))}
          </ol>
        ) : (
          <p className="ws-quiet">
            You&apos;re on your own site. Say what should change on this page,
            and it appears here for you alone until an owner publishes it.
          </p>
        )}
        {working ? <Steps jobs={change.jobs} /> : null}
        {change && !finished && !working && change.pages.length ? (
          <ul aria-label="Pages it changes" className="se-pages">
            {change.pages.map((page) => (
              <li key={page.pageId}>
                <Icon name="check" size="inline" />
                {page.title} <span>{PAGE_KIND[page.kind]}</span>
              </li>
            ))}
          </ul>
        ) : null}
        {change && !finished ? (
          <p className="ws-quiet">
            Anyone with this link can look, but not change anything.{" "}
            <button
              className="se-link"
              onClick={() =>
                ask(
                  {
                    title: "Make a new link?",
                    description:
                      "The link you shared stops working. You go on here with the new one.",
                    verb: "Make a new link",
                    cancelLabel: "Keep this link",
                    agentConfirm: "Replaces the preview's link",
                    success: "New link ready. The old one is closed",
                  },
                  { do: "replace-link" },
                )
              }
              type="button"
            >
              Get a new link
            </button>
          </p>
        ) : null}
        {goingLive ? (
          <Notice role="status" tone="info" title="Going live now">
            It is live in a minute or two. The site stays up meanwhile.
          </Notice>
        ) : publishing ? (
          <Notice tone="warning" title="It didn't go live">
            {publishing.error ??
              "The live site is unchanged. Publish it again."}
          </Notice>
        ) : live ? (
          <div className="ws-landed" role="status">
            {watched ? <OutcomeMoment kind="rally" powder /> : null}
            <p className="ws-landed__title">It&apos;s live</p>
            <p className="ws-quiet">Your visitors see it now.</p>
          </div>
        ) : null}
        {change?.status === "out-of-date" ? (
          <Notice
            action={
              <Button
                loading={refresh.pending}
                onClick={() => void refresh.run()}
                size="sm"
                variant="secondary"
              >
                Update it
              </Button>
            }
            tone="warning"
            title="The live site changed since this version"
          >
            Update it to see your change on the site as it is now.
          </Notice>
        ) : null}
        {problem ? (
          <p className="ws-error" role="alert">
            <Icon name="alert" size="inline" />
            {problem}
          </p>
        ) : null}
      </div>

      {!working && !goingLive && (finished || takesMessages(change.status)) ? (
        <div className="se-ask">
          <PromptBox
            attach={async (file) =>
              call<{ attachmentId: string }>({
                do: "attach",
                url: file.url,
                fileName: file.fileName,
                contentType: file.contentType,
                bytes: file.bytes,
              })
            }
            frame={{
              demo: false,
              site: { siteId: editor.siteId },
              setup: editor.setup,
              plan,
              uploadFolder: editor.uploadFolder,
            }}
            label={
              change?.status === "asking"
                ? "Answer Duna"
                : finished
                  ? "What should change here?"
                  : "Ask for something more"
            }
            onSent={() => {
              setShowing("preview");
              void look();
            }}
            placeholder="Move the photo above the dates, and make the title bigger."
            rows={2}
            send={(input, key) =>
              call<{ changeId: string }>({ do: "ask", ...input, path, key })
            }
            sendLabel="Send"
            sendVariant={
              change?.status === "ready-for-review" && permissions.publish
                ? "secondary"
                : "primary"
            }
            uploadHeaders={{
              authorization: `Bearer ${token ?? ""}`,
              "x-duna-preview": code,
            }}
          >
            <p className="ws-quiet">
              Uses {plan.changeCredits} credits ·{" "}
              {plan.creditsAvailable.toLocaleString("en-US")} left. Dates,
              prices and booking change in Duna HQ.
            </p>
          </PromptBox>
        </div>
      ) : null}

      <footer className="se-foot">
        <Button onClick={() => void share()} size="sm" variant="ghost">
          {copied ? "Copied" : "Copy link"}
        </Button>
        {change && !finished && !goingLive ? (
          <Button
            onClick={() =>
              ask(
                {
                  destructive: true,
                  title: "Discard this change?",
                  description:
                    "Its versions go away and can't be published. The live site doesn't change.",
                  verb: "Discard the change",
                  cancelLabel: "Keep it",
                  agentConfirm: `Discards change ${change.number} on the club's website`,
                  success: "Discarded. The live site is unchanged",
                },
                { do: "discard" },
              )
            }
            size="sm"
            variant="ghost"
          >
            Discard
          </Button>
        ) : (
          <Button onClick={() => void signOut()} size="sm" variant="ghost">
            Stop editing
          </Button>
        )}
        {change?.status === "ready-for-review" ? (
          permissions.publish ? (
            <Button
              disabled={Boolean(goingLive)}
              onClick={publish}
              variant="primary"
            >
              Publish
            </Button>
          ) : (
            <p className="ws-quiet">An owner publishes it.</p>
          )
        ) : null}
      </footer>
      {confirm.dialog}
    </aside>
  );
}
