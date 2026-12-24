/**
 * Router: website-workspace. A club's bespoke website, changed by asking
 * Duna or by a person's own assistant over MCP. Shapes are in
 * ../contracts/website-workspace.ts, rules in ../services/website-workspace.
 *
 * Mounted once in ../router.ts as `operator.websiteWorkspace`
 * (organizationProcedure). The service decides who may do what: the club's
 * owners and managers change the site, only an owner publishes, and nothing
 * publishes itself. In demo mode every procedure answers with its fixture
 * from @duna/core/demo/website-workspace.
 */
import {
  websiteWorkspaceDemo,
  websiteWorkspaceDemoIds,
} from "@duna/core/demo/website-workspace";
import { TRPCError } from "@trpc/server";
import {
  organizationProcedure,
  rateLimitMiddleware,
  router,
  superAdminProcedure,
} from "../auth";
import { websiteWorkspaceChangeOutput } from "../router-outputs";
import {
  websiteWorkspaceAnswerJobInputSchema,
  websiteWorkspaceApprovedDomainsSchema,
  websiteWorkspaceAttachInputSchema,
  websiteWorkspaceAttachmentSchema,
  websiteWorkspaceChangeInputSchema,
  websiteWorkspaceChangesInputSchema,
  websiteWorkspaceChangesSchema,
  websiteWorkspaceChangeSummarySchema,
  websiteWorkspaceConnectInputSchema,
  websiteWorkspaceCreateChangeInputSchema,
  websiteWorkspaceDomainInputSchema,
  websiteWorkspaceDomainStatusSchema,
  websiteWorkspaceFileInputSchema,
  websiteWorkspaceFileSchema,
  websiteWorkspaceFilesInputSchema,
  websiteWorkspaceFilesSchema,
  websiteWorkspacePagesSchema,
  websiteWorkspaceProposeFilesInputSchema,
  websiteWorkspacePublishingSchema,
  websiteWorkspacePublishInputSchema,
  websiteWorkspaceRestoreInputSchema,
  websiteWorkspaceSendMessageInputSchema,
  websiteWorkspaceSiteInputSchema,
  websiteWorkspaceSitesSchema,
  websiteWorkspaceUndoInputSchema,
  websiteWorkspaceVersionsSchema,
  type WebsiteWorkspacePublishing,
} from "../contracts/website-workspace";
import { usesDemoData } from "../services/data-source";
import * as workspace from "../services/website-workspace";
import { domainSeamStatus, domainSeamStatusSchema } from "./seam-status";

const read = organizationProcedure("sessions:read");
const write = organizationProcedure("sessions:write");
const publishing = write.use(
  rateLimitMiddleware({
    id: "website-publish",
    capacity: 10,
    refillPerMinute: 2,
    scope: "organization",
  }),
);

const demo = websiteWorkspaceDemo;
const NOW = "2026-11-28T16:00:00.000Z";
function demoChange(changeId: string) {
  const change = demo.changes.find(
    (candidate) => candidate.changeId === changeId,
  );
  if (!change) throw new TRPCError({ code: "NOT_FOUND" });
  return change;
}
function demoSite(siteId: string) {
  if (!demo.sites.sites.some((site) => site.siteId === siteId))
    throw new TRPCError({ code: "NOT_FOUND" });
}
const isMainDemoSite = (siteId: string) => {
  demoSite(siteId);
  return siteId === websiteWorkspaceDemoIds.site;
};
const demoPublishing = (
  siteId: string,
  kind: WebsiteWorkspacePublishing["kind"],
  changeId?: string,
): WebsiteWorkspacePublishing => ({
  jobId: websiteWorkspaceDemoIds.latestPublish,
  siteId,
  kind,
  status: "queued",
  changeId,
  startedAt: NOW,
});
/** Real files exist only for a connected site. */
const notInDemo = () =>
  new TRPCError({
    code: "PRECONDITION_FAILED",
    message: "Sample data has no website files. Connect a real site first.",
  });

export const websiteWorkspaceOperatorRouter = router({
  status: read
    .output(domainSeamStatusSchema)
    .query(() => domainSeamStatus("website-workspace")),

  /** The club's sites with live version, last publish and open changes. */
  sites: read
    .output(websiteWorkspaceSitesSchema)
    .query(({ ctx }) =>
      usesDemoData() ? demo.sites : workspace.listSites(ctx.actor),
    ),

  pages: read
    .input(websiteWorkspaceSiteInputSchema)
    .output(websiteWorkspacePagesSchema)
    .query(({ ctx, input: { siteId } }) => {
      if (!usesDemoData()) return workspace.listPages(ctx.actor, siteId);
      return isMainDemoSite(siteId) ? demo.pages : { siteId, pages: [] };
    }),

  /** Changes on a site, newest first, optionally by status. */
  changes: read
    .input(websiteWorkspaceChangesInputSchema)
    .output(websiteWorkspaceChangesSchema)
    .query(({ ctx, input: { siteId, status } }) => {
      if (!usesDemoData())
        return workspace.listChanges(ctx.actor, siteId, status);
      demoSite(siteId);
      return {
        siteId,
        changes: demo.changes
          .filter(
            (change) =>
              change.siteId === siteId && (!status || change.status === status),
          )
          .map((change) => websiteWorkspaceChangeSummarySchema.parse(change)),
      };
    }),

  /** One change with its chat, files, checks, pages and preview. */
  change: read
    .input(websiteWorkspaceChangeInputSchema)
    .output(websiteWorkspaceChangeOutput)
    .query(({ ctx, input: { changeId } }) =>
      usesDemoData()
        ? demoChange(changeId)
        : workspace.getChange(ctx.actor, changeId),
    ),

  /** Ask Duna for a change. Nothing goes live until an owner publishes it. */
  createChange: write
    .input(websiteWorkspaceCreateChangeInputSchema)
    .output(websiteWorkspaceChangeOutput)
    .mutation(({ ctx, input }) => {
      if (!usesDemoData()) return workspace.createChange(ctx.actor, input);
      demoSite(input.siteId);
      return {
        ...demoChange(websiteWorkspaceDemoIds.inProgressChange),
        changeId: input.changeId,
        siteId: input.siteId,
        requestText: input.requestText,
        title: input.requestText.slice(0, 80),
      };
    }),

  /** Ask for more on a change, or answer Duna's question. */
  sendMessage: write
    .input(websiteWorkspaceSendMessageInputSchema)
    .output(websiteWorkspaceChangeOutput)
    .mutation(({ ctx, input }) => {
      if (!usesDemoData()) return workspace.sendMessage(ctx.actor, input);
      return { ...demoChange(input.changeId), status: "in-progress" as const };
    }),

  /** Answer the job that needs the person; the same as sending a message. */
  answerJob: write
    .input(websiteWorkspaceAnswerJobInputSchema)
    .output(websiteWorkspaceChangeOutput)
    .mutation(({ ctx, input }) => {
      if (!usesDemoData())
        return workspace.sendMessage(ctx.actor, {
          changeId: input.changeId,
          body: input.answer,
        });
      const change = demoChange(input.changeId);
      return {
        ...change,
        jobs: change.jobs.map((job) =>
          job.jobId === input.jobId && job.status === "needs-you"
            ? { ...job, status: "queued" as const, question: undefined }
            : job,
        ),
      };
    }),

  /** Move an out-of-date change onto the site as it is live now. */
  refresh: write
    .input(websiteWorkspaceChangeInputSchema)
    .output(websiteWorkspaceChangeOutput)
    .mutation(({ ctx, input: { changeId } }) => {
      if (!usesDemoData()) return workspace.refreshChange(ctx.actor, changeId);
      return { ...demoChange(changeId), status: "in-progress" as const };
    }),

  /** Throw a change away; reserved credits are returned. */
  discard: write
    .input(websiteWorkspaceChangeInputSchema)
    .output(websiteWorkspaceChangeOutput)
    .mutation(({ ctx, input: { changeId } }) => {
      if (!usesDemoData()) return workspace.discardChange(ctx.actor, changeId);
      return {
        ...demoChange(changeId),
        status: "discarded" as const,
        creditsReserved: 0,
      };
    }),

  /** Register a file uploaded to Duna's storage, to send with a request. */
  attach: write
    .input(websiteWorkspaceAttachInputSchema)
    .output(websiteWorkspaceAttachmentSchema)
    .mutation(({ ctx, input }) => {
      if (usesDemoData()) throw notInDemo();
      return workspace.addAttachment(ctx.actor, input);
    }),

  /** The other websites Duna may read words and pictures from. */
  approvedDomains: read
    .input(websiteWorkspaceSiteInputSchema)
    .output(websiteWorkspaceApprovedDomainsSchema)
    .query(({ ctx, input: { siteId } }) => {
      if (!usesDemoData())
        return workspace.listApprovedDomains(ctx.actor, siteId);
      return isMainDemoSite(siteId) ? demo.domains : { siteId, domains: [] };
    }),
  approveDomain: write
    .input(websiteWorkspaceDomainInputSchema)
    .output(websiteWorkspaceApprovedDomainsSchema)
    .mutation(({ ctx, input: { siteId, domain } }) => {
      if (!usesDemoData())
        return workspace.approveDomain(ctx.actor, siteId, domain);
      demoSite(siteId);
      return {
        siteId,
        domains: [...demo.domains.domains, { domain, approvedAt: NOW }],
      };
    }),
  removeDomain: write
    .input(websiteWorkspaceDomainInputSchema)
    .output(websiteWorkspaceApprovedDomainsSchema)
    .mutation(({ ctx, input: { siteId, domain } }) => {
      if (!usesDemoData())
        return workspace.removeApprovedDomain(ctx.actor, siteId, domain);
      demoSite(siteId);
      return {
        siteId,
        domains: demo.domains.domains.filter((row) => row.domain !== domain),
      };
    }),

  /** The site's files and rules, for a person's own assistant. */
  files: read
    .input(websiteWorkspaceFilesInputSchema)
    .output(websiteWorkspaceFilesSchema)
    .query(({ ctx, input }) => {
      if (usesDemoData()) throw notInDemo();
      return workspace.listFiles(ctx.actor, input);
    }),
  file: read
    .input(websiteWorkspaceFileInputSchema)
    .output(websiteWorkspaceFileSchema)
    .query(({ ctx, input }) => {
      if (usesDemoData()) throw notInDemo();
      return workspace.readFile(ctx.actor, input);
    }),
  /** A change written by a person's own assistant, held to the same rules. */
  proposeFiles: write
    .input(websiteWorkspaceProposeFilesInputSchema)
    .output(websiteWorkspaceChangeOutput)
    .mutation(({ ctx, input }) => {
      if (usesDemoData()) throw notInDemo();
      return workspace.proposeFiles(ctx.actor, input);
    }),

  /** An owner publishes a reviewed change; refused when it is out of date. */
  publish: publishing
    .input(websiteWorkspacePublishInputSchema)
    .output(websiteWorkspacePublishingSchema)
    .mutation(({ ctx, input }) => {
      if (!usesDemoData()) return workspace.publishChange(ctx.actor, input);
      const change = demoChange(input.changeId);
      if (change.behindLive || change.status === "out-of-date")
        throw new TRPCError({
          code: "CONFLICT",
          message:
            "The live site changed since this preview. Update the change first.",
        });
      if (change.status !== "ready-for-review")
        throw new TRPCError({ code: "PRECONDITION_FAILED" });
      return demoPublishing(change.siteId, "publish", change.changeId);
    }),

  /** Publish history, newest first. */
  versions: read
    .input(websiteWorkspaceSiteInputSchema)
    .output(websiteWorkspaceVersionsSchema)
    .query(({ ctx, input: { siteId } }) => {
      if (!usesDemoData()) return workspace.listVersions(ctx.actor, siteId);
      return isMainDemoSite(siteId) ? demo.versions : { siteId, events: [] };
    }),

  /** Undo the latest publish. What Duna stored since is kept. */
  undo: publishing
    .input(websiteWorkspaceUndoInputSchema)
    .output(websiteWorkspacePublishingSchema)
    .mutation(({ ctx, input }) => {
      if (!usesDemoData())
        return workspace.goBack(ctx.actor, {
          ...input,
          undoEventId: input.eventId,
        });
      demoSite(input.siteId);
      return demoPublishing(input.siteId, "undo");
    }),

  /** Make an earlier version live again, as a new version. */
  restore: publishing
    .input(websiteWorkspaceRestoreInputSchema)
    .output(websiteWorkspacePublishingSchema)
    .mutation(({ ctx, input }) => {
      if (!usesDemoData())
        return workspace.goBack(ctx.actor, {
          ...input,
          restoreVersion: input.version,
        });
      demoSite(input.siteId);
      if (!demo.versions.events.some((row) => row.version === input.version))
        throw new TRPCError({ code: "NOT_FOUND" });
      return demoPublishing(input.siteId, "restore");
    }),

  /** The club's own domain: connect it, or check whether it works yet. */
  connectDomain: publishing
    .input(websiteWorkspaceDomainInputSchema)
    .output(websiteWorkspaceDomainStatusSchema)
    .mutation(({ ctx, input }) => {
      if (usesDemoData()) throw notInDemo();
      return workspace.connectSiteDomain(ctx.actor, input.siteId, input.domain);
    }),
});

/** Duna staff connect a club's website to its code and hosting. */
export const websiteWorkspaceAdminRouter = router({
  connect: superAdminProcedure
    .input(websiteWorkspaceConnectInputSchema)
    .mutation(({ ctx, input }) => {
      if (usesDemoData()) throw notInDemo();
      return workspace.connectWebsite(ctx.actor, input);
    }),
});
