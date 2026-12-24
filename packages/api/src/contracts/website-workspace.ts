/**
 * Contract: website-workspace (owner: B8a). The Website Changes model for
 * bespoke club sites: a site's page tree, changes asked for in words (or
 * sent as files over MCP) on their own preview, with attachments and
 * approved websites to read from, helper jobs, self-checks, a chat per
 * change, and publish / undo / restore by a person. The service is
 * ../services/website-workspace; HQ builds against these shapes and
 * `@duna/core/demo/website-workspace`.
 * Procedures: `operator.websiteWorkspace.*` (docs/plan/w3-contracts.md).
 *
 * Copy never names the hosting or database vendor: "Duna Hosting".
 */
import {
  websiteChangeCheckKinds,
  websiteChangeCheckStatuses,
  websiteChangeJobStatuses,
  websiteChangeLanes,
  websiteChangeMessageRoles,
  websiteChangePageKinds,
  websiteChangeStatuses,
  websiteAttachmentKinds,
  websitePageManagers,
  websitePageStatuses,
  websitePublishEventKinds,
  websitePublishJobStatuses,
} from "@duna/db/schema";
import { z } from "zod";
import {
  w3DateSchema,
  w3DateTimeSchema,
  w3IdSchema,
  w3IdempotencyKeySchema,
  w3PersonRefSchema,
} from "./w3-common";

export const websiteWorkspacePageManagerSchema = z.enum(websitePageManagers);
export const websiteWorkspacePageStatusSchema = z.enum(websitePageStatuses);
export const websiteWorkspaceLaneSchema = z.enum(websiteChangeLanes);
export const websiteWorkspaceChangeStatusSchema = z.enum(websiteChangeStatuses);
export const websiteWorkspaceChangePageKindSchema = z.enum(
  websiteChangePageKinds,
);
export const websiteWorkspaceJobStatusSchema = z.enum(websiteChangeJobStatuses);
export const websiteWorkspaceCheckKindSchema = z.enum(websiteChangeCheckKinds);
export const websiteWorkspaceCheckStatusSchema = z.enum(
  websiteChangeCheckStatuses,
);
export const websiteWorkspaceMessageRoleSchema = z.enum(
  websiteChangeMessageRoles,
);
export const websiteWorkspacePublishKindSchema = z.enum(
  websitePublishEventKinds,
);
/** Whether the site is live (WS-Changes header). */
export const websiteWorkspaceSiteStateSchema = z.enum([
  "draft",
  "provisioning",
  "live",
  "paused",
]);

/**
 * A publish, undo or restore on its way. Going live takes hosting a minute
 * or two; until then the site shows what it showed before.
 */
export const websiteWorkspacePublishingSchema = z.object({
  jobId: w3IdSchema,
  siteId: w3IdSchema,
  kind: websiteWorkspacePublishKindSchema,
  status: z.enum(websitePublishJobStatuses),
  changeId: w3IdSchema.optional(),
  /** Why it didn't go live, written for people. */
  error: z.string().optional(),
  startedAt: w3DateTimeSchema,
});

export const websiteWorkspaceSiteSchema = z.object({
  siteId: w3IdSchema,
  name: z.string().min(1),
  state: websiteWorkspaceSiteStateSchema,
  /** Display address on Duna Hosting or the club's own domain. */
  address: z.string().optional(),
  liveVersion: z.number().int().positive().optional(),
  publishedAt: w3DateTimeSchema.optional(),
  publishedBy: w3PersonRefSchema.optional(),
  /** "Site 1 of 3". */
  position: z.number().int().positive(),
  siteLimit: z.number().int().positive(),
  openChanges: z.number().int().nonnegative(),
  /** The latest publish, while it is under way or when it failed. */
  publishing: websiteWorkspacePublishingSchema.optional(),
});
export const websiteWorkspaceSitesSchema = z.object({
  sites: z.array(websiteWorkspaceSiteSchema),
});

/** A page's address; `[slug]` stands for a page made for each name. */
export const websitePagePathSchema = z
  .string()
  .regex(/^\/[A-Za-z0-9/_.[\]-]*$/);
export const websiteWorkspacePageSchema = z.object({
  pageId: w3IdSchema,
  parentPageId: w3IdSchema.optional(),
  path: websitePagePathSchema,
  title: z.string().min(1),
  position: z.number().int().nonnegative(),
  managedBy: websiteWorkspacePageManagerSchema,
  status: websiteWorkspacePageStatusSchema,
  /** Tag from the open change, when any ("Changed", "New"). */
  changeKind: websiteWorkspaceChangePageKindSchema.optional(),
});
export const websiteWorkspaceSiteInputSchema = z.object({ siteId: w3IdSchema });
export const websiteWorkspacePagesSchema = z.object({
  siteId: w3IdSchema,
  pages: z.array(websiteWorkspacePageSchema),
});

export const websiteWorkspaceJobSchema = z.object({
  jobId: w3IdSchema,
  sequence: z.number().int().nonnegative(),
  title: z.string().min(1),
  status: websiteWorkspaceJobStatusSchema,
  question: z.string().optional(),
  /** What Duna is doing now, and words of the site where it is doing it. */
  doing: z
    .object({
      say: z.string(),
      was: z.array(z.string()),
      now: z.array(z.string()),
    })
    .optional(),
  errorCode: z.string().max(64).optional(),
  startedAt: w3DateTimeSchema.optional(),
  finishedAt: w3DateTimeSchema.optional(),
});
export const websiteWorkspaceCheckSchema = z.object({
  kind: websiteWorkspaceCheckKindSchema,
  status: websiteWorkspaceCheckStatusSchema,
  summary: z.string().optional(),
  result: z.record(z.string(), z.unknown()),
  checkedAt: w3DateTimeSchema.optional(),
});
export const websiteWorkspaceMessageSchema = z.object({
  messageId: w3IdSchema,
  role: websiteWorkspaceMessageRoleSchema,
  author: w3PersonRefSchema.optional(),
  body: z.string().min(1),
  createdAt: w3DateTimeSchema,
});
export const websiteWorkspaceAttachmentSchema = z.object({
  attachmentId: w3IdSchema,
  kind: z.enum(websiteAttachmentKinds),
  fileName: z.string().min(1),
  contentType: z.string().min(1),
  bytes: z.number().int().positive(),
  url: z.url(),
});
export const websiteWorkspaceFactProposalSchema = z.object({
  entityType: z.string().min(1),
  entityId: w3IdSchema,
  field: z.string().min(1),
  before: z.unknown(),
  after: z.unknown(),
  /** "For bookings made from [date]". */
  effectiveFrom: w3DateSchema.optional(),
});
export const websiteWorkspaceCapabilityPlanSchema = z.object({
  summary: z.string().min(1),
  prerequisites: z.array(
    z.object({ label: z.string().min(1), met: z.boolean() }),
  ),
  storedDataImpact: z.string().min(1),
});

export const websiteWorkspaceChangeSummarySchema = z.object({
  changeId: w3IdSchema,
  siteId: w3IdSchema,
  number: z.number().int().positive(),
  title: z.string().min(1),
  lane: websiteWorkspaceLaneSchema,
  /** The lane Duna chose, when the person overrode it. */
  laneOverriddenFrom: websiteWorkspaceLaneSchema.optional(),
  status: websiteWorkspaceChangeStatusSchema,
  askedBy: w3PersonRefSchema.optional(),
  jobsDone: z.number().int().nonnegative(),
  jobsTotal: z.number().int().nonnegative(),
  creditsReserved: z.number().int().nonnegative(),
  creditsSpent: z.number().int().nonnegative(),
  scheduledFor: w3DateTimeSchema.optional(),
  publishedAt: w3DateTimeSchema.optional(),
  updatedAt: w3DateTimeSchema,
});
export const websiteWorkspaceChangesInputSchema = z.object({
  siteId: w3IdSchema,
  status: websiteWorkspaceChangeStatusSchema.optional(),
});
export const websiteWorkspaceChangesSchema = z.object({
  siteId: w3IdSchema,
  changes: z.array(websiteWorkspaceChangeSummarySchema),
});

export const websiteWorkspaceChangeSchema =
  websiteWorkspaceChangeSummarySchema.extend({
    requestText: z.string().min(1),
    previewUrl: z.url().optional(),
    /** Names the version on the preview; publishing it says which was seen. */
    version: z.string().optional(),
    /** True when the live site moved on after this change was built ("Out of date"). */
    behindLive: z.boolean(),
    pages: z.array(
      z.object({
        pageId: w3IdSchema,
        path: z.string(),
        title: z.string(),
        kind: websiteWorkspaceChangePageKindSchema,
      }),
    ),
    jobs: z.array(websiteWorkspaceJobSchema),
    checks: z.array(websiteWorkspaceCheckSchema),
    messages: z.array(websiteWorkspaceMessageSchema),
    attachments: z.array(websiteWorkspaceAttachmentSchema),
    factProposal: websiteWorkspaceFactProposalSchema.optional(),
    capabilityPlan: websiteWorkspaceCapabilityPlanSchema.optional(),
    /** Who may publish it (role names), shown before review. */
    publishableBy: z.array(z.string()),
  });
export const websiteWorkspaceChangeInputSchema = z.object({
  changeId: w3IdSchema,
});

const attachmentIds = z.array(w3IdSchema).max(12).default([]);
export const websiteWorkspaceCreateChangeInputSchema = z.object({
  siteId: w3IdSchema,
  requestText: z.string().trim().min(3).max(4000),
  attachmentIds,
  /** Chosen by the caller, so asking twice makes one change. */
  changeId: w3IdSchema,
});
export const websiteWorkspaceSendMessageInputSchema = z.object({
  changeId: w3IdSchema,
  body: z.string().trim().min(1).max(4000),
  attachmentIds,
});
export const websiteWorkspaceAnswerJobInputSchema = z.object({
  changeId: w3IdSchema,
  jobId: w3IdSchema,
  answer: z.string().trim().min(1).max(2000),
});
export const websiteWorkspacePublishInputSchema = z.object({
  changeId: w3IdSchema,
  /** The version on the owner's screen; refused when a newer one is there. */
  version: z
    .string()
    .regex(/^[0-9a-f]{40}$/)
    .optional(),
  idempotencyKey: w3IdempotencyKeySchema,
});

export const websiteWorkspacePublishEventSchema = z.object({
  eventId: w3IdSchema,
  siteId: w3IdSchema,
  kind: websiteWorkspacePublishKindSchema,
  version: z.number().int().positive(),
  changeId: w3IdSchema.optional(),
  changeNumber: z.number().int().positive().optional(),
  reversesEventId: w3IdSchema.optional(),
  actor: w3PersonRefSchema,
  occurredAt: w3DateTimeSchema,
  liveNow: z.boolean(),
  /** What the version changed, in words. */
  title: z.string().optional(),
});
export const websiteWorkspaceVersionsSchema = z.object({
  siteId: w3IdSchema,
  events: z.array(websiteWorkspacePublishEventSchema),
});
/** Undo the latest publish, or restore an earlier version. Data received since is kept. */
export const websiteWorkspaceUndoInputSchema = z.object({
  siteId: w3IdSchema,
  eventId: w3IdSchema,
  idempotencyKey: w3IdempotencyKeySchema,
});
export const websiteWorkspaceRestoreInputSchema = z.object({
  siteId: w3IdSchema,
  version: z.number().int().positive(),
  idempotencyKey: w3IdempotencyKeySchema,
});

/** A file a person uploaded to Duna's storage, ready to send with a request. */
export const websiteWorkspaceAttachInputSchema = z.object({
  siteId: w3IdSchema,
  url: z.url().max(2000),
  fileName: z.string().trim().min(1).max(180),
  contentType: z.string().min(3).max(100),
  bytes: z.number().int().positive(),
});

export const websiteWorkspaceApprovedDomainsSchema = z.object({
  siteId: w3IdSchema,
  domains: z.array(
    z.object({
      domain: z.string().min(1),
      approvedBy: w3PersonRefSchema.optional(),
      approvedAt: w3DateTimeSchema,
    }),
  ),
});
export const websiteWorkspaceDomainInputSchema = z.object({
  siteId: w3IdSchema,
  domain: z.string().trim().min(3).max(300),
});
/** Connecting the club's own domain: the records to add until it works. */
export const websiteWorkspaceDomainStatusSchema = z.object({
  domain: z.string().min(1),
  ready: z.boolean(),
  records: z.array(
    z.object({ type: z.string(), name: z.string(), value: z.string() }),
  ),
});

/** The site's files and rules, for a person's own assistant. */
export const websiteWorkspaceFilesInputSchema = z.object({
  siteId: w3IdSchema,
  /** Read the change's files instead of the live ones. */
  changeId: w3IdSchema.optional(),
});
export const websiteWorkspaceFilesSchema = z.object({
  siteId: w3IdSchema,
  rules: z.array(z.string()),
  guides: z.array(z.string()),
  files: z.array(
    z.object({
      path: z.string(),
      access: z.enum(["editable", "media", "read-only"]),
      bytes: z.number().int().nonnegative(),
    }),
  ),
});
export const websiteWorkspaceFileInputSchema =
  websiteWorkspaceFilesInputSchema.extend({ path: z.string().max(200) });
export const websiteWorkspaceFileSchema = z.object({
  path: z.string(),
  text: z.string(),
});
export const websiteWorkspaceProposeFilesInputSchema = z.object({
  siteId: w3IdSchema,
  /** Add to an open change; leave out to start one. */
  changeId: w3IdSchema.optional(),
  title: z.string().trim().min(3).max(80),
  summary: z.string().trim().min(3).max(700),
  files: z
    .array(
      z.union([
        z.object({ path: z.string().max(200), text: z.string() }).strict(),
        z
          .object({ path: z.string().max(200), attachmentId: w3IdSchema })
          .strict(),
        z
          .object({
            path: z.string().max(200),
            imageAddress: z.url().max(2000),
          })
          .strict(),
        z
          .object({ path: z.string().max(200), remove: z.literal(true) })
          .strict(),
      ]),
    )
    .min(1)
    .max(40),
});

/** Duna staff only: point a club's website at its code and hosting. */
export const websiteWorkspaceConnectInputSchema = z.object({
  organizationSlug: z.string().min(1).max(120),
  name: z.string().trim().min(2).max(100),
  repository: z.string().min(3).max(200),
  directory: z.string().min(1).max(200),
  branch: z.string().min(1).max(200),
  hostingProjectId: z.string().min(3).max(100),
  address: z
    .string()
    .max(253)
    .regex(/^[a-z0-9-]+(?:\.[a-z0-9-]+)+$/),
});

export type WebsiteWorkspaceSite = z.infer<typeof websiteWorkspaceSiteSchema>;
export type WebsiteWorkspaceChange = z.infer<
  typeof websiteWorkspaceChangeSchema
>;
export type WebsiteWorkspacePublishEvent = z.infer<
  typeof websiteWorkspacePublishEventSchema
>;
export type WebsiteWorkspacePublishing = z.infer<
  typeof websiteWorkspacePublishingSchema
>;
export type WebsiteWorkspaceAttachment = z.infer<
  typeof websiteWorkspaceAttachmentSchema
>;
