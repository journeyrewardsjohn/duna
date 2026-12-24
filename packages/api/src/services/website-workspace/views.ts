/**
 * The workspace as people see it: database rows in the contract's shapes.
 * Reads use the primary database, because HQ reads straight after writing.
 * Callers have already checked that the site is the actor's.
 */
import {
  getDatabase,
  people,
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
  websiteSites,
  websiteSources,
} from "@duna/db";
import { asc, desc, eq, inArray } from "drizzle-orm";
import type {
  WebsiteWorkspaceChange,
  WebsiteWorkspacePublishEvent,
  WebsiteWorkspacePublishing,
  WebsiteWorkspaceSite,
} from "../../contracts/website-workspace";

export const FINISHED_CHANGES = ["published", "discarded", "undone"];

const iso = (date: Date) => date.toISOString();
const maybe = (date: Date | null) => date?.toISOString();

type PersonRef = { personId: string; displayName: string };
async function namesOf(ids: readonly (string | null)[]) {
  const wanted = [...new Set(ids.filter((id) => id !== null))];
  if (!wanted.length) return new Map<string, PersonRef>();
  const rows = await getDatabase()
    .select({ personId: people.id, displayName: people.displayName })
    .from(people)
    .where(inArray(people.id, wanted));
  return new Map(rows.map((row) => [row.personId, row] as const));
}
const person = (names: Map<string, PersonRef>, id: string | null) =>
  id ? names.get(id) : undefined;

export function publishingView(
  job: typeof websitePublishJobs.$inferSelect,
): WebsiteWorkspacePublishing {
  return {
    jobId: job.id,
    siteId: job.siteId,
    kind: job.kind as WebsiteWorkspacePublishing["kind"],
    status: job.status as WebsiteWorkspacePublishing["status"],
    changeId: job.changeId ?? undefined,
    error: job.error ?? undefined,
    startedAt: iso(job.createdAt),
  };
}

export async function sitesView(
  organizationId: string,
): Promise<WebsiteWorkspaceSite[]> {
  const db = getDatabase();
  const sites = await db
    .select({ site: websiteSites, source: websiteSources })
    .from(websiteSites)
    .innerJoin(websiteSources, eq(websiteSources.siteId, websiteSites.id))
    .where(eq(websiteSites.organizationId, organizationId))
    .orderBy(asc(websiteSites.createdAt));
  return Promise.all(
    sites.map(async ({ site, source }, index) => {
      const [[event], [job], changes] = await Promise.all([
        db
          .select()
          .from(websitePublishEvents)
          .where(eq(websitePublishEvents.siteId, site.id))
          .orderBy(desc(websitePublishEvents.version))
          .limit(1),
        db
          .select()
          .from(websitePublishJobs)
          .where(eq(websitePublishJobs.siteId, site.id))
          .orderBy(desc(websitePublishJobs.createdAt))
          .limit(1),
        db
          .select({ status: websiteChanges.status })
          .from(websiteChanges)
          .where(eq(websiteChanges.siteId, site.id)),
      ]);
      const names = await namesOf([event?.actorPersonId ?? null]);
      return {
        siteId: site.id,
        name: site.name,
        state: "live" as const,
        address: site.domain ?? source.address,
        liveVersion: event?.version,
        publishedAt: event && iso(event.occurredAt),
        publishedBy: person(names, event?.actorPersonId ?? null),
        position: index + 1,
        siteLimit: Math.max(3, sites.length),
        openChanges: changes.filter(
          (change) => !FINISHED_CHANGES.includes(change.status),
        ).length,
        publishing:
          job && job.status !== "published" ? publishingView(job) : undefined,
      };
    }),
  );
}

export async function pagesView(siteId: string) {
  const rows = await getDatabase()
    .select()
    .from(websitePages)
    .where(eq(websitePages.siteId, siteId))
    .orderBy(asc(websitePages.position), asc(websitePages.path));
  return rows
    .filter((page) => page.status !== "removed" && page.status !== "draft")
    .map((page) => ({
      pageId: page.id,
      parentPageId: page.parentPageId ?? undefined,
      path: page.path,
      title: page.title,
      position: page.position,
      managedBy: page.managedBy as "club" | "duna",
      status: page.status as "live" | "hidden",
    }));
}

type ChangeRow = typeof websiteChanges.$inferSelect;
function summaryView(
  change: ChangeRow,
  jobs: readonly { status: string }[],
  names: Map<string, PersonRef>,
) {
  return {
    changeId: change.id,
    siteId: change.siteId,
    number: change.number,
    title: change.title,
    lane: change.lane as WebsiteWorkspaceChange["lane"],
    status: change.status as WebsiteWorkspaceChange["status"],
    askedBy: person(names, change.askedByPersonId),
    jobsDone: jobs.filter((job) => job.status === "done").length,
    jobsTotal: jobs.length,
    creditsReserved: change.creditsReserved,
    creditsSpent: change.creditsSpent,
    scheduledFor: maybe(change.scheduledFor),
    publishedAt: maybe(change.publishedAt),
    updatedAt: iso(change.updatedAt),
  };
}

export async function changesView(siteId: string) {
  const db = getDatabase();
  const changes = await db
    .select()
    .from(websiteChanges)
    .where(eq(websiteChanges.siteId, siteId))
    .orderBy(desc(websiteChanges.number))
    .limit(100);
  const [names, jobs] = await Promise.all([
    namesOf(changes.map((change) => change.askedByPersonId)),
    changes.length
      ? db
          .select({
            changeId: websiteChangeJobs.changeId,
            status: websiteChangeJobs.status,
          })
          .from(websiteChangeJobs)
          .where(
            inArray(
              websiteChangeJobs.changeId,
              changes.map((change) => change.id),
            ),
          )
      : [],
  ]);
  return changes.map((change) =>
    summaryView(
      change,
      jobs.filter((job) => job.changeId === change.id),
      names,
    ),
  );
}

export async function changeView(
  change: ChangeRow,
): Promise<WebsiteWorkspaceChange> {
  const db = getDatabase();
  const of = change.id;
  const [jobs, checks, messages, pages, attachments, [work], [source]] =
    await Promise.all([
      db
        .select()
        .from(websiteChangeJobs)
        .where(eq(websiteChangeJobs.changeId, of))
        .orderBy(asc(websiteChangeJobs.sequence)),
      db
        .select()
        .from(websiteChangeChecks)
        .where(eq(websiteChangeChecks.changeId, of)),
      db
        .select()
        .from(websiteChangeMessages)
        .where(eq(websiteChangeMessages.changeId, of))
        .orderBy(asc(websiteChangeMessages.createdAt)),
      db
        .select({
          pageId: websitePages.id,
          path: websitePages.path,
          title: websitePages.title,
          kind: websiteChangePages.kind,
        })
        .from(websiteChangePages)
        .innerJoin(websitePages, eq(websitePages.id, websiteChangePages.pageId))
        .where(eq(websiteChangePages.changeId, of))
        .orderBy(asc(websitePages.path)),
      db
        .select()
        .from(websiteAttachments)
        .where(eq(websiteAttachments.changeId, of))
        .orderBy(asc(websiteAttachments.createdAt)),
      db
        .select()
        .from(websiteChangeWork)
        .where(eq(websiteChangeWork.changeId, of)),
      db
        .select()
        .from(websiteSources)
        .where(eq(websiteSources.siteId, change.siteId)),
    ]);
  const names = await namesOf([
    change.askedByPersonId,
    ...messages.map((message) => message.authorPersonId),
  ]);
  return {
    ...summaryView(change, jobs, names),
    requestText: change.requestText,
    previewUrl: change.previewUrl ?? undefined,
    version:
      work?.phase === "idle" ? (work.headCommit ?? undefined) : undefined,
    behindLive:
      !FINISHED_CHANGES.includes(change.status) &&
      Boolean(work?.headCommit) &&
      work?.baseCommit !== source?.liveCommit,
    pages: pages.map((page) => ({
      ...page,
      kind: page.kind as "changed" | "new" | "removed",
    })),
    jobs: jobs.map((job) => ({
      jobId: job.id,
      sequence: job.sequence,
      title: job.title,
      status: job.status as WebsiteWorkspaceChange["jobs"][number]["status"],
      question: job.question ?? undefined,
      doing: job.doing
        ? {
            say: job.doing.say,
            was: [...job.doing.was],
            now: [...job.doing.now],
          }
        : undefined,
      errorCode: job.errorCode ?? undefined,
      startedAt: maybe(job.startedAt),
      finishedAt: maybe(job.finishedAt),
    })),
    checks: checks.map((check) => ({
      kind: check.kind as WebsiteWorkspaceChange["checks"][number]["kind"],
      status:
        check.status as WebsiteWorkspaceChange["checks"][number]["status"],
      summary: check.summary ?? undefined,
      result: check.result,
      checkedAt: maybe(check.checkedAt),
    })),
    messages: messages.map((message) => ({
      messageId: message.id,
      role: message.role as "person" | "duna" | "system",
      author: person(names, message.authorPersonId),
      body: message.body,
      createdAt: iso(message.createdAt),
    })),
    attachments: attachments.map(attachmentView),
    publishableBy: ["owner"],
  };
}

export const attachmentView = (
  file: typeof websiteAttachments.$inferSelect,
) => ({
  attachmentId: file.id,
  kind: file.kind as "image" | "video" | "document",
  fileName: file.fileName,
  contentType: file.contentType,
  bytes: file.bytes,
  url: file.url,
});

export async function versionsView(
  siteId: string,
): Promise<WebsiteWorkspacePublishEvent[]> {
  const db = getDatabase();
  const rows = await db
    .select({
      event: websitePublishEvents,
      number: websiteChanges.number,
      title: websiteChanges.title,
    })
    .from(websitePublishEvents)
    .leftJoin(
      websiteChanges,
      eq(websiteChanges.id, websitePublishEvents.changeId),
    )
    .where(eq(websitePublishEvents.siteId, siteId))
    .orderBy(desc(websitePublishEvents.version))
    .limit(100);
  const names = await namesOf(rows.map((row) => row.event.actorPersonId));
  const versions = new Map(
    rows.map((row) => [row.event.id, row.event.version] as const),
  );
  return rows.map(({ event, number, title }, index) => ({
    eventId: event.id,
    siteId,
    kind: event.kind as WebsiteWorkspacePublishEvent["kind"],
    version: event.version,
    changeId: event.changeId ?? undefined,
    changeNumber: number ?? undefined,
    reversesEventId: event.reversesEventId ?? undefined,
    actor: person(names, event.actorPersonId) ?? {
      personId: event.actorPersonId,
      displayName: "Someone who left",
    },
    occurredAt: iso(event.occurredAt),
    liveNow: index === 0,
    title:
      event.kind === "undo"
        ? `Undid version ${versions.get(event.reversesEventId!) ?? event.version - 1}`
        : event.kind === "restore"
          ? `Brought back version ${versions.get(event.reversesEventId!) ?? ""}`.trim()
          : (title ?? "Published by Duna"),
  }));
}

export async function approvedDomainsView(siteId: string) {
  const rows = await getDatabase()
    .select()
    .from(websiteApprovedDomains)
    .where(eq(websiteApprovedDomains.siteId, siteId))
    .orderBy(asc(websiteApprovedDomains.domain));
  const names = await namesOf(rows.map((row) => row.approvedByPersonId));
  return rows.map((row) => ({
    domain: row.domain,
    approvedBy: person(names, row.approvedByPersonId),
    approvedAt: iso(row.createdAt),
  }));
}
