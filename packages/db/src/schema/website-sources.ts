/**
 * Schema: website-sources. Every club website is bespoke: its code lives in
 * a repository folder and is changed by prompt or over MCP. These tables say
 * where a site lives, which other websites Duna may read for it, the files
 * people attach to a change, the work Duna is doing on a change, and each
 * publish while hosting finishes it. Changes, checks and publish history
 * are in ./website-workspace.ts.
 */
import { sql } from "drizzle-orm";
import {
  check,
  index,
  integer,
  jsonb,
  pgTable,
  text,
  uniqueIndex,
  uuid,
  varchar,
} from "drizzle-orm/pg-core";
import { organizations, people } from "../schema";
import { websiteRevisions, websiteSites } from "../website-schema";
import { at, createdAtColumn, oneOf, updatedAtColumn } from "./_columns";
import { websiteChanges, websitePublishEventKinds } from "./website-workspace";

export const websiteAttachmentKinds = ["image", "video", "document"] as const;
export const websiteWorkPhases = ["edit", "build", "idle"] as const;
export const websitePublishJobStatuses = [
  "queued",
  "deploying",
  "published",
  "failed",
] as const;

/**
 * What a file sent over MCP becomes: new text, an attached file, a picture
 * from an approved website, or nothing (null removes it).
 */
export type WebsiteFileInput =
  | { readonly text: string }
  | { readonly attachmentId: string }
  | { readonly address: string }
  | null;

/** Where a bespoke site's code and hosting are. Set by Duna staff. */
export const websiteSources = pgTable(
  "website_sources",
  {
    siteId: uuid("site_id")
      .primaryKey()
      .references(() => websiteSites.id, { onDelete: "cascade" }),
    organizationId: uuid("organization_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    /** "owner/name". */
    repository: text("repository").notNull(),
    /** The site's folder, like "sites/crabb-classic". */
    directory: text("directory").notNull(),
    /** The branch that holds what is live. */
    branch: text("branch").notNull(),
    hostingProjectId: text("hosting_project_id").notNull(),
    address: text("address").notNull(),
    liveCommit: varchar("live_commit", { length: 40 }).notNull(),
    connectedByPersonId: uuid("connected_by_person_id").references(
      () => people.id,
      { onDelete: "set null" },
    ),
    createdAt: createdAtColumn(),
    updatedAt: updatedAtColumn(),
  },
  (table) => [
    uniqueIndex("website_source_place_unique").on(
      table.repository,
      table.directory,
    ),
    index("website_source_org_idx").on(table.organizationId),
    check(
      "website_source_commit_valid",
      sql`${table.liveCommit} ~ '^[0-9a-f]{40}$'`,
    ),
  ],
);

/** A website the club approved Duna to read words and images from. */
export const websiteApprovedDomains = pgTable(
  "website_approved_domains",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    siteId: uuid("site_id")
      .notNull()
      .references(() => websiteSites.id, { onDelete: "cascade" }),
    organizationId: uuid("organization_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    domain: varchar("domain", { length: 253 }).notNull(),
    approvedByPersonId: uuid("approved_by_person_id").references(
      () => people.id,
      { onDelete: "set null" },
    ),
    createdAt: createdAtColumn(),
  },
  (table) => [
    uniqueIndex("website_approved_domain_unique").on(
      table.siteId,
      table.domain,
    ),
    check(
      "website_approved_domain_valid",
      sql`${table.domain} ~ '^([a-z0-9]([a-z0-9-]*[a-z0-9])?[.])+[a-z0-9-]{2,63}$'`,
    ),
  ],
);

/** A file a person attached for a change, at an address nobody can guess. */
export const websiteAttachments = pgTable(
  "website_attachments",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    siteId: uuid("site_id")
      .notNull()
      .references(() => websiteSites.id, { onDelete: "cascade" }),
    organizationId: uuid("organization_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    /** Set when the file is sent with a request. */
    changeId: uuid("change_id").references(() => websiteChanges.id, {
      onDelete: "cascade",
    }),
    uploadedByPersonId: uuid("uploaded_by_person_id").references(
      () => people.id,
      { onDelete: "set null" },
    ),
    kind: varchar("kind", { length: 8 }).notNull(),
    fileName: varchar("file_name", { length: 180 }).notNull(),
    contentType: varchar("content_type", { length: 100 }).notNull(),
    bytes: integer("bytes").notNull(),
    url: text("url").notNull(),
    createdAt: createdAtColumn(),
  },
  (table) => [
    uniqueIndex("website_attachment_url_unique").on(table.url),
    index("website_attachment_change_idx").on(table.changeId),
    index("website_attachment_site_idx").on(table.siteId, table.createdAt),
    check(
      "website_attachment_kind_valid",
      oneOf(table.kind, websiteAttachmentKinds),
    ),
    check("website_attachment_bytes_valid", sql`${table.bytes} > 0`),
  ],
);

/**
 * The work on one change. One worker at a time holds the lease; every write
 * it makes names the lease, so a worker that lost it changes nothing.
 */
export const websiteChangeWork = pgTable(
  "website_change_work",
  {
    changeId: uuid("change_id")
      .primaryKey()
      .references(() => websiteChanges.id, { onDelete: "cascade" }),
    siteId: uuid("site_id")
      .notNull()
      .references(() => websiteSites.id, { onDelete: "cascade" }),
    organizationId: uuid("organization_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    phase: varchar("phase", { length: 8 }).notNull().default("edit"),
    requestedByPersonId: uuid("requested_by_person_id")
      .notNull()
      .references(() => people.id, { onDelete: "cascade" }),
    /** One round per request or follow-up; names the credit reservation. */
    round: integer("round").notNull().default(1),
    /**
     * What Duna's editor was asked this round. Without a request or files a
     * round only moves the change onto the newest live version.
     */
    request: text("request"),
    /** Files a person's own assistant sent this round, over MCP. */
    files: jsonb("files").$type<Record<string, WebsiteFileInput>>(),
    /** What changed, in words, once the files are saved. */
    summary: text("summary"),
    branch: text("branch").notNull(),
    baseCommit: varchar("base_commit", { length: 40 }).notNull(),
    headCommit: varchar("head_commit", { length: 40 }),
    deploymentId: text("deployment_id"),
    /** What the build said, for the editor to fix. */
    buildError: text("build_error"),
    attempts: integer("attempts").notNull().default(0),
    repairs: integer("repairs").notNull().default(0),
    leaseId: uuid("lease_id"),
    leaseExpiresAt: at("lease_expires_at"),
    createdAt: createdAtColumn(),
    updatedAt: updatedAtColumn(),
  },
  (table) => [
    index("website_change_work_phase_idx").on(table.phase, table.updatedAt),
    check(
      "website_change_work_phase_valid",
      oneOf(table.phase, websiteWorkPhases),
    ),
    check(
      "website_change_work_build_shape",
      sql`${table.phase} <> 'build' OR ${table.headCommit} IS NOT NULL`,
    ),
  ],
);

/**
 * One publish, undo or restore from the person's press until hosting has
 * finished. A site has at most one at a time.
 */
export const websitePublishJobs = pgTable(
  "website_publish_jobs",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    siteId: uuid("site_id")
      .notNull()
      .references(() => websiteSites.id, { onDelete: "cascade" }),
    organizationId: uuid("organization_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    kind: varchar("kind", { length: 8 }).notNull(),
    changeId: uuid("change_id").references(() => websiteChanges.id, {
      onDelete: "cascade",
    }),
    /** Undo and restore: the publish being reversed or brought back. */
    reversesEventId: uuid("reverses_event_id"),
    /** The version going live. Undo and restore build it first. */
    revisionId: uuid("revision_id").references(() => websiteRevisions.id, {
      onDelete: "cascade",
    }),
    /** The commit an undo or restore brings the club's files back from. */
    restoresCommit: varchar("restores_commit", { length: 40 }),
    baseCommit: varchar("base_commit", { length: 40 }).notNull(),
    targetCommit: varchar("target_commit", { length: 40 }),
    deploymentId: text("deployment_id"),
    status: varchar("status", { length: 10 }).notNull().default("queued"),
    error: text("error"),
    actorPersonId: uuid("actor_person_id")
      .notNull()
      .references(() => people.id, { onDelete: "restrict" }),
    idempotencyKey: varchar("idempotency_key", { length: 200 }).notNull(),
    leaseId: uuid("lease_id"),
    leaseExpiresAt: at("lease_expires_at"),
    createdAt: createdAtColumn(),
    updatedAt: updatedAtColumn(),
  },
  (table) => [
    uniqueIndex("website_publish_job_key_unique").on(
      table.siteId,
      table.idempotencyKey,
    ),
    uniqueIndex("website_publish_job_active_unique")
      .on(table.siteId)
      .where(sql`${table.status} IN ('queued', 'deploying')`),
    check(
      "website_publish_job_kind_valid",
      oneOf(table.kind, websitePublishEventKinds),
    ),
    check(
      "website_publish_job_status_valid",
      oneOf(table.status, websitePublishJobStatuses),
    ),
    check(
      "website_publish_job_deploying_shape",
      sql`${table.status} NOT IN ('deploying', 'published') OR (${table.targetCommit} IS NOT NULL AND ${table.revisionId} IS NOT NULL)`,
    ),
  ],
);
