/**
 * What a person can do with their club's website: ask for a change, send
 * files, answer, publish, undo. Everything here is quick and only records
 * what was asked; ./worker.ts does the work. The rules (who may do what,
 * which states allow what) live here once, for HQ, Ask Duna and MCP alike.
 *
 * Lock order, everywhere: the site's source row, then a change's work row.
 */
import {
  auditLog,
  getDatabase,
  getTransactionalDatabase,
  organizations,
  websiteApprovedDomains,
  websiteAttachments,
  websiteChangeChecks,
  websiteChangeJobs,
  websiteChangeMessages,
  websiteChangePages,
  websiteChanges,
  websiteChangeWork,
  websitePages,
  websitePublishEvents,
  websitePublishJobs,
  websiteRevisions,
  websiteSites,
  websiteSources,
  type WebsiteFileInput,
} from "@duna/db";
import {
  and,
  asc,
  desc,
  eq,
  inArray,
  isNull,
  notInArray,
  sql,
} from "drizzle-orm";
import type { z } from "zod";
import type { ApiActor } from "../../context";
import type {
  websiteWorkspaceConnectInputSchema,
  websiteWorkspaceProposeFilesInputSchema,
  WebsiteWorkspacePublishing,
} from "../../contracts/website-workspace";
import { consumeRateLimit } from "../../rate-limit";
import {
  closeWebsiteCredits,
  getWebsiteBilling,
  websitePermissions,
  type WebsiteTransaction,
} from "../../website-billing";
import {
  isApprovedAddress,
  normaliseApprovedDomain,
  siteReaderConfigured,
} from "./domains";
import { siteEditorConfigured } from "./editor";
import { WebsiteRefusal } from "./errors";
import { SITE_MANIFEST_FILE, sitePathAccess } from "./harness/manifest";
import { SITE_LIMITS, sitePages } from "./harness/policy";
import {
  dunaHosting,
  normaliseSiteDomain,
  siteHostingConfigured,
} from "./hosting";
import { previewHost } from "./preview-address";
import {
  assertRepositoryPlace,
  githubSiteRepository,
  siteRepositoryConfigured,
} from "./repository";
import { loadSiteCopy, SiteDraft, type SiteCopy } from "./site-draft";
import {
  approvedDomainsView,
  attachmentView,
  changesView,
  changeView,
  FINISHED_CHANGES,
  pagesView,
  publishingView,
  sitesView,
  versionsView,
} from "./views";

/** What one round of Duna's editor costs. */
export const WEBSITE_CHANGE_CREDITS = 25;
const OPEN_CHANGES = 10;
const APPROVED_DOMAINS = 20;
const DOCUMENT_TYPES = new Set([
  "application/pdf",
  "text/plain",
  "text/markdown",
  "text/csv",
]);
const DOCUMENT_BYTES = 10_000_000;
export const CHANGE_JOBS = [
  "Make the change",
  "Build a preview",
  "Check the site",
] as const;

export const changeCreditOperation = (changeId: string, round: number) =>
  `change:${changeId}:${round}`;

/** What is set up here; HQ says plainly what isn't. */
export const websiteWorkspaceSetup = () => ({
  editor: siteEditorConfigured(),
  hosting: siteRepositoryConfigured() && siteHostingConfigured(),
  reader: siteReaderConfigured(),
  uploads: Boolean(process.env.BLOB_READ_WRITE_TOKEN?.trim()),
  /** Previews on their own address, for editing on the club's site. */
  onSite: Boolean(previewHost()),
});

function clubOf(actor: ApiActor, need: "edit" | "publish"): string {
  const may = websitePermissions(actor.roles);
  if (actor.isDemo || !actor.organizationId || !may[need])
    throw new WebsiteRefusal(
      "denied",
      need === "publish"
        ? "Only an owner of the club can do this."
        : "Only the club's owners and managers can change the website.",
    );
  return actor.organizationId;
}
export async function siteFor(
  actor: ApiActor,
  siteId: string,
  need: "edit" | "publish" = "edit",
) {
  const organizationId = clubOf(actor, need);
  const [row] = await getDatabase()
    .select({ site: websiteSites, source: websiteSources })
    .from(websiteSites)
    .innerJoin(websiteSources, eq(websiteSources.siteId, websiteSites.id))
    .where(
      and(
        eq(websiteSites.id, siteId),
        eq(websiteSites.organizationId, organizationId),
      ),
    );
  if (!row)
    throw new WebsiteRefusal("not-found", "This website isn't your club's.");
  return row;
}
async function changeFor(
  actor: ApiActor,
  changeId: string,
  need: "edit" | "publish" = "edit",
) {
  const organizationId = clubOf(actor, need);
  const change = await getDatabase().query.websiteChanges.findFirst({
    where: and(
      eq(websiteChanges.id, changeId),
      eq(websiteChanges.organizationId, organizationId),
    ),
  });
  if (!change)
    throw new WebsiteRefusal("not-found", "This change isn't your club's.");
  return change;
}

export const listSites = async (actor: ApiActor) => ({
  sites: await sitesView(clubOf(actor, "edit")),
});
export async function listPages(actor: ApiActor, siteId: string) {
  await siteFor(actor, siteId);
  return { siteId, pages: await pagesView(siteId) };
}
export async function listChanges(
  actor: ApiActor,
  siteId: string,
  status?: string,
) {
  await siteFor(actor, siteId);
  const changes = await changesView(siteId);
  return {
    siteId,
    changes: status
      ? changes.filter((change) => change.status === status)
      : changes,
  };
}
export const getChange = async (actor: ApiActor, changeId: string) =>
  changeView(await changeFor(actor, changeId));
export async function listVersions(actor: ApiActor, siteId: string) {
  await siteFor(actor, siteId);
  return { siteId, events: await versionsView(siteId) };
}

async function audit(
  tx: WebsiteTransaction,
  entry: {
    readonly actor: ApiActor;
    readonly organizationId: string;
    readonly action: string;
    readonly entityId: string;
    readonly reason: string;
  },
) {
  await tx.insert(auditLog).values({
    organizationId: entry.organizationId,
    actorPersonId: entry.actor.personId,
    actorType: "person",
    action: entry.action,
    entityType: "website",
    entityId: entry.entityId,
    reason: entry.reason,
  });
}
const transaction = <T>(work: (tx: WebsiteTransaction) => Promise<T>) =>
  getTransactionalDatabase().transaction(work);

export async function lockSource(tx: WebsiteTransaction, siteId: string) {
  const [source] = await tx
    .select()
    .from(websiteSources)
    .where(eq(websiteSources.siteId, siteId))
    .for("update");
  if (!source)
    throw new WebsiteRefusal("not-found", "This website isn't connected.");
  return source;
}
async function lockWork(tx: WebsiteTransaction, changeId: string) {
  const [work] = await tx
    .select()
    .from(websiteChangeWork)
    .where(eq(websiteChangeWork.changeId, changeId))
    .for("update");
  const [change] = await tx
    .select()
    .from(websiteChanges)
    .where(eq(websiteChanges.id, changeId));
  if (!work || !change)
    throw new WebsiteRefusal("not-found", "This change is gone.");
  return { work, change };
}
async function activePublish(tx: WebsiteTransaction, siteId: string) {
  const [job] = await tx
    .select()
    .from(websitePublishJobs)
    .where(
      and(
        eq(websitePublishJobs.siteId, siteId),
        inArray(websitePublishJobs.status, ["queued", "deploying"]),
      ),
    );
  return job;
}

/** Refuses before anything is recorded when Duna couldn't do the work. */
async function assertDunaCanEdit(actor: ApiActor, siteId: string) {
  if (!siteEditorConfigured())
    throw new WebsiteRefusal(
      "not-configured",
      "Duna's editor isn't set up here yet, so it can't make changes.",
    );
  assertHosted();
  const billing = await getWebsiteBilling(actor, siteId);
  if (!billing.active)
    throw new WebsiteRefusal(
      "plan",
      "Start the website plan to have Duna make changes. Your site stays online either way.",
    );
  if (billing.creditsAvailable < WEBSITE_CHANGE_CREDITS)
    throw new WebsiteRefusal(
      "plan",
      `A change uses ${WEBSITE_CHANGE_CREDITS} credits and ${billing.creditsAvailable} are left this month.`,
    );
}
function assertHosted() {
  if (!siteRepositoryConfigured() || !siteHostingConfigured())
    throw new WebsiteRefusal(
      "not-configured",
      "Duna Hosting isn't connected here yet, so changes can't be built.",
    );
}
async function assertPace(organizationId: string) {
  const { allowed } = await consumeRateLimit({
    key: `website-change:${organizationId}`,
    capacity: 20,
    refillPerMinute: 0.5,
    now: new Date(),
  });
  if (!allowed)
    throw new WebsiteRefusal(
      "conflict",
      "That's a lot of changes at once. Wait a few minutes and try again.",
    );
}

interface Round {
  readonly request?: string;
  readonly files?: Record<string, WebsiteFileInput>;
  readonly summary?: string;
}
async function resetProgress(tx: WebsiteTransaction, changeId: string) {
  await tx
    .delete(websiteChangeJobs)
    .where(eq(websiteChangeJobs.changeId, changeId));
  await tx
    .delete(websiteChangeChecks)
    .where(eq(websiteChangeChecks.changeId, changeId));
  await tx
    .delete(websiteChangePages)
    .where(eq(websiteChangePages.changeId, changeId));
  await tx
    .insert(websiteChangeJobs)
    .values(
      CHANGE_JOBS.map((title, sequence) => ({ changeId, sequence, title })),
    );
}
async function sendAttachments(
  tx: WebsiteTransaction,
  siteId: string,
  changeId: string,
  ids: readonly string[],
) {
  if (!ids.length) return;
  const sent = await tx
    .update(websiteAttachments)
    .set({ changeId })
    .where(
      and(
        inArray(websiteAttachments.id, [...ids]),
        eq(websiteAttachments.siteId, siteId),
        isNull(websiteAttachments.changeId),
      ),
    )
    .returning({ id: websiteAttachments.id });
  if (sent.length !== new Set(ids).size)
    throw new WebsiteRefusal(
      "invalid",
      "One of the attached files is gone. Attach it again.",
    );
}

async function startChange(
  tx: WebsiteTransaction,
  actor: ApiActor,
  input: {
    readonly changeId: string;
    readonly siteId: string;
    readonly title: string;
    readonly requestText: string;
    readonly attachmentIds: readonly string[];
    readonly round: Round;
  },
) {
  const source = await lockSource(tx, input.siteId);
  const others = await tx
    .select({
      id: websiteChanges.id,
      number: websiteChanges.number,
      status: websiteChanges.status,
    })
    .from(websiteChanges)
    .where(eq(websiteChanges.siteId, input.siteId));
  if (others.some((change) => change.id === input.changeId)) return;
  if (
    others.filter((change) => !FINISHED_CHANGES.includes(change.status))
      .length >= OPEN_CHANGES
  )
    throw new WebsiteRefusal(
      "conflict",
      `${OPEN_CHANGES} changes are open already. Publish or discard one first.`,
    );
  const [live] = await tx
    .select({ id: websiteSites.publishedRevisionId })
    .from(websiteSites)
    .where(eq(websiteSites.id, input.siteId));
  const number = Math.max(0, ...others.map((change) => change.number)) + 1;
  const created = await tx
    .insert(websiteChanges)
    .values({
      id: input.changeId,
      siteId: input.siteId,
      organizationId: source.organizationId,
      number,
      title: input.title,
      lane: "content",
      status: "in-progress",
      requestText: input.requestText,
      askedByPersonId: actor.personId,
      baseRevisionId: live?.id,
    })
    .onConflictDoNothing()
    .returning({ id: websiteChanges.id });
  if (!created.length)
    throw new WebsiteRefusal("conflict", "Ask for this change again.");
  await tx.insert(websiteChangeWork).values({
    changeId: input.changeId,
    siteId: input.siteId,
    organizationId: source.organizationId,
    requestedByPersonId: actor.personId,
    branch: `site-change/${source.directory.split("/").at(-1)}/${number}-${input.changeId.slice(0, 8)}`,
    baseCommit: source.liveCommit,
    ...input.round,
  });
  await tx.insert(websiteChangeMessages).values({
    changeId: input.changeId,
    role: "person",
    authorPersonId: actor.personId,
    body: input.requestText,
  });
  await resetProgress(tx, input.changeId);
  await sendAttachments(tx, input.siteId, input.changeId, input.attachmentIds);
  await audit(tx, {
    actor,
    organizationId: source.organizationId,
    action: "website.change_requested",
    entityId: input.changeId,
    reason: "A person asked for a website change; nothing published.",
  });
}

/** Another go at an open change. Refused while Duna is still on it. */
async function continueChange(
  tx: WebsiteTransaction,
  actor: ApiActor,
  input: {
    readonly change: typeof websiteChanges.$inferSelect;
    readonly message?: string;
    readonly attachmentIds?: readonly string[];
    readonly round: Round;
  },
) {
  await lockSource(tx, input.change.siteId);
  const { work, change } = await lockWork(tx, input.change.id);
  if (FINISHED_CHANGES.includes(change.status))
    throw new WebsiteRefusal(
      "conflict",
      "This change is finished. Ask for a new one.",
    );
  if (work.phase !== "idle")
    throw new WebsiteRefusal(
      "conflict",
      "Duna is still working on this change. Wait for it to finish.",
    );
  if ((await activePublish(tx, change.siteId))?.changeId === change.id)
    throw new WebsiteRefusal("conflict", "This change is being published.");
  await tx
    .update(websiteChangeWork)
    .set({
      phase: "edit",
      round: work.round + 1,
      requestedByPersonId: actor.personId,
      request: input.round.request ?? null,
      files: input.round.files ?? null,
      summary: input.round.summary ?? null,
      deploymentId: null,
      buildError: null,
      attempts: 0,
      repairs: 0,
      leaseId: null,
      leaseExpiresAt: null,
      updatedAt: new Date(),
    })
    .where(eq(websiteChangeWork.changeId, change.id));
  // The last finished version keeps its link: it is on the screen until the
  // next one is ready.
  await tx
    .update(websiteChanges)
    .set({ status: "in-progress", updatedAt: new Date() })
    .where(eq(websiteChanges.id, change.id));
  if (input.message)
    await tx.insert(websiteChangeMessages).values({
      changeId: change.id,
      role: "person",
      authorPersonId: actor.personId,
      body: input.message,
    });
  await resetProgress(tx, change.id);
  await sendAttachments(
    tx,
    change.siteId,
    change.id,
    input.attachmentIds ?? [],
  );
}

const firstLine = (text: string) => {
  const line = text.trim().split("\n")[0]!.trim();
  return line.length > 80 ? `${line.slice(0, 77).trimEnd()}...` : line;
};

const withContext = (request: string, context?: string) =>
  context ? `${request}\n\n(${context})` : request;

export async function createChange(
  actor: ApiActor,
  input: {
    readonly siteId: string;
    readonly changeId: string;
    readonly requestText: string;
    readonly attachmentIds: readonly string[];
    /** What Duna's editor should know but the person didn't type. */
    readonly context?: string;
  },
  /** Runs once the change is there, in the same transaction. */
  alongside?: (tx: WebsiteTransaction) => Promise<void>,
) {
  const { source } = await siteFor(actor, input.siteId);
  const asked = await getDatabase().query.websiteChanges.findFirst({
    where: and(
      eq(websiteChanges.id, input.changeId),
      eq(websiteChanges.siteId, input.siteId),
    ),
  });
  if (asked) return changeView(asked);
  await assertDunaCanEdit(actor, input.siteId);
  await assertPace(source.organizationId);
  await transaction(async (tx) => {
    await startChange(tx, actor, {
      ...input,
      title: firstLine(input.requestText),
      round: { request: withContext(input.requestText, input.context) },
    });
    await alongside?.(tx);
  });
  return getChange(actor, input.changeId);
}

export async function sendMessage(
  actor: ApiActor,
  input: {
    readonly changeId: string;
    readonly body: string;
    readonly attachmentIds?: readonly string[];
    readonly context?: string;
  },
) {
  const change = await changeFor(actor, input.changeId);
  await assertDunaCanEdit(actor, change.siteId);
  await assertPace(change.organizationId);
  await transaction((tx) =>
    continueChange(tx, actor, {
      change,
      message: input.body,
      attachmentIds: input.attachmentIds,
      round: { request: withContext(input.body, input.context) },
    }),
  );
  return getChange(actor, change.id);
}

/** Moves a change onto the live site as it is now, keeping what it did. */
export async function refreshChange(actor: ApiActor, changeId: string) {
  const change = await changeFor(actor, changeId);
  assertHosted();
  await transaction((tx) => continueChange(tx, actor, { change, round: {} }));
  return getChange(actor, change.id);
}

export async function discardChange(actor: ApiActor, changeId: string) {
  const { id, siteId } = await changeFor(actor, changeId);
  await transaction(async (tx) => {
    await lockSource(tx, siteId);
    const { work, change } = await lockWork(tx, id);
    if (change.status === "discarded") return;
    if (FINISHED_CHANGES.includes(change.status))
      throw new WebsiteRefusal(
        "conflict",
        "This change was published. Undo it from Versions instead.",
      );
    if ((await activePublish(tx, siteId))?.changeId === id)
      throw new WebsiteRefusal("conflict", "This change is being published.");
    // Taking the lease away stops a worker that is still on it.
    await tx
      .update(websiteChangeWork)
      .set({
        phase: "idle",
        leaseId: null,
        leaseExpiresAt: null,
        updatedAt: new Date(),
      })
      .where(eq(websiteChangeWork.changeId, id));
    await closeWebsiteCredits(tx, {
      organizationId: change.organizationId,
      siteId,
      operationId: changeCreditOperation(id, work.round),
      credits: 0,
    });
    await tx
      .update(websiteChanges)
      .set({
        status: "discarded",
        discardedAt: new Date(),
        creditsReserved: 0,
        updatedAt: new Date(),
      })
      .where(eq(websiteChanges.id, id));
    await audit(tx, {
      actor,
      organizationId: change.organizationId,
      action: "website.change_discarded",
      entityId: id,
      reason: "A person discarded a website change; the live site is the same.",
    });
  });
  return getChange(actor, changeId);
}

// --- Attachments and approved websites --------------------------------------

const attachmentKind = (contentType: string) =>
  /^image\/(?:png|jpeg|webp|avif|gif)$/.test(contentType)
    ? ("image" as const)
    : /^video\/(?:mp4|webm)$/.test(contentType)
      ? ("video" as const)
      : DOCUMENT_TYPES.has(contentType)
        ? ("document" as const)
        : undefined;

/** What may be attached; the upload route asks this before it lets one in. */
export function attachmentRules(contentType: string) {
  const kind = attachmentKind(contentType);
  if (!kind)
    throw new WebsiteRefusal(
      "invalid",
      "Attach a picture (PNG, JPEG, WebP, AVIF, GIF), a video (MP4, WebM), or a PDF, text or CSV file.",
    );
  return {
    kind,
    maxBytes:
      kind === "image"
        ? SITE_LIMITS.imageBytes
        : kind === "video"
          ? SITE_LIMITS.videoBytes
          : DOCUMENT_BYTES,
  };
}
export const attachmentFolder = (organizationId: string, siteId: string) =>
  `websites/${organizationId}/${siteId}/`;

export async function addAttachment(
  actor: ApiActor,
  input: {
    readonly siteId: string;
    readonly url: string;
    readonly fileName: string;
    readonly contentType: string;
    readonly bytes: number;
  },
) {
  const { source } = await siteFor(actor, input.siteId);
  const { kind, maxBytes } = attachmentRules(input.contentType);
  if (input.bytes > maxBytes)
    throw new WebsiteRefusal(
      "invalid",
      `That ${kind} is larger than ${maxBytes / 1_000_000} MB.`,
    );
  const url = new URL(input.url);
  if (
    url.protocol !== "https:" ||
    !url.hostname.endsWith(".public.blob.vercel-storage.com") ||
    !url.pathname.startsWith(
      `/${attachmentFolder(source.organizationId, input.siteId)}`,
    )
  )
    throw new WebsiteRefusal("invalid", "Upload the file to Duna first.");
  const [saved] = await getDatabase()
    .insert(websiteAttachments)
    .values({
      ...input,
      kind,
      organizationId: source.organizationId,
      uploadedByPersonId: actor.personId,
    })
    .returning();
  return attachmentView(saved!);
}

export async function listApprovedDomains(actor: ApiActor, siteId: string) {
  await siteFor(actor, siteId);
  return { siteId, domains: await approvedDomainsView(siteId) };
}
export async function approveDomain(
  actor: ApiActor,
  siteId: string,
  address: string,
) {
  const { source } = await siteFor(actor, siteId);
  const domain = normaliseApprovedDomain(address);
  if (!domain)
    throw new WebsiteRefusal(
      "invalid",
      "Enter one public website, like yourclub.com. Shared hosts can't be approved as a whole.",
    );
  await transaction(async (tx) => {
    await lockSource(tx, siteId);
    const approved = await tx
      .select({ domain: websiteApprovedDomains.domain })
      .from(websiteApprovedDomains)
      .where(eq(websiteApprovedDomains.siteId, siteId));
    if (approved.some((row) => row.domain === domain)) return;
    if (approved.length >= APPROVED_DOMAINS)
      throw new WebsiteRefusal(
        "conflict",
        `${APPROVED_DOMAINS} websites are approved already. Remove one first.`,
      );
    await tx.insert(websiteApprovedDomains).values({
      siteId,
      organizationId: source.organizationId,
      domain,
      approvedByPersonId: actor.personId,
    });
    await audit(tx, {
      actor,
      organizationId: source.organizationId,
      action: "website.domain_approved",
      entityId: siteId,
      reason: `Duna may read ${domain} for this website.`,
    });
  });
  return listApprovedDomains(actor, siteId);
}
export async function removeApprovedDomain(
  actor: ApiActor,
  siteId: string,
  domain: string,
) {
  const { source } = await siteFor(actor, siteId);
  await transaction(async (tx) => {
    const removed = await tx
      .delete(websiteApprovedDomains)
      .where(
        and(
          eq(websiteApprovedDomains.siteId, siteId),
          eq(websiteApprovedDomains.domain, domain),
        ),
      )
      .returning({ id: websiteApprovedDomains.id });
    if (removed.length)
      await audit(tx, {
        actor,
        organizationId: source.organizationId,
        action: "website.domain_removed",
        entityId: siteId,
        reason: `Duna may no longer read ${domain} for this website.`,
      });
  });
  return listApprovedDomains(actor, siteId);
}

// --- The site's files, for a person's own assistant ---------------------------

async function copyFor(
  actor: ApiActor,
  input: { readonly siteId: string; readonly changeId?: string },
): Promise<SiteCopy> {
  const { source } = await siteFor(actor, input.siteId);
  assertHosted();
  let commit = source.liveCommit;
  if (input.changeId) {
    const change = await changeFor(actor, input.changeId);
    const [work] = await getDatabase()
      .select()
      .from(websiteChangeWork)
      .where(eq(websiteChangeWork.changeId, change.id));
    if (change.siteId !== input.siteId || !work?.headCommit)
      throw new WebsiteRefusal("not-found", "This change has no files yet.");
    commit = work.headCommit;
  }
  return loadSiteCopy(
    githubSiteRepository(source.repository, source.directory),
    commit,
  );
}
export async function listFiles(
  actor: ApiActor,
  input: { readonly siteId: string; readonly changeId?: string },
) {
  const { manifest, files } = await copyFor(actor, input);
  return {
    siteId: input.siteId,
    rules: [
      "Prices, dates, times, spots, coaches, the draw, sign-in, booking and checkout come from Duna. Never type them into the site.",
      "No outside scripts, forms that send data elsewhere, or code that calls other servers.",
      `Images and videos go in ${manifest.assets.join(", ")}. New pages go in app/<name>/page.tsx.`,
      ...manifest.keep.map(
        (rule) =>
          `${rule.file} has to keep ${[...rule.uses, ...rule.links].join(", ")}: ${rule.why}`,
      ),
      ...(manifest.keepVisible.length
        ? [`Never hide these classes: ${manifest.keepVisible.join(", ")}.`]
        : []),
    ],
    guides: manifest.guides,
    files: [...files.values()].map((file) => {
      const access = sitePathAccess(manifest, file.path);
      return {
        path: file.path,
        bytes: file.bytes,
        access:
          access === "editable"
            ? ("editable" as const)
            : access === "asset"
              ? ("media" as const)
              : ("read-only" as const),
      };
    }),
  };
}
export async function readFile(
  actor: ApiActor,
  input: {
    readonly siteId: string;
    readonly changeId?: string;
    readonly path: string;
  },
) {
  const text = (await copyFor(actor, input)).text.get(input.path);
  if (text === undefined)
    throw new WebsiteRefusal(
      "not-found",
      `There is no text file ${input.path}.`,
    );
  return { path: input.path, text };
}

type ProposeFiles = z.infer<typeof websiteWorkspaceProposeFilesInputSchema>;
/**
 * Files a person's own assistant wrote. The same rules as Duna's editor
 * apply, checked here so the answer says what to fix; no credits are used.
 */
export async function proposeFiles(actor: ApiActor, input: ProposeFiles) {
  const { source } = await siteFor(actor, input.siteId);
  assertHosted();
  await assertPace(source.organizationId);
  const files: Record<string, WebsiteFileInput> = {};
  for (const file of input.files)
    files[file.path] =
      "text" in file
        ? { text: file.text }
        : "attachmentId" in file
          ? { attachmentId: file.attachmentId }
          : "imageAddress" in file
            ? { address: file.imageAddress }
            : null;
  const change = input.changeId
    ? await changeFor(actor, input.changeId)
    : undefined;
  if (change && change.siteId !== input.siteId)
    throw new WebsiteRefusal("not-found", "This change isn't for this site.");
  await assertFilesAllowed(source, change?.id, files);
  const attachmentIds = Object.values(files).flatMap((file) =>
    file && "attachmentId" in file ? [file.attachmentId] : [],
  );
  const changeId = change?.id ?? crypto.randomUUID();
  const round = { files, summary: input.summary };
  await transaction((tx) =>
    change
      ? continueChange(tx, actor, {
          change,
          message: input.summary,
          attachmentIds,
          round,
        })
      : startChange(tx, actor, {
          changeId,
          siteId: input.siteId,
          title: input.title,
          requestText: input.summary,
          attachmentIds,
          round,
        }),
  );
  return getChange(actor, changeId);
}
async function assertFilesAllowed(
  source: typeof websiteSources.$inferSelect,
  changeId: string | undefined,
  files: Readonly<Record<string, WebsiteFileInput>>,
) {
  const db = getDatabase();
  const approved = (await approvedDomainsView(source.siteId)).map(
    (row) => row.domain,
  );
  for (const file of Object.values(files))
    if (file && "address" in file && !isApprovedAddress(file.address, approved))
      throw new WebsiteRefusal(
        "invalid",
        `${file.address} isn't on an approved website. Approve its domain first.`,
      );
  const repository = githubSiteRepository(source.repository, source.directory);
  const draft = new SiteDraft(
    await loadSiteCopy(repository, source.liveCommit),
  );
  const [work] = changeId
    ? await db
        .select()
        .from(websiteChangeWork)
        .where(eq(websiteChangeWork.changeId, changeId))
    : [];
  if (work?.headCommit)
    await draft.carry(repository, work.baseCommit, work.headCommit);
  for (const [path, file] of Object.entries(files))
    if (!file) draft.remove(path);
    else if ("text" in file) draft.write(path, file.text);
    // The bytes are fetched and checked when the change is made.
    else draft.place(path, new Uint8Array());
  if (!draft.writes().length)
    throw new WebsiteRefusal("invalid", "These files are the same as live.");
  const { problems } = draft.review();
  if (problems.length)
    throw new WebsiteRefusal(
      "invalid",
      problems
        .slice(0, 12)
        .map((problem) => problem.message)
        .join("\n"),
    );
}

// --- Going live -----------------------------------------------------------------

async function publishedJob(siteId: string, idempotencyKey: string) {
  return getDatabase().query.websitePublishJobs.findFirst({
    where: and(
      eq(websitePublishJobs.siteId, siteId),
      eq(websitePublishJobs.idempotencyKey, idempotencyKey),
    ),
  });
}
async function queuePublish(
  tx: WebsiteTransaction,
  actor: ApiActor,
  source: typeof websiteSources.$inferSelect,
  values: Pick<
    typeof websitePublishJobs.$inferInsert,
    | "kind"
    | "changeId"
    | "reversesEventId"
    | "revisionId"
    | "restoresCommit"
    | "targetCommit"
    | "idempotencyKey"
  >,
) {
  if (await activePublish(tx, source.siteId))
    throw new WebsiteRefusal(
      "conflict",
      "The website is being published already. Wait for it to finish.",
    );
  const [job] = await tx
    .insert(websitePublishJobs)
    .values({
      ...values,
      siteId: source.siteId,
      organizationId: source.organizationId,
      baseCommit: source.liveCommit,
      actorPersonId: actor.personId,
    })
    .returning();
  await audit(tx, {
    actor,
    organizationId: source.organizationId,
    action: `website.${values.kind}_requested`,
    entityId: source.siteId,
    reason: `An owner confirmed this ${values.kind}.`,
  });
  return publishingView(job!);
}

export async function publishChange(
  actor: ApiActor,
  input: {
    readonly changeId: string;
    readonly idempotencyKey: string;
    /** The version the owner is looking at; a newer one isn't published. */
    readonly version?: string;
  },
): Promise<WebsiteWorkspacePublishing> {
  const { id, siteId } = await changeFor(actor, input.changeId, "publish");
  const before = await publishedJob(siteId, input.idempotencyKey);
  if (before) return publishingView(before);
  assertHosted();
  return transaction(async (tx) => {
    const source = await lockSource(tx, siteId);
    const { work, change } = await lockWork(tx, id);
    if (
      change.status === "out-of-date" ||
      (change.status === "ready-for-review" &&
        work.baseCommit !== source.liveCommit)
    )
      throw new WebsiteRefusal(
        "conflict",
        "The live site changed since this preview. Update the change first.",
      );
    if (
      change.status !== "ready-for-review" ||
      !change.previewRevisionId ||
      !work.headCommit
    )
      throw new WebsiteRefusal(
        "conflict",
        "This change isn't ready to publish.",
      );
    if (input.version && input.version !== work.headCommit)
      throw new WebsiteRefusal(
        "conflict",
        "There is a newer version of this change. Look at it, then publish.",
      );
    return queuePublish(tx, actor, source, {
      kind: "publish",
      changeId: id,
      revisionId: change.previewRevisionId,
      targetCommit: work.headCommit,
      idempotencyKey: input.idempotencyKey,
    });
  });
}

/** Undo the latest publish, or make an earlier version live again. */
export async function goBack(
  actor: ApiActor,
  input: { readonly siteId: string; readonly idempotencyKey: string } & (
    { readonly undoEventId: string } | { readonly restoreVersion: number }
  ),
): Promise<WebsiteWorkspacePublishing> {
  await siteFor(actor, input.siteId, "publish");
  const before = await publishedJob(input.siteId, input.idempotencyKey);
  if (before) return publishingView(before);
  assertHosted();
  return transaction(async (tx) => {
    const source = await lockSource(tx, input.siteId);
    const events = await tx
      .select({
        event: websitePublishEvents,
        document: websiteRevisions.document,
      })
      .from(websitePublishEvents)
      .innerJoin(
        websiteRevisions,
        eq(websiteRevisions.id, websitePublishEvents.revisionId),
      )
      .where(eq(websitePublishEvents.siteId, input.siteId))
      .orderBy(desc(websitePublishEvents.version));
    const latest = events[0];
    const undo = "undoEventId" in input;
    if (undo && latest?.event.id !== input.undoEventId)
      throw new WebsiteRefusal(
        "conflict",
        "A newer version is live. Look at the versions again.",
      );
    const target = undo
      ? events[1]
      : events.find((row) => row.event.version === input.restoreVersion);
    if (!latest || !target)
      throw new WebsiteRefusal(
        "not-found",
        undo
          ? "There is no earlier version to go back to."
          : "That version isn't there.",
      );
    if (target === latest)
      throw new WebsiteRefusal("conflict", "That version is live already.");
    return queuePublish(tx, actor, source, {
      kind: undo ? "undo" : "restore",
      changeId: undo ? latest.event.changeId : undefined,
      reversesEventId: undo ? latest.event.id : target.event.id,
      restoresCommit: revisionCommit(target.document),
      idempotencyKey: input.idempotencyKey,
    });
  });
}

/** What a bespoke version is: one commit of the site's repository. */
export const revisionDocument = (commit: string) => ({
  kind: "bespoke" as const,
  commit,
});
function revisionCommit(document: unknown): string {
  const commit = (document as { commit?: unknown } | null)?.commit;
  if (typeof commit !== "string")
    throw new WebsiteRefusal("not-found", "That version can't come back.");
  return commit;
}

export async function connectSiteDomain(
  actor: ApiActor,
  siteId: string,
  address: string,
) {
  const { source } = await siteFor(actor, siteId, "publish");
  assertHosted();
  let domain: string;
  try {
    domain = normaliseSiteDomain(address);
  } catch {
    throw new WebsiteRefusal(
      "invalid",
      "Enter a domain your club owns, like yourclub.com.",
    );
  }
  const status = await dunaHosting.connectDomain(
    source.hostingProjectId,
    domain,
  );
  if (status.ready)
    await transaction(async (tx) => {
      await tx
        .update(websiteSites)
        .set({ domain, updatedAt: new Date() })
        .where(eq(websiteSites.id, siteId));
      await audit(tx, {
        actor,
        organizationId: source.organizationId,
        action: "website.domain_connected",
        entityId: siteId,
        reason: `${domain} opens the club's website.`,
      });
    });
  return { ...status, records: [...status.records] };
}

// --- The live version -------------------------------------------------------------

/** Makes the page list what the live files have. */
export async function syncPages(
  tx: WebsiteTransaction,
  source: Pick<typeof websiteSources.$inferSelect, "siteId" | "organizationId">,
  pages: ReturnType<typeof sitePages>,
) {
  for (const [position, page] of pages.entries())
    await tx
      .insert(websitePages)
      .values({
        siteId: source.siteId,
        organizationId: source.organizationId,
        path: page.path,
        title: page.title,
        position,
        managedBy: page.managedBy,
        status: "live",
      })
      .onConflictDoUpdate({
        target: [websitePages.siteId, websitePages.path],
        targetWhere: sql`status <> 'removed'`,
        set: {
          title: page.title,
          position,
          managedBy: page.managedBy,
          status: "live",
          updatedAt: new Date(),
        },
      });
  await tx
    .update(websitePages)
    .set({ status: "removed", updatedAt: new Date() })
    .where(
      and(
        eq(websitePages.siteId, source.siteId),
        eq(websitePages.status, "live"),
        notInArray(
          websitePages.path,
          pages.map((page) => page.path),
        ),
      ),
    );
}

/** Records a new live version. The caller holds the source row's lock. */
export async function recordLive(
  tx: WebsiteTransaction,
  input: {
    readonly source: Pick<
      typeof websiteSources.$inferSelect,
      "siteId" | "organizationId"
    >;
    readonly commit: string;
    readonly event: Pick<
      typeof websitePublishEvents.$inferInsert,
      "kind" | "changeId" | "revisionId" | "reversesEventId" | "actorPersonId"
    >;
    readonly pages: ReturnType<typeof sitePages>;
  },
) {
  const { source, commit, event } = input;
  const history = await tx
    .select()
    .from(websitePublishEvents)
    .where(eq(websitePublishEvents.siteId, source.siteId))
    .orderBy(asc(websitePublishEvents.version));
  const [recorded] = await tx
    .insert(websitePublishEvents)
    .values({
      ...event,
      siteId: source.siteId,
      organizationId: source.organizationId,
      version: (history.at(-1)?.version ?? 0) + 1,
    })
    .returning();
  await tx
    .update(websiteSites)
    .set({ publishedRevisionId: event.revisionId, updatedAt: new Date() })
    .where(eq(websiteSites.id, source.siteId));
  await tx
    .update(websiteSources)
    .set({ liveCommit: commit, updatedAt: new Date() })
    .where(eq(websiteSources.siteId, source.siteId));
  // Every other preview was built on what was live before.
  await tx
    .update(websiteChanges)
    .set({ status: "out-of-date", updatedAt: new Date() })
    .where(
      and(
        eq(websiteChanges.siteId, source.siteId),
        eq(websiteChanges.status, "ready-for-review"),
      ),
    );
  // Going back can take several changes off the site, or bring one back.
  const live = [...changesInVersion([...history, recorded!])];
  const wasLive = and(
    eq(websiteChanges.siteId, source.siteId),
    inArray(websiteChanges.status, ["published", "undone"]),
  );
  await tx
    .update(websiteChanges)
    .set({ status: "undone", updatedAt: new Date() })
    .where(
      and(
        wasLive,
        eq(websiteChanges.status, "published"),
        live.length ? notInArray(websiteChanges.id, live) : undefined,
      ),
    );
  if (live.length)
    await tx
      .update(websiteChanges)
      .set({ status: "published", updatedAt: new Date() })
      .where(
        and(
          wasLive,
          eq(websiteChanges.status, "undone"),
          inArray(websiteChanges.id, live),
        ),
      );
  await syncPages(tx, source, input.pages);
}

/** The changes that are part of the newest of these versions, oldest first. */
export function changesInVersion(
  events: readonly Pick<
    typeof websitePublishEvents.$inferSelect,
    "id" | "kind" | "changeId" | "reversesEventId"
  >[],
): ReadonlySet<string> {
  const versions: ReadonlySet<string>[] = [];
  for (const event of events) {
    const reversed = events.findIndex(({ id }) => id === event.reversesEventId);
    const from =
      event.kind === "publish"
        ? versions.at(-1)
        : versions[event.kind === "undo" ? reversed - 1 : reversed];
    const changes = new Set(from);
    if (event.kind === "publish" && event.changeId) changes.add(event.changeId);
    versions.push(changes);
  }
  return versions.at(-1) ?? new Set();
}

/**
 * Duna staff point a club's website at its code and hosting. Run it again
 * after staff publish the site by hand: the branch's newest commit, which
 * must be what is live, becomes a new version and open previews go out of
 * date.
 */
export async function connectWebsite(
  actor: ApiActor,
  input: z.infer<typeof websiteWorkspaceConnectInputSchema>,
) {
  if (actor.isDemo || !actor.roles.includes("super-admin"))
    throw new WebsiteRefusal("denied", "Only Duna staff can connect a site.");
  assertRepositoryPlace(input.repository, input.directory);
  assertHosted();
  const club = await getDatabase().query.organizations.findFirst({
    where: eq(organizations.slug, input.organizationSlug),
  });
  if (!club)
    throw new WebsiteRefusal("not-found", "There is no club with that slug.");
  const repository = githubSiteRepository(input.repository, input.directory);
  const commit = await repository.head(input.branch);
  if (!commit)
    throw new WebsiteRefusal("not-found", "That branch doesn't exist.");
  const copy = await loadSiteCopy(repository, commit).catch(() => {
    throw new WebsiteRefusal(
      "invalid",
      `The site needs a valid ${SITE_MANIFEST_FILE} first.`,
    );
  });
  const pages = sitePages(copy.manifest, copy.files.keys());
  return transaction(async (tx) => {
    const [known] = await tx
      .select()
      .from(websiteSources)
      .where(
        and(
          eq(websiteSources.repository, input.repository),
          eq(websiteSources.directory, input.directory),
        ),
      )
      .for("update");
    if (known && known.organizationId !== club.id)
      throw new WebsiteRefusal(
        "conflict",
        "Another club's website uses that folder.",
      );
    if (known && (await activePublish(tx, known.siteId)))
      throw new WebsiteRefusal("conflict", "The site is being published.");
    let siteId = known?.siteId;
    if (!siteId) {
      const [site] = await tx
        .insert(websiteSites)
        .values({
          organizationId: club.id,
          name: input.name,
          provisioningStatus: "ready",
        })
        .returning({ id: websiteSites.id });
      siteId = site!.id;
      await tx.insert(websiteSources).values({
        siteId,
        organizationId: club.id,
        repository: input.repository,
        directory: input.directory,
        branch: input.branch,
        hostingProjectId: input.hostingProjectId,
        address: input.address,
        liveCommit: commit,
        connectedByPersonId: actor.personId,
      });
    } else {
      await tx
        .update(websiteSites)
        .set({ name: input.name, updatedAt: new Date() })
        .where(eq(websiteSites.id, siteId));
      await tx
        .update(websiteSources)
        .set({
          branch: input.branch,
          hostingProjectId: input.hostingProjectId,
          address: input.address,
          updatedAt: new Date(),
        })
        .where(eq(websiteSources.siteId, siteId));
    }
    if (known?.liveCommit !== commit) {
      const [revision] = await tx
        .insert(websiteRevisions)
        .values({
          siteId,
          organizationId: club.id,
          createdBy: actor.personId,
          brief: "Published by Duna",
          document: revisionDocument(commit),
          status: "published",
        })
        .returning({ id: websiteRevisions.id });
      await recordLive(tx, {
        source: { siteId, organizationId: club.id },
        commit,
        event: {
          kind: "publish",
          revisionId: revision!.id,
          actorPersonId: actor.personId,
        },
        pages,
      });
    }
    await audit(tx, {
      actor,
      organizationId: club.id,
      action: "website.connected",
      entityId: siteId,
      reason: "Duna staff connected the club's website to its code.",
    });
    return { siteId, organizationId: club.id, pages: pages.length, commit };
  });
}
