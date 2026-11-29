"use client";

import { hqHref } from "@duna/core/hq-routes";
import { Icon } from "@duna/ui/icons";
import {
  Button,
  Chip,
  Field,
  Input,
  Notice,
  OfflineBanner,
  Segmented,
  Select,
  Textarea,
  useAction,
  useConfirm,
  useLeaveGuard,
} from "@duna/ui/tideline";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { type ReactNode, useEffect, useMemo, useRef, useState } from "react";
import {
  discardAction,
  publishAction,
  referencesAction,
} from "@/app/(next)/(hq)/website/actions";
import { PageHeader, PageSection } from "../shell/page-header";
import { AddressAndPlan } from "./address-plan";
import { AskBox } from "./ask-box";
import { ChangesList } from "./changes-list";
import { SectionEditor } from "./section-editor";
import { type PreviewWidth, SitePreview } from "./site-preview";
import {
  applyEdit,
  type DocumentChange,
  documentChanges,
  pagesOf,
  sectionChanged,
  sectionRefFrom,
  sectionsOf,
  type SectionFields,
  type TopFields,
} from "./website-model";
import { messageOf, reportFailure, unwrap } from "./website-result";
import {
  unpublishedChanges,
  type WebsiteChange,
  type WebsiteView,
} from "./website-view";

/** How often the page looks again while Duna works or a publish finishes. */
const POLL_MS = 4_000;

/** The changes as phrasing content: the confirm dialog's description is a paragraph. */
function ChangeList({
  changes,
}: {
  readonly changes: readonly DocumentChange[];
}) {
  return (
    <span className="ws-restate">
      {changes.map((change, index) => (
        <span className="ws-restate__item" key={`${change.label}:${index}`}>
          <strong>{change.label}</strong>
          {change.before !== undefined && change.after !== undefined
            ? `: “${change.before}” → “${change.after}”`
            : `: ${change.after ?? change.before ?? ""}`}
        </span>
      ))}
    </span>
  );
}

/**
 * Website (H-WEBSITE): a live preview of the club's page at phone and
 * desktop widths beside the short list of its sections. Edit a section
 * directly or ask Duna in words; either way the change is saved
 * unpublished and shown as before / after. Nothing reaches visitors until
 * an owner presses Publish, which restates what will change. On a phone,
 * the list and the preview are two steps with a way back.
 */
export function WebsiteStudio({
  view,
  planOutcome,
}: {
  readonly view: WebsiteView;
  readonly planOutcome?: string;
}) {
  const router = useRouter();
  const confirm = useConfirm();
  const { site, permissions, capabilities } = view;
  const unpublished = unpublishedChanges(view);
  const draft = view.draft;
  const live = view.live;
  const neverPublished = !live && Boolean(draft);
  const pending = unpublished.length > 0 || neverPublished;

  const [page, setPage] = useState("home");
  const [width, setWidth] = useState<PreviewWidth>("desktop");
  const [side, setSide] = useState<"before" | "after">("after");
  const [previewing, setPreviewing] = useState<string>();
  const [editing, setEditing] = useState<string>();
  const [typed, setTyped] = useState<Partial<TopFields & SectionFields>>();
  const [step, setStep] = useState<"edit" | "preview">("edit");
  const [stepCount, setStepCount] = useState(0);
  const studio = useRef<HTMLDivElement>(null);
  useLeaveGuard(Boolean(typed));
  const go = (next: "edit" | "preview") => {
    setStep(next);
    setStepCount((count) => count + 1);
  };
  // Each step starts at the top of the studio, so the way back is in view.
  useEffect(() => {
    if (!stepCount) return;
    const node = studio.current;
    if (!node) return;
    // Focus follows the step, so a keyboard or screen reader lands in it.
    node
      .querySelector<HTMLElement>(
        step === "preview" ? ".ws-pane--preview" : ".ws-pane--edit",
      )
      ?.focus({ preventScroll: true });
    if (node.getBoundingClientRect().top >= 0) return;
    const reduced = window.matchMedia(
      "(prefers-reduced-motion: reduce)",
    ).matches;
    node.scrollIntoView({
      block: "start",
      behavior: reduced ? "auto" : "smooth",
    });
  }, [stepCount, step]);

  // A phone previews at phone width first.
  useEffect(() => {
    if (window.matchMedia("(max-width: 700px)").matches) setWidth("phone");
  }, []);

  // While Duna works or a publish finishes, look again every few seconds.
  const waiting = Boolean(view.working) || site.publishing;
  useEffect(() => {
    if (!waiting) return;
    const timer = window.setInterval(() => {
      if (document.visibilityState === "visible") router.refresh();
    }, POLL_MS);
    return () => window.clearInterval(timer);
  }, [waiting, router]);

  const editRef = sectionRefFrom(editing);
  const previewChange = previewing
    ? view.changes.find((change) => change.id === previewing && change.document)
    : undefined;
  const shown = useMemo(() => {
    if (previewChange?.document) return previewChange.document;
    if (side === "before" && live) return live.document;
    const base = draft?.document ?? live?.document;
    if (!base) return undefined;
    return editRef && typed ? applyEdit(base, editRef, typed) : base;
  }, [previewChange, side, live, draft, editRef, typed]);

  const pages = draft ? pagesOf(draft.document) : [];
  const rows = draft ? sectionsOf(draft.document, page) : [];
  const restated = draft ? documentChanges(live?.document, draft.document) : [];
  const newestDuna = unpublished.find(
    (change) => change.origin === "duna" && change.document,
  );
  const beforeNewestDuna = newestDuna
    ? view.changes.find(
        (change) =>
          change.document &&
          change.status !== "discarded" &&
          change.createdAt < newestDuna.createdAt,
      )
    : undefined;

  const address = site.domain ?? "your website";
  const publishBlocked: string | undefined = !permissions.publish
    ? "Only a club owner can publish. Your changes are saved for them."
    : !capabilities.publish
      ? "Publishing isn't switched on here yet. Your changes are saved."
      : !view.setup.hosting
        ? "Publishing isn't set up yet: it needs Duna Hosting. Your changes are saved."
        : !view.demo && !view.plan.active
          ? "Publishing needs the website plan (below). Your changes are saved."
          : site.publishing
            ? "Publishing is in progress."
            : view.working
              ? "Duna is still making a change. Publish when it's done."
              : undefined;

  const publish = (
    versionId: string,
    changes: readonly DocumentChange[],
    restore = false,
  ) =>
    void confirm
      .run({
        tier: "confirm",
        title: restore
          ? "Make this version live again?"
          : "Publish these changes to your website?",
        description: (
          <>
            {restore
              ? "Visitors will see this earlier version. What changes:"
              : `What changes for visitors (${changes.length} ${changes.length === 1 ? "change" : "changes"}):`}
            <ChangeList changes={changes} />
          </>
        ),
        affected: view.demo
          ? "This is the demo club: only this demo changes."
          : `Anyone who opens ${address} sees it as soon as publishing finishes. Nobody is notified.`,
        verb: restore ? "Make this version live" : "Publish to website",
        cancelLabel: "Not yet",
        agentConfirm: restore
          ? "Publishes an earlier version of the club website"
          : "Publishes the club website's unpublished changes",
        perform: async () =>
          unwrap(
            await publishAction({
              siteId: site.id,
              versionId,
              confirmed: true,
            }),
          ),
        success: view.demo ? "Published" : "Publishing started",
        report: reportFailure("hq.website.publish_failed"),
      })
      .then((outcome) => {
        if (outcome.status === "done") {
          setPreviewing(undefined);
          setSide("after");
          router.refresh();
        }
      });

  const discard = (from?: WebsiteChange) => {
    const count = from
      ? unpublished.filter((change) => change.createdAt >= from.createdAt)
          .length
      : unpublished.length;
    void confirm
      .run({
        tier: "confirm",
        destructive: true,
        title: from
          ? count > 1
            ? `Undo this change and the ${count - 1} after it?`
            : "Undo this change?"
          : `Discard ${count} unpublished ${count === 1 ? "change" : "changes"}?`,
        description: from
          ? "The site goes back to how it was before this change. The live site doesn't change."
          : "The site goes back to what visitors see now. The live site doesn't change.",
        consequence: "Discarded changes can't be brought back.",
        verb: from
          ? "Undo change"
          : `Discard ${count === 1 ? "change" : "changes"}`,
        cancelLabel: "Keep them",
        agentConfirm: "Discards unpublished changes to the club website",
        perform: async () =>
          unwrap(
            await discardAction({ siteId: site.id, fromVersionId: from?.id }),
          ),
        success: "Discarded. The live site is unchanged",
        report: reportFailure("hq.website.discard_failed"),
      })
      .then((outcome) => {
        if (outcome.status === "done") {
          setPreviewing(undefined);
          setSide("after");
          router.refresh();
        }
      });
  };

  const statusChip = site.publishing ? (
    <Chip tone="info">Publishing</Chip>
  ) : unpublished.length ? (
    <Chip tone="attention">
      {unpublished.length} unpublished{" "}
      {unpublished.length === 1 ? "change" : "changes"}
    </Chip>
  ) : live ? (
    <Chip tone="positive">Up to date</Chip>
  ) : (
    <Chip tone="neutral">Not published yet</Chip>
  );

  const previewLabel = previewChange
    ? `Preview of an earlier version, ${page} page`
    : side === "before" && live
      ? `Preview of the live site, ${page} page`
      : `Preview of the ${page} page${pending ? ", with unpublished changes" : ""}`;

  return (
    <div className="ws" data-step={step}>
      <PageHeader
        actions={
          <>
            {site.liveUrl ? (
              <Button
                href={site.liveUrl}
                iconEnd={<Icon name="chevron-right" size="inline" />}
                rel="noopener noreferrer"
                target="_blank"
                variant="ghost"
              >
                View live site
              </Button>
            ) : null}
            {unpublished.length && capabilities.discard ? (
              <Button onClick={() => discard()} variant="secondary">
                Discard changes
              </Button>
            ) : null}
            {pending && draft ? (
              <Button
                disabled={Boolean(publishBlocked)}
                onClick={() => publish(draft.id, restated)}
                variant="primary"
              >
                Publish
              </Button>
            ) : null}
          </>
        }
        description={`${site.name} · ${
          site.publishing
            ? "Publishing now"
            : live
              ? "Live"
              : draft
                ? "Not published yet"
                : "Being built"
        }`}
        meta={statusChip}
        subnav={
          view.sites.length > 1 || view.canCreateAnother ? (
            <nav aria-label="Your websites" className="ws-sites">
              {view.sites.map((entry) => (
                <Link
                  aria-current={entry.id === site.id ? "page" : undefined}
                  className="ws-sites__link"
                  href={`${hqHref("website")}?site=${entry.id}`}
                  key={entry.id}
                >
                  {entry.name}
                </Link>
              ))}
              {view.canCreateAnother && capabilities.create ? (
                <Link
                  className="ws-sites__link"
                  href={`${hqHref("website")}?new=1`}
                >
                  <Icon name="plus" size="inline" />
                  New website
                </Link>
              ) : null}
            </nav>
          ) : undefined
        }
        title="Website"
      />
      <OfflineBanner writes="refused" />
      {view.demo ? (
        <Notice tone="info" title="This is the demo club">
          Edits, Duna&apos;s changes and Publish work here but change only this
          demo. No real site is published.
        </Notice>
      ) : null}
      {site.needsAttention ? (
        <Notice tone="warning" title="The last publish didn't finish">
          The live site is unchanged. Publish again, or ask Duna support to
          check the hosting connection.
        </Notice>
      ) : null}
      {pending && publishBlocked ? (
        <p className="ws-quiet" role="status">
          {publishBlocked}
        </p>
      ) : null}

      <div className="ws-studio" ref={studio}>
        <section
          aria-label="Sections"
          className="ws-pane ws-pane--edit"
          tabIndex={-1}
        >
          {!draft ? (
            <div className="ws-working" role="status">
              <p>
                {view.working
                  ? `Duna is building the first version from “${view.working.request}”. It appears here to review; nothing is published.`
                  : "There's no version of the site to edit yet."}
              </p>
            </div>
          ) : editRef && editing ? (
            <SectionEditor
              baseVersionId={draft.id}
              canEdit={capabilities.edit && !view.working}
              document={draft.document}
              key={`${draft.id}:${editing}`}
              onChange={setTyped}
              onClose={() => {
                setEditing(undefined);
                setTyped(undefined);
                router.refresh();
              }}
              onPreview={() => go("preview")}
              sectionKey={editing}
              sectionRef={editRef}
              siteId={site.id}
            />
          ) : (
            <>
              {pages.length > 1 ? (
                <Field label="Page">
                  <Select
                    onValueChange={(value) => value && setPage(value)}
                    options={pages.map((entry) => ({
                      value: entry.slug,
                      label: entry.title,
                    }))}
                    value={page}
                  />
                </Field>
              ) : null}
              <ul className="ws-sections">
                {rows.map((row) => {
                  const changed = sectionChanged(
                    live?.document,
                    draft.document,
                    row.ref,
                  );
                  return (
                    <li key={row.id}>
                      <button
                        className="ws-section"
                        disabled={!capabilities.edit}
                        onClick={() => {
                          setPreviewing(undefined);
                          setSide("after");
                          setEditing(row.id);
                        }}
                        type="button"
                      >
                        <span className="ws-section__text">
                          <span className="ws-section__label">{row.label}</span>
                          <span className="ws-section__detail">
                            {row.detail}
                          </span>
                          <span className="ws-section__kind">
                            {row.kindLabel}
                          </span>
                        </span>
                        {changed ? <Chip tone="attention">Edited</Chip> : null}
                        <Icon name="chevron-right" size="inline" />
                      </button>
                    </li>
                  );
                })}
                <li>
                  <Link
                    className="ws-section"
                    href={`${hqHref("setupIdentity")}#brand`}
                  >
                    <span className="ws-section__text">
                      <span className="ws-section__label">
                        Brand and photos
                      </span>
                      <span className="ws-section__detail">
                        Your logo, colour and the club photo, set in Club setup
                      </span>
                      <span className="ws-section__kind">
                        Shared with your club page
                      </span>
                    </span>
                    <Icon name="chevron-right" size="inline" />
                  </Link>
                </li>
              </ul>
              <Button
                className="ws-compact-only"
                onClick={() => go("preview")}
                variant="secondary"
              >
                Preview the site
              </Button>
            </>
          )}
          {!editing ? (
            <AskBox
              onShowProposal={(change) => {
                setPreviewing(undefined);
                setSide("after");
                go("preview");
                if (change.document) setPage("home");
              }}
              onUndoProposal={(change) => discard(change)}
              previous={beforeNewestDuna}
              proposal={newestDuna}
              view={view}
            />
          ) : null}
        </section>

        <section
          aria-label="Preview"
          className="ws-pane ws-pane--preview"
          tabIndex={-1}
        >
          <div className="ws-toolbar">
            <button
              className="ws-back ws-compact-only"
              onClick={() => go("edit")}
              type="button"
            >
              <Icon name="chevron-left" size="inline" />
              {editing ? "Back to the edit" : "Back to sections"}
            </button>
            <Segmented
              aria-label="Preview width"
              onValueChange={(value) => setWidth(value as PreviewWidth)}
              options={[
                { value: "phone", label: "Phone" },
                { value: "desktop", label: "Desktop" },
              ]}
              value={width}
            />
            {live && unpublished.length && !previewChange ? (
              <Segmented
                aria-label="Before or after the unpublished changes"
                onValueChange={(value) => setSide(value as "before" | "after")}
                options={[
                  { value: "before", label: "Before" },
                  { value: "after", label: "After" },
                ]}
                value={side}
              />
            ) : null}
          </div>
          <p className="ws-caption" role="status">
            {typed && !previewChange && side === "after" ? (
              "Showing your edit. It isn't saved yet."
            ) : previewChange ? (
              <>
                Showing an earlier version.{" "}
                <button
                  className="ws-inline-button"
                  onClick={() => setPreviewing(undefined)}
                  type="button"
                >
                  Back to the current version
                </button>
              </>
            ) : side === "before" && live && unpublished.length ? (
              "Before: what visitors see now."
            ) : unpublished.length && live ? (
              `After: with ${unpublished.length} unpublished ${unpublished.length === 1 ? "change" : "changes"}. Visitors don't see ${unpublished.length === 1 ? "it" : "them"} yet.`
            ) : neverPublished ? (
              "Not published yet: only you see this."
            ) : live ? (
              "What visitors see now."
            ) : (
              ""
            )}
          </p>
          {shown ? (
            <SitePreview
              context={view.context}
              document={shown}
              label={previewLabel}
              page={pages.some((entry) => entry.slug === page) ? page : "home"}
              width={width}
            />
          ) : (
            <p className="ws-quiet">
              The preview appears once the first version is built.
            </p>
          )}
        </section>
      </div>

      <PageSection id="ws-changes" title="Changes">
        <ChangesList
          onPreview={(change) => {
            setPreviewing(change.id === draft?.id ? undefined : change.id);
            setSide("after");
            go("preview");
          }}
          onRestore={(change) =>
            publish(
              change.id,
              documentChanges(live?.document, change.document!),
              true,
            )
          }
          onUndo={(change) => discard(change)}
          previewing={previewing}
          view={view}
        />
      </PageSection>

      <PageSection id="ws-address" title="Address and plan">
        <AddressAndPlan planOutcome={planOutcome} view={view} />
      </PageSection>

      {capabilities.references && !view.demo ? (
        <PageSection id="ws-direction" title="Direction">
          <Direction view={view} />
        </PageSection>
      ) : null}
      {confirm.dialog}
    </div>
  );
}

/** What Duna follows for every change: the brief and reference websites. */
function Direction({ view }: { readonly view: WebsiteView }): ReactNode {
  const router = useRouter();
  const [brief, setBrief] = useState(view.site.brief);
  const [source, setSource] = useState(view.site.sourceUrl ?? "");
  const [inspiration, setInspiration] = useState(
    view.site.inspirationUrls.join("\n"),
  );
  const [problem, setProblem] = useState<string>();
  const save = useAction(
    async () =>
      unwrap(
        await referencesAction({
          siteId: view.site.id,
          brief,
          sourceUrl: source,
          inspirationUrls: inspiration.split("\n"),
        }),
      ),
    {
      messages: {
        success: "Direction saved. Duna follows it from the next change",
      },
      onSuccess: () => router.refresh(),
      onError: (error) =>
        setProblem(messageOf(error, "Nothing was saved. Try again.")),
      report: reportFailure("hq.website.references_failed"),
    },
  );
  return (
    <form
      className="ws-direction"
      noValidate
      onSubmit={(event) => {
        event.preventDefault();
        if (brief.trim().length < 10) {
          setProblem(
            "Say in a sentence or two what the site should lead with.",
          );
          return;
        }
        if (inspiration.split("\n").filter((line) => line.trim()).length > 3) {
          setProblem("Use up to three reference websites.");
          return;
        }
        setProblem(undefined);
        void save.run();
      }}
    >
      <Field
        error={problem}
        hint="Duna reads this before every change it makes."
        label="What the site should lead with"
      >
        <Textarea
          maxLength={6000}
          onChange={(event) => setBrief(event.currentTarget.value)}
          rows={3}
          value={brief}
        />
      </Field>
      <Field label="Your current website" optional>
        <Input
          inputMode="url"
          onChange={(event) => setSource(event.currentTarget.value)}
          placeholder="https://yourclub.com"
          value={source}
        />
      </Field>
      <Field
        hint="Up to three, one a line. Duna follows their structure and tone, never their words or brand."
        label="Websites you like"
        optional
      >
        <Textarea
          onChange={(event) => setInspiration(event.currentTarget.value)}
          rows={3}
          value={inspiration}
        />
      </Field>
      <Button
        disabled={!view.permissions.edit || Boolean(view.working)}
        loading={save.pending}
        type="submit"
        variant="secondary"
      >
        Save direction
      </Button>
    </form>
  );
}
