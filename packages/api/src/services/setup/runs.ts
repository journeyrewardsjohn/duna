/**
 * Setup runs: start, advance (resumable, idempotent, lease-fenced), finish,
 * fail and cancel. Run: queued → reading → review → applied; reading →
 * failed; queued | reading → cancelled.
 *
 * Long work survives a serverless timeout because every step persists its
 * progress: pages are rows (queued → reading → read | failed | skipped),
 * facts found on a page are written with the page in one transaction, and a
 * run is "held" only through its `updated_at` heartbeat. A step that stops
 * (timeout, crash, deploy) is taken over once the lease lapses, by the next
 * `run` poll or by `processPendingSetupRuns` (cron). Taking over puts any
 * half-read page back in the queue; nothing is read twice into the result.
 */
import {
  organizations,
  setupProposals,
  setupRunPages,
  setupRuns,
} from "@duna/db";
import { phoneCountryFor } from "@duna/core/phone";
import { log, report } from "@duna/observability";
import { TRPCError } from "@trpc/server";
import { waitUntil } from "@vercel/functions";
import { and, asc, desc, eq, gte, inArray, lt, ne, or, sql } from "drizzle-orm";
import type { z } from "zod";
import type { SetupRun, setupStartRunInputSchema } from "../../contracts/setup";
import { providerNotConfigured } from "../../observability";
import {
  createGatewayLookPicker,
  createGatewayOutsideSearch,
  createGatewayPagePlanner,
  type LookPicker,
  type OutsideSearch,
  type PagePlanner,
} from "./assistants";
import {
  isAllowedByRobots,
  parseRobots,
  planPages,
  readablePages,
  type RobotsRules,
} from "./discovery";
import {
  createGatewaySetupExtractor,
  isSetupModelConfigured,
  type SetupExtractor,
} from "./extractor";
import {
  SetupReadError,
  setupFailureMessages,
  type SetupFailureReason,
} from "./failure-reasons";
import { setupLimits } from "./limits";
import { chooseLook, type DrawSmallCopy } from "./look";
import { diffAgainstCurrent, mergeFacts } from "./merge";
import { namesClub, outsideFacts, outsidePages } from "./outside";
import {
  createSetupSiteReader,
  siteStatusFailure,
  type SetupReaderPage,
  type SetupSiteReader,
} from "./reader";
import {
  loadCurrentRecords,
  loadRunWithPages,
  runToContract,
  setupDatabase,
  type SetupExecutor,
  type SetupProposalRow,
  type SetupRunPageRow,
  type SetupRunRow,
} from "./records";
import { sanitisePageText } from "./sanitize";
import {
  checkSetupUrl,
  isSameSite,
  normaliseSetupUrl,
  sourcePath,
  systemHostResolver,
  type HostResolver,
} from "./url-safety";
import {
  brandingFacts,
  validatePageExtraction,
  type SetupFact,
} from "./validate";

/** Everything outside the database a run touches; tests inject recordings. */
export interface SetupRunDependencies {
  readonly reader?: SetupSiteReader;
  readonly extractor?: SetupExtractor;
  /**
   * The helpers around a read. A run with an injected reader or extractor
   * goes without the ones it does not inject.
   */
  readonly planner?: PagePlanner;
  readonly lookPicker?: LookPicker;
  readonly drawSmallCopy?: DrawSmallCopy;
  readonly outsideSearch?: OutsideSearch;
  readonly resolveHost?: HostResolver;
  /** Hands a run to background work; default: waitUntil on Vercel. */
  readonly schedule?: (runId: string) => void;
  readonly clock?: () => Date;
}

interface ResolvedDependencies {
  readonly reader: () => SetupSiteReader;
  readonly extractor: () => SetupExtractor;
  readonly planner?: PagePlanner;
  readonly lookPicker?: LookPicker;
  readonly drawSmallCopy: DrawSmallCopy;
  readonly outsideSearch?: OutsideSearch;
  readonly resolveHost: HostResolver;
  readonly schedule: (runId: string) => void;
  readonly clock: () => Date;
}

function resolveDependencies(
  deps: SetupRunDependencies = {},
): ResolvedDependencies {
  let reader = deps.reader;
  let extractor = deps.extractor;
  const live = !reader && !extractor && isSetupModelConfigured();
  return {
    reader: () => (reader ??= createSetupSiteReader()),
    extractor: () => (extractor ??= createGatewaySetupExtractor()),
    planner: deps.planner ?? (live ? createGatewayPagePlanner() : undefined),
    lookPicker:
      deps.lookPicker ?? (live ? createGatewayLookPicker() : undefined),
    // Loaded only when a picture is drawn: it brings an image library.
    drawSmallCopy:
      deps.drawSmallCopy ??
      (async (url, as) =>
        (await import("../brand/website-images")).drawSmallCopy(url, as)),
    outsideSearch:
      deps.outsideSearch ?? (live ? createGatewayOutsideSearch() : undefined),
    resolveHost: deps.resolveHost ?? systemHostResolver,
    schedule: deps.schedule ?? scheduleSetupRunAdvance,
    clock: deps.clock ?? (() => new Date()),
  };
}

/** Runs a step in the background without blocking the request. */
export function scheduleSetupRunAdvance(runId: string): void {
  const task = advanceSetupRun(runId).catch((error: unknown) => {
    report(error, { event: "setup.run.step-failed", fields: { runId } });
  });
  if (process.env.VERCEL) {
    try {
      waitUntil(task);
      return;
    } catch {
      // Outside a request (cron, scripts) the task simply runs.
    }
  }
  void task;
}

export type StartRunRequest = z.infer<typeof setupStartRunInputSchema>;

/**
 * Starts a run. Order matters: nothing reaches the network or the database
 * until the needed providers are configured and the address is valid.
 */
export async function startSetupRun(input: {
  readonly organizationId: string;
  readonly personId: string;
  readonly request: StartRunRequest;
  readonly now: Date;
  readonly deps?: SetupRunDependencies;
}): Promise<SetupRun> {
  const { request } = input;
  if (request.sourceKind === "google-listing") {
    // No listing reader exists yet: the honest not-configured state.
    providerNotConfigured("siteReader");
  }
  if (!input.deps?.extractor && !isSetupModelConfigured()) {
    providerNotConfigured("aiGateway");
  }
  let sourceUrl: string | null = null;
  if (request.sourceKind === "website") {
    const checked = normaliseSetupUrl(request.sourceUrl);
    if (!checked.ok) {
      throw new TRPCError({
        code: "BAD_REQUEST",
        message: setupFailureMessages[checked.reason],
      });
    }
    sourceUrl = checked.url;
  }
  const readingAllowed =
    request.sourceKind === "website" && request.allowReading === true;
  const sourceText =
    request.sourceKind === "description" ? request.sourceText.trim() : null;
  const deps = resolveDependencies(input.deps);
  const database = setupDatabase();

  const outcome = await database.transaction(async (tx) => {
    // One start at a time per club.
    await tx
      .select({ id: organizations.id })
      .from(organizations)
      .where(eq(organizations.id, input.organizationId))
      .for("update");
    const [active] = await tx
      .select()
      .from(setupRuns)
      .where(
        and(
          eq(setupRuns.organizationId, input.organizationId),
          inArray(setupRuns.status, ["queued", "reading"]),
        ),
      )
      .orderBy(desc(setupRuns.createdAt))
      .limit(1);
    if (active) {
      if (active.sourceUrl === sourceUrl && active.sourceText === sourceText) {
        return { runId: active.id, created: false };
      }
      throw new TRPCError({
        code: "CONFLICT",
        message:
          "Duna is already reading for this club. Wait for it to finish, or cancel it.",
      });
    }
    const since = new Date(input.now.getTime() - 24 * 60 * 60_000);
    const [{ count }] = (await tx
      .select({ count: sql<number>`count(*)::int` })
      .from(setupRuns)
      .where(
        and(
          eq(setupRuns.organizationId, input.organizationId),
          gte(setupRuns.createdAt, since),
        ),
      )) as [{ count: number }];
    if (Number(count) >= setupLimits.runsPerClubPerDay) {
      throw new TRPCError({
        code: "TOO_MANY_REQUESTS",
        message: `Duna can read for your club ${setupLimits.runsPerClubPerDay} times a day. Try again tomorrow, or fill in your club by hand.`,
      });
    }
    const [previous] = await tx
      .select({ id: setupRuns.id })
      .from(setupRuns)
      .where(
        and(
          eq(setupRuns.organizationId, input.organizationId),
          inArray(setupRuns.status, ["review", "applied"]),
        ),
      )
      .orderBy(desc(setupRuns.createdAt))
      .limit(1);
    const [run] = await tx
      .insert(setupRuns)
      .values({
        organizationId: input.organizationId,
        sourceKind: request.sourceKind,
        sourceUrl,
        sourceText,
        status: "queued",
        pagesTotal: sourceUrl ? 1 : 0,
        previousRunId: previous?.id ?? null,
        startedByPersonId: input.personId,
        readingAllowedByPersonId: readingAllowed ? input.personId : null,
        readingAllowedAt: readingAllowed ? input.now : null,
        createdAt: input.now,
        updatedAt: input.now,
      })
      .returning({ id: setupRuns.id });
    if (sourceUrl) {
      await tx.insert(setupRunPages).values({
        runId: run!.id,
        position: 0,
        url: sourceUrl,
        title: "Home",
        status: "queued",
        createdAt: input.now,
      });
    }
    return { runId: run!.id, created: true };
  });
  if (outcome.created) {
    log.info("setup.run.started", {
      runId: outcome.runId,
      organizationId: input.organizationId,
      sourceKind: request.sourceKind,
    });
  }
  deps.schedule(outcome.runId);
  const loaded = await loadRunWithPages(
    database,
    input.organizationId,
    outcome.runId,
  );
  return runToContract(loaded!.run, loaded!.pages);
}

function isActive(run: SetupRunRow): boolean {
  return run.status === "queued" || run.status === "reading";
}

/** True when a run is waiting for work and nobody holds it. */
export function needsAdvance(run: SetupRunRow, now: Date): boolean {
  if (run.status === "queued") return true;
  return (
    run.status === "reading" &&
    run.updatedAt.getTime() < now.getTime() - setupLimits.leaseMs
  );
}

/** The `run` query: returns the run and, if it stalled, wakes it up. */
export async function getSetupRun(input: {
  readonly organizationId: string;
  readonly runId: string;
  readonly now: Date;
  readonly deps?: SetupRunDependencies;
}): Promise<SetupRun> {
  const loaded = await loadRunWithPages(
    setupDatabase(),
    input.organizationId,
    input.runId,
  );
  if (!loaded)
    throw new TRPCError({
      code: "NOT_FOUND",
      message: "That setup run was not found.",
    });
  if (needsAdvance(loaded.run, input.now)) {
    resolveDependencies(input.deps).schedule(loaded.run.id);
  }
  return runToContract(loaded.run, loaded.pages);
}

export async function getLatestSetupRun(input: {
  readonly organizationId: string;
  readonly now: Date;
  readonly deps?: SetupRunDependencies;
}): Promise<SetupRun | null> {
  const [latest] = await setupDatabase()
    .select({ id: setupRuns.id })
    .from(setupRuns)
    .where(eq(setupRuns.organizationId, input.organizationId))
    .orderBy(desc(setupRuns.createdAt))
    .limit(1);
  if (!latest) return null;
  return getSetupRun({ ...input, runId: latest.id });
}

/** Cancels a queued or reading run; facts gathered so far are discarded. */
export async function cancelSetupRun(input: {
  readonly organizationId: string;
  readonly runId: string;
  readonly now: Date;
}): Promise<SetupRun> {
  const database = setupDatabase();
  await database.transaction(async (tx) => {
    const [run] = await tx
      .update(setupRuns)
      .set({ status: "cancelled", finishedAt: input.now, updatedAt: input.now })
      .where(
        and(
          eq(setupRuns.id, input.runId),
          eq(setupRuns.organizationId, input.organizationId),
          inArray(setupRuns.status, ["queued", "reading"]),
        ),
      )
      .returning({ id: setupRuns.id });
    if (!run) return;
    await tx.delete(setupProposals).where(eq(setupProposals.runId, run.id));
    await tx
      .update(setupRunPages)
      .set({ status: "skipped" })
      .where(
        and(
          eq(setupRunPages.runId, run.id),
          inArray(setupRunPages.status, ["queued", "reading"]),
        ),
      );
    log.info("setup.run.cancelled", { runId: run.id });
  });
  const loaded = await loadRunWithPages(
    database,
    input.organizationId,
    input.runId,
  );
  if (!loaded)
    throw new TRPCError({
      code: "NOT_FOUND",
      message: "That setup run was not found.",
    });
  if (!["cancelled"].includes(loaded.run.status) && isActive(loaded.run)) {
    throw new TRPCError({
      code: "CONFLICT",
      message: "This run could not be cancelled.",
    });
  }
  return runToContract(loaded.run, loaded.pages);
}

/** Claims the run for one step; undefined when another step holds it or it is done. */
async function claimRun(
  runId: string,
  now: Date,
): Promise<SetupRunRow | undefined> {
  const database = setupDatabase();
  const staleBefore = new Date(now.getTime() - setupLimits.leaseMs);
  return database.transaction(async (tx) => {
    const [claimed] = await tx
      .update(setupRuns)
      .set({
        status: "reading",
        startedAt: sql`coalesce(${setupRuns.startedAt}, ${now})`,
        updatedAt: now,
      })
      .where(
        and(
          eq(setupRuns.id, runId),
          or(
            eq(setupRuns.status, "queued"),
            and(
              eq(setupRuns.status, "reading"),
              lt(setupRuns.updatedAt, staleBefore),
            ),
          ),
        ),
      )
      .returning();
    if (!claimed) return undefined;
    // A page left half-read by a stopped step goes back in the queue.
    await tx
      .update(setupRunPages)
      .set({ status: "queued" })
      .where(
        and(
          eq(setupRunPages.runId, runId),
          eq(setupRunPages.status, "reading"),
        ),
      );
    return claimed;
  });
}

async function heartbeat(runId: string, now: Date): Promise<boolean> {
  const [row] = await setupDatabase()
    .update(setupRuns)
    .set({ updatedAt: now })
    .where(and(eq(setupRuns.id, runId), eq(setupRuns.status, "reading")))
    .returning({ id: setupRuns.id });
  return Boolean(row);
}

/** Hands the run back so the next step can start at once. */
async function releaseRun(runId: string, now: Date): Promise<void> {
  await setupDatabase()
    .update(setupRuns)
    .set({ updatedAt: new Date(now.getTime() - setupLimits.leaseMs - 1) })
    .where(and(eq(setupRuns.id, runId), eq(setupRuns.status, "reading")));
}

export async function failSetupRun(
  runId: string,
  reason: SetupFailureReason,
  now: Date,
): Promise<void> {
  await setupDatabase().transaction(async (tx) => {
    const [run] = await tx
      .update(setupRuns)
      .set({
        status: "failed",
        outcome: "site-unreachable",
        failureReason: reason,
        finishedAt: now,
        updatedAt: now,
      })
      .where(
        and(
          eq(setupRuns.id, runId),
          inArray(setupRuns.status, ["queued", "reading"]),
        ),
      )
      .returning({ id: setupRuns.id });
    if (!run) return;
    await tx.delete(setupProposals).where(eq(setupProposals.runId, runId));
    await tx
      .update(setupRunPages)
      .set({ status: "skipped" })
      .where(
        and(eq(setupRunPages.runId, runId), eq(setupRunPages.status, "queued")),
      );
  });
  log.warn("setup.run.failed", { runId, reason });
}

async function validationContext(organizationId: string) {
  const [organization] = await setupDatabase()
    .select({
      name: organizations.name,
      currency: organizations.currency,
      countryCode: organizations.countryCode,
    })
    .from(organizations)
    .where(eq(organizations.id, organizationId))
    .limit(1);
  return {
    clubName: organization?.name ?? "",
    currency: organization?.currency ?? "USD",
    phoneCountry: phoneCountryFor(organization?.countryCode),
  };
}

/** Stores the facts of one page and marks it read, atomically. */
async function recordPage(input: {
  readonly run: SetupRunRow;
  readonly pageId?: string;
  readonly facts: readonly SetupFact[];
  readonly title?: string;
  readonly url?: string;
  readonly now: Date;
}): Promise<boolean> {
  return setupDatabase().transaction(async (tx) => {
    const [held] = await tx
      .update(setupRuns)
      .set({
        pagesRead: input.pageId
          ? sql`${setupRuns.pagesRead} + 1`
          : setupRuns.pagesRead,
        itemsFound: sql`${setupRuns.itemsFound} + ${input.facts.length}`,
        updatedAt: input.now,
      })
      .where(
        and(eq(setupRuns.id, input.run.id), eq(setupRuns.status, "reading")),
      )
      .returning({ id: setupRuns.id });
    if (!held) return false;
    if (input.facts.length) {
      await tx.insert(setupProposals).values(
        input.facts.map((fact) => ({
          organizationId: input.run.organizationId,
          runId: input.run.id,
          category: fact.category,
          fieldKey: fact.fieldKey,
          label: fact.label.slice(0, 200),
          payload: {
            ...fact.value,
            mergeKey: fact.mergeKey,
            confidence: fact.confidence,
            quotes: [fact.quote],
          },
          sourcePages: [fact.quote.page],
          needsCheck: fact.checks.length > 0,
          checkNote: fact.checks.length ? fact.checks.join(". ") : null,
          createdAt: input.now,
          updatedAt: input.now,
        })),
      );
    }
    if (input.pageId) {
      await tx
        .update(setupRunPages)
        .set({
          status: "read",
          itemsFound: input.facts.length,
          readAt: input.now,
          ...(input.title ? { title: input.title.slice(0, 200) } : {}),
          ...(input.url ? { url: input.url } : {}),
        })
        .where(
          and(
            eq(setupRunPages.id, input.pageId),
            eq(setupRunPages.status, "reading"),
          ),
        );
    }
    return true;
  });
}

async function markPage(
  pageId: string,
  status: "failed" | "skipped",
): Promise<void> {
  await setupDatabase()
    .update(setupRunPages)
    .set({ status })
    .where(
      and(
        eq(setupRunPages.id, pageId),
        inArray(setupRunPages.status, ["reading", "queued"]),
      ),
    );
}

function factFromRow(row: SetupProposalRow): SetupFact {
  const { mergeKey, confidence, quotes, ...value } = row.payload as Record<
    string,
    unknown
  > & {
    mergeKey?: string;
    confidence?: "stated" | "inferred";
    quotes?: { page: string; text: string }[];
  };
  return {
    category: row.category as SetupFact["category"],
    fieldKey: row.fieldKey,
    mergeKey: mergeKey ?? row.fieldKey,
    label: row.label,
    value,
    quote: quotes?.[0] ?? { page: row.sourcePages[0] ?? "/", text: "" },
    confidence: confidence ?? "stated",
    checks: row.checkNote ? row.checkNote.split(". ").filter(Boolean) : [],
  };
}

/**
 * Merges the run's facts, diffs them against the club's current records,
 * supersedes older pending proposals and opens the run for review. Runs in
 * one transaction fenced on `status = 'reading'`, so it happens once.
 */
export async function finishSetupRun(runId: string, now: Date): Promise<void> {
  const finished = await setupDatabase().transaction(async (tx) => {
    const [run] = await tx
      .select()
      .from(setupRuns)
      .where(and(eq(setupRuns.id, runId), eq(setupRuns.status, "reading")))
      .for("update");
    if (!run) return undefined;
    // Pages are read side by side: the site's order decides, not the finish.
    const order = new Map(
      (
        await tx
          .select()
          .from(setupRunPages)
          .where(eq(setupRunPages.runId, runId))
      ).map((page) => [sourcePath(page.url), page.position]),
    );
    const place = (row: SetupProposalRow) =>
      order.get(row.sourcePages[0] ?? "") ?? order.size;
    const raw = (
      await tx
        .select()
        .from(setupProposals)
        .where(eq(setupProposals.runId, runId))
    ).sort((left, right) => place(left) - place(right));
    const current = await loadCurrentRecords(
      tx as SetupExecutor,
      run.organizationId,
    );
    const drafts = diffAgainstCurrent(
      mergeFacts(raw.map(factFromRow)),
      current,
    );
    await tx.delete(setupProposals).where(eq(setupProposals.runId, runId));
    if (drafts.length) {
      await tx.insert(setupProposals).values(
        drafts.map((draft) => ({
          organizationId: run.organizationId,
          runId,
          category: draft.category,
          fieldKey: draft.fieldKey,
          label: draft.label.slice(0, 200),
          payload: draft.payload,
          candidates: draft.candidates,
          sourcePages: draft.sourcePages,
          needsCheck: draft.needsCheck,
          checkNote: draft.checkNote ?? null,
          createdAt: now,
          updatedAt: now,
        })),
      );
    }
    // A newer read replaces what older runs still had pending.
    await tx
      .update(setupProposals)
      .set({ decision: "superseded", updatedAt: now })
      .where(
        and(
          eq(setupProposals.organizationId, run.organizationId),
          ne(setupProposals.runId, runId),
          eq(setupProposals.decision, "pending"),
        ),
      );
    await tx
      .update(setupRunPages)
      .set({ status: "skipped" })
      .where(
        and(
          eq(setupRunPages.runId, runId),
          inArray(setupRunPages.status, ["queued", "reading"]),
        ),
      );
    const outcome =
      run.sourceKind === "description"
        ? "no-website"
        : drafts.length < setupLimits.foundVeryLittleBelow
          ? "found-very-little"
          : "complete";
    await tx
      .update(setupRuns)
      .set({
        status: "review",
        outcome,
        itemsFound: drafts.length,
        finishedAt: now,
        updatedAt: now,
      })
      .where(eq(setupRuns.id, runId));
    return { outcome, proposals: drafts.length, rawFacts: raw.length };
  });
  if (finished) log.info("setup.run.finished", { runId, ...finished });
}

/** Reads one page through the reader with the URL checks around it. */
async function readCheckedPage(input: {
  readonly url: string;
  /** The page must stay on this address's site. */
  readonly site?: string;
  readonly discover: boolean;
  readonly deps: ResolvedDependencies;
}) {
  const before = await checkSetupUrl(input.url, input.deps.resolveHost);
  if (!before.ok) throw new SetupReadError(before.reason);
  const page = await input.deps
    .reader()
    .read(before.url, { discover: input.discover });
  const statusFailure = siteStatusFailure(page.statusCode);
  if (statusFailure) throw statusFailure;
  // Redirects: wherever the reader ended up must pass the same checks.
  const after = await checkSetupUrl(
    page.finalUrl || before.url,
    input.deps.resolveHost,
  );
  if (!after.ok) throw new SetupReadError("address-not-allowed");
  if (input.site && !isSameSite(after.url, input.site)) {
    throw new SetupReadError("address-not-allowed");
  }
  if (page.markdown.length > setupLimits.maxPageChars)
    throw new SetupReadError("too-large");
  return { ...page, finalUrl: after.url };
}

interface Step {
  readonly run: SetupRunRow;
  readonly deps: ResolvedDependencies;
  readonly context: Awaited<ReturnType<typeof validationContext>>;
}

/** The site's rules for tools like Duna, refusing the page they forbid. */
async function robotsFor(
  url: string,
  deps: ResolvedDependencies,
): Promise<RobotsRules> {
  const checked = await checkSetupUrl(url, deps.resolveHost);
  if (!checked.ok) throw new SetupReadError(checked.reason);
  const { origin, pathname } = new URL(checked.url);
  const robots = parseRobots(await deps.reader().readRobots(origin));
  if (!isAllowedByRobots(robots, pathname))
    throw new SetupReadError("robots-disallowed");
  return robots;
}

/** What one page's text states, checked against that text. */
async function factsOn(
  { run, deps, context }: Step,
  pageNumber: number,
  path: string,
  markdown: string,
): Promise<SetupFact[]> {
  const sanitised = sanitisePageText(markdown);
  if (!sanitised.text.trim()) return [];
  let facts: SetupFact[] = [];
  let dropped = 0;
  try {
    const raw = await deps.extractor()({ source: path, text: sanitised.text });
    ({ facts, dropped } = validatePageExtraction(raw, {
      page: path,
      text: sanitised.text,
      ...context,
    }));
  } catch (error) {
    // The page was read; extraction failing must not fail the run.
    report(error, {
      event: "setup.extract.failed",
      fields: { runId: run.id, pageNumber },
    });
  }
  log.info("setup.page.extracted", {
    runId: run.id,
    pageNumber,
    facts: facts.length,
    dropped,
    removedLines: sanitised.removedLines,
    chars: markdown.length,
  });
  return facts;
}

/** A helper's answer, or nothing: the run never fails for want of one. */
async function helped<T>(
  runId: string,
  helper: string,
  ask: () => Promise<T>,
): Promise<T | undefined> {
  try {
    return await ask();
  } catch (error) {
    report(error, {
      event: "setup.helper.failed",
      fields: { runId, helper },
    });
    return undefined;
  }
}

/** The pages to read after the home page. */
async function pagesAfterHome(
  { run, deps }: Step,
  page: SetupReaderPage,
  robots: RobotsRules | undefined,
): Promise<readonly { readonly url: string; readonly title: string }[]> {
  const limit = setupLimits.maxPages - 1;
  const { planner } = deps;
  const listed = await helped(run.id, "sitemap", async () =>
    deps.reader().readSitemap?.(new URL(page.finalUrl).origin),
  );
  if (planner) {
    const choices = readablePages(
      page.finalUrl,
      [
        ...(page.labelledLinks ??
          page.links.map((url) => ({ url, label: "" }))),
        ...(listed ?? []).map((url) => ({ url, label: "" })),
      ],
      robots,
    ).slice(0, setupLimits.maxPlannerLinks);
    const ids = choices.length
      ? await helped(run.id, "planner", () =>
          planner(
            choices.map(({ url, label }, index) => ({
              id: index + 1,
              path: new URL(url).pathname,
              label: label.slice(0, 80),
            })),
            limit,
          ),
        )
      : undefined;
    const chosen = [...new Set(ids)].flatMap((id) => choices[id - 1] ?? []);
    if (chosen.length)
      return chosen.slice(0, limit).map(({ url, label }) => ({
        url,
        title: pageTitle(label, url),
      }));
  }
  return planPages(
    page.finalUrl,
    [...page.links, ...(listed ?? [])],
    robots,
  ).map(({ url, topic }) => ({
    url,
    title: topic[0]!.toUpperCase() + topic.slice(1),
  }));
}

/** The link's own words; for one without any, the end of its address. */
function pageTitle(label: string, url: string): string {
  if (label && label.length <= 60) return label;
  const last = new URL(url).pathname.split("/").filter(Boolean).at(-1) ?? "";
  const words = last
    .replace(/\.\w+$/, "")
    .replace(/[-_]+/g, " ")
    .trim();
  return words
    ? (words[0]!.toUpperCase() + words.slice(1)).slice(0, 60)
    : "Page";
}

async function addPages(
  run: SetupRunRow,
  first: number,
  pages: readonly { readonly url: string; readonly title: string }[],
  now: Date,
): Promise<void> {
  const database = setupDatabase();
  if (pages.length) {
    await database
      .insert(setupRunPages)
      .values(
        pages.map(({ url, title }, index) => ({
          runId: run.id,
          position: first + index,
          url,
          title,
          status: "queued",
          createdAt: now,
        })),
      )
      .onConflictDoNothing();
  }
  await database
    .update(setupRuns)
    .set({ pagesTotal: first + pages.length })
    .where(and(eq(setupRuns.id, run.id), eq(setupRuns.status, "reading")));
}

async function readHomePage(step: Step, row: SetupRunPageRow): Promise<void> {
  const { run, deps, context } = step;
  // The club asked for its own site to be read: its word replaces the site's
  // standing request to tools. A site that refuses the read itself (401,
  // 403) still ends the run.
  const robots = run.readingAllowedAt
    ? undefined
    : await robotsFor(row.url, deps);
  const page = await readCheckedPage({ url: row.url, discover: true, deps });
  if (sanitisePageText(page.markdown).text.replace(/\s+/g, " ").length < 40)
    throw new SetupReadError("nothing-readable");
  if (!(await heartbeat(run.id, deps.clock()))) return;
  const path = sourcePath(page.finalUrl);
  const { lookPicker } = deps;
  const [facts, planned, look] = await Promise.all([
    factsOn(step, row.position, path, page.markdown),
    pagesAfterHome(step, page, robots),
    lookPicker
      ? helped(run.id, "look", () =>
          chooseLook({
            page,
            clubName: context.clubName,
            draw: deps.drawSmallCopy,
            pick: lookPicker,
          }),
        )
      : undefined,
  ]);
  await addPages(run, 1, planned, deps.clock());
  await recordPage({
    run,
    pageId: row.id,
    facts: [...facts, ...brandingFacts(look ?? page.branding, path)],
    title: "Home",
    url: page.finalUrl,
    now: deps.clock(),
  });
}

async function readFurtherPage(
  step: Step,
  row: SetupRunPageRow,
  homeUrl: string,
): Promise<void> {
  const { run, deps, context } = step;
  const outside = !isSameSite(row.url, homeUrl);
  if (outside) await robotsFor(row.url, deps);
  const page = await readCheckedPage({
    url: row.url,
    site: outside ? row.url : homeUrl,
    discover: false,
    deps,
  });
  let facts: SetupFact[] = [];
  if (!outside) {
    const path = sourcePath(page.finalUrl);
    facts = await factsOn(step, row.position, path, page.markdown);
  } else if (namesClub(page.markdown, context.clubName)) {
    const path = new URL(page.finalUrl).pathname;
    facts = outsideFacts(
      await factsOn(step, row.position, path, page.markdown),
      page.finalUrl,
    );
  }
  await recordPage({ run, pageId: row.id, facts, now: deps.clock() });
}

/**
 * Looks beyond the club's own site, once, when it names no team or no coach.
 * True when there are more pages to read.
 */
async function lookOutside(
  { run, deps, context }: Step,
  pages: readonly SetupRunPageRow[],
  homeUrl: string,
): Promise<boolean> {
  const { outsideSearch } = deps;
  if (!outsideSearch || !context.clubName) return false;
  if (pages.some((page) => !isSameSite(page.url, homeUrl))) return false;
  const found = await setupDatabase()
    .selectDistinct({ fieldKey: setupProposals.fieldKey })
    .from(setupProposals)
    .where(eq(setupProposals.runId, run.id));
  const has = (key: string) => found.some((fact) => fact.fieldKey === key);
  const missing = [
    ...(has("team.squad") ? [] : ["teams" as const]),
    ...(has("team.member") ? [] : ["coaches" as const]),
  ];
  if (missing.length === 0) return false;
  if (!(await heartbeat(run.id, deps.clock()))) return false;
  const urls = await helped(run.id, "outside", () =>
    outsideSearch({
      clubName: context.clubName,
      host: new URL(homeUrl).hostname,
      missing,
    }),
  );
  const chosen = outsidePages(urls ?? [], homeUrl);
  if (chosen.length === 0) return false;
  await addPages(
    run,
    Math.max(...pages.map((page) => page.position)) + 1,
    chosen.map((url) => ({
      url,
      title: new URL(url).hostname.replace(/^www\./, ""),
    })),
    deps.clock(),
  );
  return true;
}

/**
 * One step of a run: claims it, reads pages until the step budget is spent,
 * and finishes the run when nothing is left. The home page is read alone,
 * the others a few at a time. Safe to call any number of times,
 * concurrently, after a crash: the lease and the per-page status make every
 * step idempotent.
 */
export async function advanceSetupRun(
  runId: string,
  dependencies?: SetupRunDependencies,
): Promise<void> {
  const deps = resolveDependencies(dependencies);
  const stepStarted = deps.clock();
  const run = await claimRun(runId, stepStarted);
  if (!run) return;
  const context = await validationContext(run.organizationId);
  const step: Step = { run, deps, context };

  if (
    run.startedAt &&
    deps.clock().getTime() - run.startedAt.getTime() > setupLimits.runDeadlineMs
  ) {
    if (run.pagesRead > 0) await finishSetupRun(runId, deps.clock());
    else await failSetupRun(runId, "timed-out", deps.clock());
    return;
  }

  if (run.sourceKind === "description") {
    try {
      const sanitised = sanitisePageText(run.sourceText ?? "");
      const raw = await deps.extractor()({
        source: "description",
        text: sanitised.text,
      });
      const { facts, dropped } = validatePageExtraction(raw, {
        page: "description",
        text: sanitised.text,
        ...context,
      });
      log.info("setup.page.extracted", {
        runId,
        facts: facts.length,
        dropped,
        removedLines: sanitised.removedLines,
      });
      if (await recordPage({ run, facts, now: deps.clock() })) {
        await finishSetupRun(runId, deps.clock());
      }
    } catch (error) {
      report(error, { event: "setup.extract.failed", fields: { runId } });
      await releaseRun(runId, deps.clock());
    }
    return;
  }

  while (
    deps.clock().getTime() - stepStarted.getTime() <
    setupLimits.stepBudgetMs
  ) {
    const pages = await setupDatabase()
      .select()
      .from(setupRunPages)
      .where(eq(setupRunPages.runId, runId))
      .orderBy(asc(setupRunPages.position));
    const home = pages.find((page) => page.position === 0);
    const queued = pages.filter((page) => page.status === "queued");
    if (queued.length === 0) {
      if (home?.status !== "read") return;
      if (await lookOutside(step, pages, home.url)) continue;
      await finishSetupRun(runId, deps.clock());
      return;
    }
    const next =
      queued[0]!.position === 0
        ? [queued[0]!]
        : queued.slice(0, setupLimits.pagesAtOnce);
    const claimed = await setupDatabase()
      .update(setupRunPages)
      .set({ status: "reading" })
      .where(
        and(
          inArray(
            setupRunPages.id,
            next.map((page) => page.id),
          ),
          eq(setupRunPages.status, "queued"),
        ),
      )
      .returning();
    if (claimed.length === 0) return;
    if (!(await heartbeat(runId, deps.clock()))) return; // cancelled meanwhile

    const outcomes = await Promise.all(
      claimed.map(async (page) => {
        const isHome = page.position === 0;
        try {
          if (isHome) await readHomePage(step, page);
          else await readFurtherPage(step, page, home!.url);
          return true;
        } catch (error) {
          const reason =
            error instanceof SetupReadError ? error.reason : undefined;
          if (!reason) {
            report(error, {
              event: "setup.page.failed",
              fields: { runId, pageNumber: page.position },
            });
          }
          if (isHome) {
            await failSetupRun(runId, reason ?? "no-response", deps.clock());
            return false;
          }
          await markPage(page.id, "failed");
          log.warn("setup.page.failed", {
            runId,
            pageNumber: page.position,
            reason: reason ?? "error",
          });
          return true;
        }
      }),
    );
    if (outcomes.includes(false)) return;
  }
  // Budget spent: hand the run back and continue in a fresh step.
  await releaseRun(runId, deps.clock());
  deps.schedule(runId);
}

/** Cron entry: advances every run that is waiting or whose step stalled. */
export async function processPendingSetupRuns(input?: {
  readonly limit?: number;
  readonly now?: Date;
  readonly deps?: SetupRunDependencies;
}): Promise<{ readonly advanced: number }> {
  const now = input?.now ?? new Date();
  const staleBefore = new Date(now.getTime() - setupLimits.leaseMs);
  const candidates = await setupDatabase()
    .select({ id: setupRuns.id })
    .from(setupRuns)
    .where(
      or(
        eq(setupRuns.status, "queued"),
        and(
          eq(setupRuns.status, "reading"),
          lt(setupRuns.updatedAt, staleBefore),
        ),
      ),
    )
    .orderBy(asc(setupRuns.updatedAt))
    .limit(Math.min(20, Math.max(1, input?.limit ?? 5)));
  for (const candidate of candidates) {
    await advanceSetupRun(candidate.id, input?.deps);
  }
  return { advanced: candidates.length };
}

/**
 * Retention (proposed default, docs/product/club-setup.md): run pages and
 * quoted text are deleted once a run finished more than `retentionDays`
 * ago. Decisions, applied values and the audit trail stay.
 */
export async function purgeExpiredSetupRunData(
  now: Date,
): Promise<{ readonly runs: number }> {
  const cutoff = new Date(
    now.getTime() - setupLimits.retentionDays * 24 * 60 * 60_000,
  );
  return setupDatabase().transaction(async (tx) => {
    const expired = await tx
      .select({ id: setupRuns.id })
      .from(setupRuns)
      .where(and(lt(setupRuns.finishedAt, cutoff)));
    const ids = expired.map((run) => run.id);
    if (!ids.length) return { runs: 0 };
    await tx.delete(setupRunPages).where(inArray(setupRunPages.runId, ids));
    await tx
      .update(setupProposals)
      .set({ payload: sql`${setupProposals.payload} - 'quotes'` })
      .where(inArray(setupProposals.runId, ids));
    await tx
      .update(setupRuns)
      .set({
        sourceText: sql`case when ${setupRuns.sourceKind} = 'description' then '[removed]' else null end`,
      })
      .where(inArray(setupRuns.id, ids));
    return { runs: ids.length };
  });
}
