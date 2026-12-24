/**
 * The work behind a website change: write it, build a preview, check it, and
 * take a reviewed change live. It runs from the minute cron and right after
 * a person asks. Each piece of work is held with a lease; every save names
 * the lease, so a worker that lost it (crashed, timed out, or the person
 * discarded the change) saves nothing. Any step can run twice.
 *
 * Model: docs/state-machines/tla/WebsiteChange.tla.
 */
import { randomUUID } from "node:crypto";
import {
  getDatabase,
  getTransactionalDatabase,
  websiteAttachments,
  websiteChangeChecks,
  websiteChangeJobs,
  websiteChangeMessages,
  websiteChangePages,
  websiteChanges,
  websiteChangeWork,
  websitePages,
  websitePublishJobs,
  websiteRevisions,
  websiteSites,
  websiteSources,
  type WebsiteJobDoing,
} from "@duna/db";
import { report } from "@duna/observability";
import { and, asc, eq, inArray, isNull, lt, ne, or, sql } from "drizzle-orm";
import { resolveAskDunaActor } from "../../ask-duna-store";
import {
  closeWebsiteCredits,
  reserveWebsiteCredits,
  websitePermissions,
  type WebsiteTransaction,
} from "../../website-billing";
import { readApprovedImage, sniffMedia } from "./domains";
import { runSiteEditor, type EditorOutcome } from "./editor";
import {
  SITE_LIMITS,
  sitePages,
  type SiteChangeReview,
} from "./harness/policy";
import { dunaHosting, HostingError, type SiteHosting } from "./hosting";
import {
  githubSiteRepository,
  RepositoryError,
  type SiteRepository,
} from "./repository";
import { loadSiteCopy, restoreWrites, SiteDraft } from "./site-draft";
import { approvedDomainsView } from "./views";
import {
  changeCreditOperation,
  lockSource,
  recordLive,
  revisionDocument,
  WEBSITE_CHANGE_CREDITS,
} from "./workspace";

export interface WebsiteServices {
  readonly repository: (
    repository: string,
    directory: string,
  ) => SiteRepository;
  readonly hosting: SiteHosting;
  readonly edit: typeof runSiteEditor;
  readonly download: (url: string, maxBytes: number) => Promise<Uint8Array>;
}

type Work = typeof websiteChangeWork.$inferSelect & { leaseId: string };
type Job = typeof websitePublishJobs.$inferSelect & { leaseId: string };

/** Longer than a run may take, so two workers are never on one change. */
const LEASE_MS = 6 * 60_000;
const EDIT_MS = 230_000;
const ATTEMPTS = 3;
const REPAIRS = 2;
/** A preview that hasn't finished by now won't. */
const BUILD_MS = 30 * 60_000;

/** Someone else has this work now, or the person discarded it. */
class LeaseLost extends Error {}
/** The work can't be done; the message is for the person who asked. */
class WorkRefused extends Error {}

async function download(url: string, maxBytes: number): Promise<Uint8Array> {
  const response = await fetch(url, {
    redirect: "error",
    signal: AbortSignal.timeout(60_000),
  });
  if (!response.ok) throw new Error("An attached file couldn't be read.");
  if (Number(response.headers.get("content-length") ?? 0) > maxBytes)
    throw new WorkRefused("An attached file is too large.");
  const data = new Uint8Array(await response.arrayBuffer());
  if (data.byteLength > maxBytes)
    throw new WorkRefused("An attached file is too large.");
  return data;
}
const services: WebsiteServices = {
  repository: githubSiteRepository,
  hosting: dunaHosting,
  edit: runSiteEditor,
  download,
};

const transaction = <T>(work: (tx: WebsiteTransaction) => Promise<T>) =>
  getTransactionalDatabase().transaction(work);

// --- Leases -----------------------------------------------------------------------

const free = (expires: typeof websiteChangeWork.leaseExpiresAt) =>
  or(isNull(expires), lt(expires, new Date()));

async function claimWork(changeId: string): Promise<Work | undefined> {
  const [work] = await getDatabase()
    .update(websiteChangeWork)
    .set({
      leaseId: randomUUID(),
      leaseExpiresAt: new Date(Date.now() + LEASE_MS),
      attempts: sql`${websiteChangeWork.attempts} + 1`,
    })
    .where(
      and(
        eq(websiteChangeWork.changeId, changeId),
        ne(websiteChangeWork.phase, "idle"),
        free(websiteChangeWork.leaseExpiresAt),
      ),
    )
    .returning();
  return work as Work | undefined;
}

/**
 * Saves a step while this worker still holds the lease, and lets it go. The
 * site's source row is locked first, like every other write to a change.
 */
async function saveStep(
  work: Work,
  set: Partial<typeof websiteChangeWork.$inferInsert>,
  also: (
    tx: WebsiteTransaction,
    source: typeof websiteSources.$inferSelect,
  ) => Promise<void> = async () => undefined,
  keepLease = false,
) {
  await transaction(async (tx) => {
    const source = await lockSource(tx, work.siteId);
    const saved = await tx
      .update(websiteChangeWork)
      .set({
        ...set,
        ...(keepLease
          ? { leaseExpiresAt: new Date(Date.now() + LEASE_MS) }
          : { leaseId: null, leaseExpiresAt: null }),
      })
      .where(
        and(
          eq(websiteChangeWork.changeId, work.changeId),
          eq(websiteChangeWork.leaseId, work.leaseId),
        ),
      )
      .returning({ id: websiteChangeWork.changeId });
    if (!saved.length) throw new LeaseLost();
    await also(tx, source);
  });
}

const setJob = (
  tx: WebsiteTransaction,
  changeId: string,
  sequence: number,
  set: Partial<typeof websiteChangeJobs.$inferInsert>,
) =>
  tx
    .update(websiteChangeJobs)
    .set({ ...set, updatedAt: new Date() })
    .where(
      and(
        eq(websiteChangeJobs.changeId, changeId),
        eq(websiteChangeJobs.sequence, sequence),
      ),
    );
/** For the person watching. Losing one never stops the change. */
async function showDoing(changeId: string, doing: WebsiteJobDoing) {
  try {
    await getDatabase()
      .update(websiteChangeJobs)
      .set({ doing, updatedAt: new Date() })
      .where(
        and(
          eq(websiteChangeJobs.changeId, changeId),
          eq(websiteChangeJobs.sequence, 0),
          eq(websiteChangeJobs.status, "working"),
        ),
      );
  } catch {
    // The next step shows instead.
  }
}
const say = (
  tx: WebsiteTransaction,
  changeId: string,
  role: "duna" | "system",
  body: string,
) => tx.insert(websiteChangeMessages).values({ changeId, role, body });

const credits = (work: Work) => ({
  organizationId: work.organizationId,
  siteId: work.siteId,
  operationId: changeCreditOperation(work.changeId, work.round),
});

/** Ends a round without a preview. What it reserved goes back. */
async function endRound(
  work: Work,
  end: { readonly question: string } | { readonly failure: string },
) {
  await saveStep(
    work,
    { phase: "idle", attempts: 0, updatedAt: new Date() },
    async (tx) => {
      await closeWebsiteCredits(tx, { ...credits(work), credits: 0 });
      const asking = "question" in end;
      await tx
        .update(websiteChanges)
        .set({
          status: asking ? "asking" : "failed",
          creditsReserved: 0,
          updatedAt: new Date(),
        })
        .where(eq(websiteChanges.id, work.changeId));
      const sequence = work.phase === "build" ? 1 : 0;
      await setJob(
        tx,
        work.changeId,
        sequence,
        asking
          ? { status: "needs-you", question: end.question }
          : { status: "failed", finishedAt: new Date() },
      );
      await say(
        tx,
        work.changeId,
        asking ? "duna" : "system",
        asking ? end.question : end.failure,
      );
    },
  );
}

// --- Writing the change -------------------------------------------------------------

async function assertStillAllowed(work: Work) {
  const actor = await resolveAskDunaActor(
    work.requestedByPersonId,
    work.organizationId,
  ).catch(() => undefined);
  if (!actor || !websitePermissions(actor.roles).edit)
    throw new WorkRefused(
      "The person who asked can no longer change this website.",
    );
}

async function reserveCredits(work: Work) {
  try {
    await saveStep(
      work,
      {},
      async (tx) => {
        await reserveWebsiteCredits(tx, {
          ...credits(work),
          credits: WEBSITE_CHANGE_CREDITS,
        });
        await tx
          .update(websiteChanges)
          .set({ creditsReserved: WEBSITE_CHANGE_CREDITS })
          .where(eq(websiteChanges.id, work.changeId));
      },
      true,
    );
  } catch (error) {
    if (error instanceof Error && /subscription|credits/.test(error.message))
      throw new WorkRefused(
        "The website plan has no credits left for this change.",
      );
    throw error;
  }
}

async function applyFiles(
  draft: SiteDraft,
  work: Work,
  readAttachment: (id: string) => Promise<Uint8Array>,
) {
  for (const [path, file] of Object.entries(work.files ?? {})) {
    if (!file) draft.remove(path);
    else if ("text" in file) draft.write(path, file.text);
    else {
      const data =
        "attachmentId" in file
          ? await readAttachment(file.attachmentId)
          : (
              await readApprovedImage(
                file.address,
                (await approvedDomainsView(work.siteId)).map(
                  (row) => row.domain,
                ),
              ).catch((error: unknown) => {
                throw new WorkRefused(
                  error instanceof Error
                    ? error.message
                    : "An image couldn't be read.",
                );
              })
            ).data;
      const extension = path.split(".").at(-1)!.toLowerCase();
      if (sniffMedia(data)?.extension !== extension.replace("jpeg", "jpg"))
        throw new WorkRefused(`${path} isn't really a .${extension} file.`);
      draft.place(path, data);
    }
  }
}

async function edit(work: Work, use: WebsiteServices) {
  await assertStillAllowed(work);
  const db = getDatabase();
  const [[row], attachments, messages] = await Promise.all([
    db
      .select({
        source: websiteSources,
        site: websiteSites,
        change: websiteChanges,
      })
      .from(websiteChanges)
      .innerJoin(websiteSites, eq(websiteSites.id, websiteChanges.siteId))
      .innerJoin(
        websiteSources,
        eq(websiteSources.siteId, websiteChanges.siteId),
      )
      .where(eq(websiteChanges.id, work.changeId)),
    db
      .select()
      .from(websiteAttachments)
      .where(eq(websiteAttachments.changeId, work.changeId))
      .orderBy(asc(websiteAttachments.createdAt)),
    db
      .select()
      .from(websiteChangeMessages)
      .where(eq(websiteChangeMessages.changeId, work.changeId))
      .orderBy(asc(websiteChangeMessages.createdAt)),
  ]);
  const { source, site, change } = row!;
  await getDatabase()
    .update(websiteChangeJobs)
    .set({ status: "working", startedAt: new Date() })
    .where(
      and(
        eq(websiteChangeJobs.changeId, work.changeId),
        eq(websiteChangeJobs.sequence, 0),
        eq(websiteChangeJobs.status, "queued"),
      ),
    );

  const repository = use.repository(source.repository, source.directory);
  const draft = new SiteDraft(
    await loadSiteCopy(repository, source.liveCommit),
  );
  const conflicts = work.headCommit
    ? await draft.carry(repository, work.baseCommit, work.headCommit)
    : [];
  const readAttachment = async (id: string) => {
    const file = attachments.find((attachment) => attachment.id === id);
    if (!file) throw new WorkRefused("An attached file is gone.");
    return use.download(
      file.url,
      file.kind === "video" ? SITE_LIMITS.videoBytes : SITE_LIMITS.imageBytes,
    );
  };

  let outcome: Extract<EditorOutcome, { kind: "done" }> | undefined;
  if (work.files) await applyFiles(draft, work, readAttachment);
  else if (work.request || conflicts.length || work.buildError) {
    await reserveCredits(work);
    const answer = await use.edit({
      draft,
      club: site.name,
      request: work.request ?? change.requestText,
      conversation: messages.slice(-30).map((message) => ({
        role: message.role as "person" | "duna" | "system",
        body: message.body,
      })),
      attachments: attachments.map((file) => ({
        ...file,
        kind: file.kind as "image" | "video" | "document",
      })),
      approvedDomains: (await approvedDomainsView(site.id)).map(
        (domain) => domain.domain,
      ),
      conflicts,
      buildError: work.buildError ?? undefined,
      readAttachment,
      doing: (doing) => showDoing(work.changeId, doing),
      signal: AbortSignal.timeout(EDIT_MS),
    });
    if (answer.kind === "question") return endRound(work, answer);
    outcome = answer;
  }

  const writes = draft.writes();
  if (!writes.length)
    throw new WorkRefused(
      "Everything in this change is on the live site already.",
    );
  const review = draft.review();
  if (review.problems.length)
    throw new WorkRefused(
      review.problems
        .slice(0, 8)
        .map((problem) => problem.message)
        .join("\n"),
    );
  const title = outcome?.title ?? change.title;
  const commit = await repository.commit({
    parent: source.liveCommit,
    message: `Site change ${change.number}: ${title}`,
    files: writes,
  });
  await repository.point(work.branch, commit, { force: true });
  await saveStep(
    work,
    {
      phase: "build",
      baseCommit: source.liveCommit,
      headCommit: commit,
      summary: outcome?.summary ?? work.summary,
      deploymentId: null,
      buildError: null,
      attempts: 0,
      updatedAt: new Date(),
    },
    async (tx) => {
      await tx
        .update(websiteChanges)
        .set({
          title,
          ...(outcome ? { lane: outcome.lane } : {}),
          updatedAt: new Date(),
        })
        .where(eq(websiteChanges.id, work.changeId));
      await setJob(tx, work.changeId, 0, {
        status: "done",
        finishedAt: new Date(),
      });
      await setJob(tx, work.changeId, 1, {
        status: "working",
        startedAt: new Date(),
      });
      await saveReview(tx, work, review);
    },
  );
}

async function saveReview(
  tx: WebsiteTransaction,
  work: Work,
  review: SiteChangeReview,
) {
  const { changeId, siteId, organizationId } = work;
  const now = new Date();
  await tx
    .delete(websiteChangeChecks)
    .where(eq(websiteChangeChecks.changeId, changeId));
  await tx.insert(websiteChangeChecks).values([
    { changeId, kind: "build", status: "running" },
    {
      changeId,
      kind: "links",
      status: "passed",
      summary: "Every link and picture leads somewhere.",
      checkedAt: now,
    },
    {
      changeId,
      kind: "duna-areas-untouched",
      status: "passed",
      summary: "Booking, checkout and sign-in are the same as live.",
      checkedAt: now,
    },
    {
      changeId,
      kind: "pages-changed",
      status: review.notes.length ? "warning" : "passed",
      summary: review.notes.length
        ? review.notes.join(" ").slice(0, 600)
        : review.pages.length === 1
          ? "1 page changes."
          : `${review.pages.length} pages change.`,
      checkedAt: now,
    },
  ]);
  await tx
    .delete(websiteChangePages)
    .where(eq(websiteChangePages.changeId, changeId));
  for (const page of review.pages) {
    if (page.kind === "new")
      await tx
        .insert(websitePages)
        .values({
          siteId,
          organizationId,
          path: page.path,
          title: page.title,
          status: "draft",
        })
        .onConflictDoNothing();
    const [known] = await tx
      .select({ id: websitePages.id })
      .from(websitePages)
      .where(
        and(
          eq(websitePages.siteId, siteId),
          eq(websitePages.path, page.path),
          ne(websitePages.status, "removed"),
        ),
      );
    if (known)
      await tx
        .insert(websiteChangePages)
        .values({ changeId, pageId: known.id, kind: page.kind });
  }
}

// --- Building the preview --------------------------------------------------------------

async function build(work: Work, use: WebsiteServices) {
  const source = (await getDatabase().query.websiteSources.findFirst({
    where: eq(websiteSources.siteId, work.siteId),
  }))!;
  const commit = work.headCommit!;
  const preview = work.deploymentId
    ? await use.hosting.status(source.hostingProjectId, work.deploymentId)
    : await use.hosting.build({
        projectId: source.hostingProjectId,
        repository: source.repository,
        branch: work.branch,
        commit,
        live: false,
        key: `preview:${commit}`,
      });
  if (preview.state === "building") {
    if (Date.now() - work.updatedAt.getTime() > BUILD_MS)
      throw new WorkRefused("The preview took too long to build. Try again.");
    return saveStep(work, { deploymentId: preview.id, attempts: 0 });
  }
  if (preview.state === "failed") {
    const log = await use.hosting.buildError(preview.id);
    if (work.files || work.repairs >= REPAIRS)
      throw new WorkRefused(
        work.files
          ? `The site didn't build with these files.\n${log.slice(-1_500)}`
          : "Duna couldn't make this change build. Your live site is the same. Try asking for it another way.",
      );
    return saveStep(
      work,
      {
        phase: "edit",
        buildError: log || "The build failed without saying why.",
        repairs: work.repairs + 1,
        deploymentId: null,
        attempts: 0,
        updatedAt: new Date(),
      },
      async (tx) => {
        await setJob(tx, work.changeId, 0, {
          status: "working",
          finishedAt: null,
        });
        await setJob(tx, work.changeId, 1, { status: "queued" });
      },
    );
  }

  const link = await use.hosting.shareLink(preview);
  await saveStep(
    work,
    { phase: "idle", attempts: 0, updatedAt: new Date() },
    async (tx, current) => {
      const [change] = await tx
        .select()
        .from(websiteChanges)
        .where(eq(websiteChanges.id, work.changeId));
      const [revision] = await tx
        .insert(websiteRevisions)
        .values({
          siteId: work.siteId,
          organizationId: work.organizationId,
          createdBy: work.requestedByPersonId,
          operationId: `change:${work.changeId}:${commit}`,
          brief: change!.title,
          document: revisionDocument(commit),
          deploymentId: preview.id,
          deploymentUrl: preview.url,
          status: "draft",
        })
        .returning({ id: websiteRevisions.id });
      const used = await closeWebsiteCredits(tx, {
        ...credits(work),
        credits: WEBSITE_CHANGE_CREDITS,
      });
      const now = new Date();
      await tx
        .update(websiteChanges)
        .set({
          status:
            current.liveCommit === work.baseCommit
              ? "ready-for-review"
              : "out-of-date",
          previewRevisionId: revision!.id,
          previewUrl: link ?? preview.url,
          creditsReserved: 0,
          creditsSpent: change!.creditsSpent + used,
          updatedAt: now,
        })
        .where(eq(websiteChanges.id, work.changeId));
      await tx
        .update(websiteChangeChecks)
        .set({
          status: "passed",
          summary: "The preview built.",
          checkedAt: now,
        })
        .where(
          and(
            eq(websiteChangeChecks.changeId, work.changeId),
            eq(websiteChangeChecks.kind, "build"),
          ),
        );
      await setJob(tx, work.changeId, 1, { status: "done", finishedAt: now });
      await setJob(tx, work.changeId, 2, {
        status: "done",
        startedAt: now,
        finishedAt: now,
      });
      await say(
        tx,
        work.changeId,
        "duna",
        work.summary ?? "The change is on the newest live version now.",
      );
    },
  );
}

async function runWork(changeId: string, use: WebsiteServices) {
  const work = await claimWork(changeId);
  if (!work) return;
  try {
    if (work.phase === "edit") await edit(work, use);
    else await build(work, use);
  } catch (error) {
    if (error instanceof LeaseLost) return;
    const refused = error instanceof WorkRefused;
    if (!refused)
      report(error, {
        event: "website.change.failed",
        fields: { changeId, phase: work.phase, attempt: work.attempts },
      });
    try {
      if (refused || work.attempts >= ATTEMPTS)
        await endRound(work, {
          failure: refused
            ? error.message
            : "Duna couldn't finish this change. Your live site is the same. Try again in a few minutes.",
        });
      else await saveStep(work, {});
    } catch (ending) {
      if (!(ending instanceof LeaseLost)) throw ending;
    }
  }
}

// --- Going live ---------------------------------------------------------------------------

async function claimJob(id: string): Promise<Job | undefined> {
  const [job] = await getDatabase()
    .update(websitePublishJobs)
    .set({
      leaseId: randomUUID(),
      leaseExpiresAt: new Date(Date.now() + LEASE_MS),
    })
    .where(
      and(
        eq(websitePublishJobs.id, id),
        inArray(websitePublishJobs.status, ["queued", "deploying"]),
        or(
          isNull(websitePublishJobs.leaseExpiresAt),
          lt(websitePublishJobs.leaseExpiresAt, new Date()),
        ),
      ),
    )
    .returning();
  return job as Job | undefined;
}
async function saveJob(
  tx: WebsiteTransaction,
  job: Job,
  set: Partial<typeof websitePublishJobs.$inferInsert>,
  keepLease = false,
) {
  const saved = await tx
    .update(websitePublishJobs)
    .set({
      ...set,
      ...(keepLease ? {} : { leaseId: null, leaseExpiresAt: null }),
      updatedAt: new Date(),
    })
    .where(
      and(
        eq(websitePublishJobs.id, job.id),
        eq(websitePublishJobs.leaseId, job.leaseId),
      ),
    )
    .returning({ id: websitePublishJobs.id });
  if (!saved.length) throw new LeaseLost();
}

/** Undo and restore make the version they bring back. */
async function buildEarlierVersion(
  job: Job,
  repository: SiteRepository,
): Promise<Job> {
  const live = await loadSiteCopy(repository, job.baseCommit);
  const { writes, review } = await restoreWrites(
    repository,
    live,
    job.restoresCommit!,
  );
  if (!writes.length)
    throw new WorkRefused("That version looks the same as what is live.");
  if (review.problems.length)
    throw new WorkRefused(
      `That version no longer works with Duna: ${review.problems[0]!.message}`,
    );
  const commit = await repository.commit({
    parent: job.baseCommit,
    message: job.kind === "undo" ? "Undo a site change" : "Restore the site",
    files: writes,
  });
  return transaction(async (tx) => {
    const [revision] = await tx
      .insert(websiteRevisions)
      .values({
        siteId: job.siteId,
        organizationId: job.organizationId,
        createdBy: job.actorPersonId,
        operationId: `publish:${job.id}`,
        brief: job.kind === "undo" ? "Undo" : "Restore",
        document: revisionDocument(commit),
        status: "draft",
      })
      .returning({ id: websiteRevisions.id });
    const set = { revisionId: revision!.id, targetCommit: commit };
    await saveJob(tx, job, set, true);
    return { ...job, ...set };
  });
}

async function publish(claimed: Job, use: WebsiteServices) {
  let job = claimed;
  const source = (await getDatabase().query.websiteSources.findFirst({
    where: eq(websiteSources.siteId, job.siteId),
  }))!;
  const repository = use.repository(source.repository, source.directory);
  if (!job.targetCommit) job = await buildEarlierVersion(job, repository);
  const target = job.targetCommit!;

  if (job.status === "queued") {
    const head = await repository.head(source.branch);
    if (head !== target) {
      if (head !== job.baseCommit)
        throw new WorkRefused(
          "Duna updated this site in the meantime. Contact Duna to bring it up to date, then publish again.",
        );
      await repository.point(source.branch, target);
    }
    const started = await use.hosting.build({
      projectId: source.hostingProjectId,
      repository: source.repository,
      branch: source.branch,
      commit: target,
      live: true,
      key: `publish:${job.id}`,
    });
    // Hosting is read on the next run; it needs a minute anyway.
    return transaction((tx) =>
      saveJob(tx, job, { status: "deploying", deploymentId: started.id }),
    );
  }

  const deployment = await use.hosting.status(
    source.hostingProjectId,
    job.deploymentId!,
  );
  if (deployment.state === "building")
    return transaction((tx) => saveJob(tx, job, {}));
  if (deployment.state === "failed") {
    // Hosting keeps serving the version before; put the branch back to it.
    if ((await repository.head(source.branch)) === target)
      await repository.point(source.branch, job.baseCommit, { force: true });
    throw new WorkRefused(
      "Hosting couldn't put this version live. The site is still the version before.",
    );
  }
  const live = await loadSiteCopy(repository, target);
  await transaction(async (tx) => {
    const locked = await lockSource(tx, job.siteId);
    await saveJob(tx, job, { status: "published" });
    if (job.kind === "publish" && job.changeId)
      await tx
        .update(websiteChanges)
        .set({
          status: "published",
          publishedAt: new Date(),
          updatedAt: new Date(),
        })
        .where(eq(websiteChanges.id, job.changeId));
    await tx
      .update(websiteRevisions)
      .set({
        status: "published",
        deploymentId: deployment.id,
        deploymentUrl: deployment.url,
      })
      .where(eq(websiteRevisions.id, job.revisionId!));
    await recordLive(tx, {
      source: locked,
      commit: target,
      event: {
        kind: job.kind,
        changeId: job.changeId,
        revisionId: job.revisionId!,
        reversesEventId: job.reversesEventId,
        actorPersonId: job.actorPersonId,
      },
      pages: sitePages(live.manifest, live.files.keys()),
    });
  });
}

/** A provider that refused started nothing; anything else is tried again. */
const refusedByProvider = (error: unknown) =>
  (error instanceof RepositoryError || error instanceof HostingError) &&
  error.status >= 400 &&
  error.status < 500 &&
  ![408, 409, 425, 429].includes(error.status);

async function runPublish(id: string, use: WebsiteServices) {
  const job = await claimJob(id);
  if (!job) return;
  try {
    await publish(job, use);
  } catch (error) {
    if (error instanceof LeaseLost) return;
    const refused = error instanceof WorkRefused;
    if (!refused)
      report(error, {
        event: "website.publish.failed",
        fields: { jobId: id, status: job.status },
      });
    try {
      // Once hosting has the version, only hosting can say it failed.
      const over =
        refused || (job.status === "queued" && refusedByProvider(error));
      if (over && !refused) await putBranchBack(job, use);
      await transaction((tx) =>
        saveJob(
          tx,
          job,
          over
            ? {
                status: "failed",
                error: refused
                  ? error.message
                  : "Duna Hosting didn't accept this version. The site is the same as before.",
              }
            : {},
        ),
      );
    } catch (ending) {
      if (!(ending instanceof LeaseLost)) throw ending;
    }
  }
}
async function putBranchBack(job: Job, use: WebsiteServices) {
  const [current] = await getDatabase()
    .select({ job: websitePublishJobs, source: websiteSources })
    .from(websitePublishJobs)
    .innerJoin(
      websiteSources,
      eq(websiteSources.siteId, websitePublishJobs.siteId),
    )
    .where(eq(websitePublishJobs.id, job.id));
  const { source } = current!;
  const repository = use.repository(source.repository, source.directory);
  const target = current!.job.targetCommit;
  if (target && (await repository.head(source.branch)) === target)
    await repository.point(source.branch, job.baseCommit, { force: true });
}

// --- One run ---------------------------------------------------------------------------------

/**
 * Moves everything that is waiting one step on. Safe to run as often, and as
 * many times at once, as it likes.
 */
export async function runWebsiteWork(
  use: Partial<WebsiteServices> = {},
): Promise<{ readonly changes: number; readonly publishes: number }> {
  const db = getDatabase();
  const all = { ...services, ...use };
  const due = (phase: "edit" | "build", limit: number) =>
    db
      .select({ id: websiteChangeWork.changeId })
      .from(websiteChangeWork)
      .where(
        and(
          eq(websiteChangeWork.phase, phase),
          free(websiteChangeWork.leaseExpiresAt),
        ),
      )
      .orderBy(asc(websiteChangeWork.updatedAt))
      .limit(limit);
  const [edits, builds, publishes] = await Promise.all([
    due("edit", 4),
    due("build", 20),
    db
      .select({ id: websitePublishJobs.id })
      .from(websitePublishJobs)
      .where(inArray(websitePublishJobs.status, ["queued", "deploying"]))
      .orderBy(asc(websitePublishJobs.updatedAt))
      .limit(20),
  ]);
  const changes = [...edits, ...builds];
  await Promise.all([
    ...changes.map(({ id }) => runWork(id, all)),
    ...publishes.map(({ id }) => runPublish(id, all)),
  ]);
  return { changes: changes.length, publishes: publishes.length };
}
