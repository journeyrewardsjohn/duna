/**
 * Membership card backgrounds: a club asks for one, a background job has it
 * made (queued → making → ready, or failed with a reference and a plain
 * reason), the files are copied into Duna's own storage, and the club
 * publishes one or discards it. One request at a time per club, a monthly
 * allowance, and the background a new one replaces is kept to go back to.
 */
import {
  auditLog,
  getDatabase,
  getTransactionalDatabase,
  organizationBrandAssets,
  organizationCardBackgrounds,
  organizationThemes,
  organizations,
} from "@duna/db";
import { log, report } from "@duna/observability";
import {
  measureCardContrast,
  resolveClubLogo,
  storedCardContrast,
  type CardContrast,
} from "@duna/tideline-core";
import { TRPCError } from "@trpc/server";
import {
  and,
  asc,
  desc,
  eq,
  gte,
  inArray,
  isNotNull,
  isNull,
  ne,
  sql,
} from "drizzle-orm";
import type { BrandAsset, CardBackground } from "../../contracts/brand";
import { checkSetupUrl } from "../setup/url-safety";
import {
  cardConceptFor,
  type CardConceptWriter,
  type ClubWorld,
} from "./card-concept";
import { cleanCardPrompt, composeCardBackgroundRequest } from "./direction";
import { CARD_ASPECT_RATIO, brandLimits } from "./limits";
import { readMp4 } from "./mp4";
import { cropRgba, decodePng, encodePng, isPng, resizeRgba } from "./png";
import { sniffMedia } from "./sniff";
import {
  assertBrandEditor,
  assetOf,
  bad,
  brandAudit,
  type BrandWriter,
} from "./shared";
import { brandPath, isOwnBrandPath, type BrandStorage } from "./storage";
import type {
  BackgroundFailure,
  CardBackgroundProvider,
  ProviderFile,
} from "./video-provider";

type Row = typeof organizationCardBackgrounds.$inferSelect;

/**
 * The first version offered four fixed scenes and kept the choice in
 * `motion_style`. Every card now starts from the club's own concept (kept in
 * `brand_snapshot`), so new rows all carry this one value.
 */
const MOTION_STYLE = "abstract-colour";

/** `provider` of a finished video the club added itself; nobody made it. */
const OWN_VIDEO = "upload";

export type CardBackgroundFailureCode =
  BackgroundFailure | "timed-out" | "storage-failed";

/** Why it failed, for the person who asked. No service is named. */
export const cardBackgroundFailureReasons: Readonly<
  Record<CardBackgroundFailureCode, string>
> = {
  "refused-by-content-check":
    "The content check refused this request. Change your words or images and try again.",
  "service-failed":
    "The video couldn't be made this time. Try again in a few minutes.",
  "result-invalid":
    "What came back wasn't a usable video, so Duna didn't keep it. Try again.",
  "timed-out": "Making it took too long and was stopped. Try again.",
  "storage-failed": "Duna couldn't save the finished video. Try again.",
};

export function cardBackgroundOf(row: Row): CardBackground {
  const reason =
    cardBackgroundFailureReasons[row.failureCode as CardBackgroundFailureCode];
  return {
    id: row.id,
    status: row.status as CardBackground["status"],
    idea: row.brandSnapshot.concept?.idea ?? null,
    uploaded: row.provider === OWN_VIDEO,
    prompt: row.prompt,
    requestedAt: row.requestedAt.toISOString(),
    completedAt: row.completedAt?.toISOString() ?? null,
    failure:
      row.status === "failed"
        ? {
            reference: row.failureReference ?? row.id,
            reason: reason ?? cardBackgroundFailureReasons["service-failed"],
          }
        : null,
    loopUrl: row.loopUrl,
    loopBytes: row.loopBytes,
    posterUrl: row.posterUrl,
    stillUrl: row.stillUrl,
    contrast: storedCardContrast(row.contrast),
    published: row.publishedAt !== null && row.retiredAt === null,
  };
}

/** The first instant of the month `now` is in, and of the next (UTC). */
export function allowanceWindow(now: Date): { from: Date; resetsAt: Date } {
  return {
    from: new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1)),
    resetsAt: new Date(
      Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 1, 1),
    ),
  };
}

/**
 * Requests this month that count: every one that did not fail. A club's own
 * finished videos are not requests and never count.
 */
export async function cardBackgroundAllowance(
  organizationId: string,
  now: Date,
) {
  const { from, resetsAt } = allowanceWindow(now);
  const [counted] = await getDatabase()
    .select({ used: sql<number>`count(*)::int` })
    .from(organizationCardBackgrounds)
    .where(
      and(
        eq(organizationCardBackgrounds.organizationId, organizationId),
        gte(organizationCardBackgrounds.requestedAt, from),
        ne(organizationCardBackgrounds.status, "failed"),
        ne(organizationCardBackgrounds.provider, OWN_VIDEO),
      ),
    );
  const limit = brandLimits.monthlyGenerations;
  const used = counted?.used ?? 0;
  return {
    limit,
    used,
    left: Math.max(0, limit - used),
    resetsAt: resetsAt.toISOString(),
  };
}

/** Screens the person's words. `block` refuses; anything else lets it through. */
export type PromptScreen = (
  prompt: string,
) => Promise<{ readonly decision: "safe" | "review" | "block" }>;

/**
 * Asks for a new background. Composes nothing yet and calls nobody: the
 * request is queued, and the background job picks it up.
 */
export async function requestCardBackground(input: {
  readonly writer: BrandWriter;
  readonly providerKey: string;
  readonly prompt?: string;
  readonly inspirationAssetIds: readonly string[];
  readonly screenPrompt?: PromptScreen;
}): Promise<CardBackground> {
  const { writer } = input;
  assertBrandEditor(writer);
  const prompt = cleanCardPrompt(input.prompt);
  if (prompt && input.screenPrompt) {
    const screened = await input.screenPrompt(prompt);
    if (screened.decision === "block")
      bad(
        "Duna can't use those words. Describe the pattern, light and mood you want.",
      );
  }
  const inspirationIds = [...new Set(input.inspirationAssetIds)];
  if (inspirationIds.length > brandLimits.inspirationMax)
    bad(
      `Choose up to ${brandLimits.inspirationMax} of your own images or videos.`,
    );
  const database = getDatabase();
  if (inspirationIds.length) {
    const owned = await database
      .select({ id: organizationBrandAssets.id })
      .from(organizationBrandAssets)
      .where(
        and(
          inArray(organizationBrandAssets.id, inspirationIds),
          eq(organizationBrandAssets.organizationId, writer.organizationId),
          inArray(organizationBrandAssets.kind, [
            "inspiration-image",
            "inspiration-video",
          ]),
          isNull(organizationBrandAssets.removedAt),
        ),
      );
    if (owned.length !== inspirationIds.length)
      bad("You can only use images and videos your club uploaded to Duna.");
  }
  const allowance = await cardBackgroundAllowance(
    writer.organizationId,
    writer.now,
  );
  if (allowance.left <= 0) {
    throw new TRPCError({
      code: "TOO_MANY_REQUESTS",
      message: `Your club has used all ${allowance.limit} card backgrounds for this month. More are available next month.`,
    });
  }
  const [theme] = await database
    .select({
      palette: organizationThemes.palette,
      logoSet: organizationThemes.logoSet,
      logoUrl: organizationThemes.logoUrl,
      markUrl: organizationThemes.markUrl,
      logoLightUrl: organizationThemes.logoLightUrl,
      logoDarkUrl: organizationThemes.logoDarkUrl,
    })
    .from(organizationThemes)
    .where(eq(organizationThemes.organizationId, writer.organizationId))
    .limit(1);
  const colors = theme ? [theme.palette.primary, theme.palette.accent] : [];
  // The reference is a PNG (never the vector): the club's square logo.
  const saved = theme?.logoSet
    ? resolveClubLogo(theme.logoSet, { shape: "square", ground: "light" })
    : null;
  const logoUrl = saved?.entry.url;
  try {
    return await getTransactionalDatabase().transaction(async (tx) => {
      const [row] = await tx
        .insert(organizationCardBackgrounds)
        .values({
          organizationId: writer.organizationId,
          status: "queued",
          motionStyle: MOTION_STYLE,
          prompt: prompt ?? null,
          inspirationAssetIds: inspirationIds,
          brandSnapshot: { colors, ...(logoUrl ? { logoUrl } : {}) },
          provider: input.providerKey,
          requestedByPersonId: writer.personId,
          requestedAt: writer.now,
          updatedAt: writer.now,
        })
        .returning();
      await tx.insert(auditLog).values(
        brandAudit(
          writer,
          "card_background.requested",
          "organization_card_background",
          row!.id,
          "A membership card background was requested.",
          {
            inspirations: inspirationIds.length,
            hasPrompt: Boolean(prompt),
          },
        ),
      );
      return cardBackgroundOf(row!);
    });
  } catch (error) {
    // The one-in-flight index: somebody at the club already asked.
    if (
      String((error as { message?: unknown })?.message ?? "").includes(
        "organization_card_backgrounds_one_in_flight",
      ) ||
      (error as { code?: string })?.code === "23505" ||
      (error as { cause?: { code?: string } })?.cause?.code === "23505"
    ) {
      throw new TRPCError({
        code: "CONFLICT",
        message:
          "One card background is already being made for your club. Wait for it to finish.",
      });
    }
    throw error;
  }
}

// ------------------------------------------------------------ the job itself

const reference = (id: string) => `CB-${id.slice(0, 8).toUpperCase()}`;

async function fail(row: Row, code: CardBackgroundFailureCode, now: Date) {
  await getDatabase()
    .update(organizationCardBackgrounds)
    .set({
      status: "failed",
      failureCode: code,
      failureReference: reference(row.id),
      completedAt: now,
      updatedAt: now,
    })
    .where(
      and(
        eq(organizationCardBackgrounds.id, row.id),
        inArray(organizationCardBackgrounds.status, ["queued", "making"]),
      ),
    );
  log.warn("brand.card_background.failed", {
    organizationId: row.organizationId,
    backgroundId: row.id,
    reference: reference(row.id),
    failure: code,
  });
}

/** What Duna knows about the club: its concept is written from this. */
async function clubWorld(
  row: Row,
  references: readonly string[],
): Promise<ClubWorld> {
  const [club] = await getDatabase()
    .select({
      name: organizations.name,
      displayName: organizationThemes.brandDisplayName,
      tagline: organizationThemes.tagline,
      about: organizationThemes.profileSummary,
      locality: organizations.locality,
      region: organizations.administrativeArea,
      volleyball: organizations.volleyballTypes,
      heroType: organizationThemes.heroMediaType,
      heroMedia: organizationThemes.heroMediaUrl,
      heroPoster: organizationThemes.heroPosterUrl,
    })
    .from(organizations)
    .leftJoin(
      organizationThemes,
      eq(organizationThemes.organizationId, organizations.id),
    )
    .where(eq(organizations.id, row.organizationId))
    .limit(1);
  const logo = row.brandSnapshot.logoUrl;
  // The club page picture is an address somebody typed: only a public one is
  // shown to the model, and Duna's servers never open it themselves.
  const cover = club?.heroType === "video" ? club.heroPoster : club?.heroMedia;
  const page = cover?.startsWith("https://")
    ? await checkSetupUrl(cover)
    : undefined;
  return {
    name: club?.displayName?.trim() || club?.name || "",
    tagline: club?.tagline,
    about: club?.about,
    place: [club?.locality, club?.region].filter(Boolean).join(", "),
    volleyball: club?.volleyball,
    colors: row.brandSnapshot.colors,
    ...(row.prompt ? { prompt: row.prompt } : {}),
    imageUrls: [
      ...(logo ? [logo] : []),
      ...(page?.ok ? [page.url] : []),
      ...references,
    ],
  };
}

/**
 * Reference images for the picture: the club media chosen for this request,
 * all in Duna's own storage. Never the logo, which the maker would draw; the
 * concept is written from it instead.
 */
async function referenceUrls(row: Row): Promise<string[]> {
  const urls: string[] = [];
  if (row.inspirationAssetIds.length) {
    const assets = await getDatabase()
      .select()
      .from(organizationBrandAssets)
      .where(
        and(
          inArray(organizationBrandAssets.id, [...row.inspirationAssetIds]),
          eq(organizationBrandAssets.organizationId, row.organizationId),
          isNull(organizationBrandAssets.removedAt),
        ),
      );
    for (const asset of assets) {
      const url =
        asset.kind === "inspiration-video" ? asset.frameUrl : asset.url;
      if (url) urls.push(url);
    }
  }
  return urls;
}

async function start(
  row: Row,
  provider: CardBackgroundProvider,
  writeConcept: CardConceptWriter | undefined,
  now: Date,
): Promise<void> {
  const [claimed] = await getDatabase()
    .update(organizationCardBackgrounds)
    .set({ status: "making", startedAt: now, updatedAt: now })
    .where(
      and(
        eq(organizationCardBackgrounds.id, row.id),
        eq(organizationCardBackgrounds.status, "queued"),
      ),
    )
    .returning();
  if (!claimed) return;
  try {
    const references = await referenceUrls(claimed);
    const concept = await cardConceptFor(
      await clubWorld(claimed, references),
      writeConcept,
    );
    const composed = composeCardBackgroundRequest({
      concept,
      colors: claimed.brandSnapshot.colors,
      hasReferences: references.length > 0,
      prompt: claimed.prompt ?? undefined,
    });
    const { ref } = await provider.generateLoopingBackground({
      composed,
      referenceUrls: references,
      idempotencyKey: claimed.id,
    });
    await getDatabase()
      .update(organizationCardBackgrounds)
      .set({
        providerRef: { ...ref },
        brandSnapshot: { ...claimed.brandSnapshot, concept },
        updatedAt: now,
      })
      .where(eq(organizationCardBackgrounds.id, claimed.id));
    log.info("brand.card_background.started", {
      organizationId: claimed.organizationId,
      backgroundId: claimed.id,
    });
  } catch (error) {
    report(error, {
      event: "brand.card_background.start_failed",
      tags: { backgroundId: claimed.id },
    });
    await fail(claimed, "service-failed", now);
  }
}

function checkedFile(
  file: ProviderFile | undefined,
  kind: "video" | "image",
  maxBytes: number,
) {
  if (!file || file.bytes.length === 0 || file.bytes.length > maxBytes)
    return undefined;
  const media = sniffMedia(file.bytes);
  if (!media || media.kind !== kind) return undefined;
  return { bytes: file.bytes, ...media };
}

/**
 * The scrim for a poster Duna can read (a PNG); null otherwise. Posters are
 * wider than a card, so the part a card shows is what is measured.
 */
export function posterContrast(poster: Uint8Array): CardContrast | null {
  if (!isPng(poster)) return null;
  try {
    return measureCardContrast(cropRgba(decodePng(poster), CARD_ASPECT_RATIO));
  } catch {
    return null;
  }
}

/** A lighter still (at most 744 px wide) from a PNG poster; the poster itself otherwise. */
function reducedMotionStill(poster: Uint8Array): Uint8Array {
  if (!isPng(poster)) return poster;
  try {
    const image = decodePng(poster);
    if (image.width <= 744) return poster;
    const height = Math.round((image.height * 744) / image.width);
    return encodePng(resizeRgba(image, 744, height));
  } catch {
    return poster;
  }
}

type CheckedFile = NonNullable<ReturnType<typeof checkedFile>>;
type StoredCardFiles = Pick<
  Row,
  "loopUrl" | "loopBytes" | "posterUrl" | "stillUrl"
>;

/** Keeps a loop, its poster and its still under the background's own folder. */
async function storeCardFiles(
  storage: BrandStorage,
  row: Pick<Row, "id" | "organizationId">,
  files: { loop: CheckedFile; poster: CheckedFile; still?: CheckedFile },
): Promise<StoredCardFiles> {
  const { loop, poster } = files;
  const still =
    files.still ??
    checkedFile(
      { bytes: reducedMotionStill(poster.bytes) },
      "image",
      brandLimits.posterMaxBytes,
    ) ??
    poster;
  const put = (name: string, file: CheckedFile) =>
    storage.put(
      brandPath(row.organizationId, "card", row.id, name),
      file.bytes,
      file.contentType,
    );
  const [a, b, c] = await Promise.all([
    put(`loop.${loop.extension}`, loop),
    put(`poster.${poster.extension}`, poster),
    put(`still.${still.extension}`, still),
  ]);
  return {
    loopUrl: a.url,
    loopBytes: loop.bytes.length,
    posterUrl: b.url,
    stillUrl: c.url,
  };
}

async function finish(
  row: Row,
  provider: CardBackgroundProvider,
  storage: BrandStorage,
  now: Date,
): Promise<void> {
  const result = await provider.fetchResult(row.providerRef ?? {});
  const loop = checkedFile(result.loop, "video", brandLimits.loopMaxBytes);
  const poster = checkedFile(
    result.poster,
    "image",
    brandLimits.posterMaxBytes,
  );
  if (!loop || !poster) return fail(row, "result-invalid", now);
  let stored: StoredCardFiles;
  try {
    stored = await storeCardFiles(storage, row, {
      loop,
      poster,
      still: checkedFile(result.still, "image", brandLimits.posterMaxBytes),
    });
  } catch (error) {
    report(error, {
      event: "brand.card_background.storage_failed",
      tags: { backgroundId: row.id },
    });
    return fail(row, "storage-failed", now);
  }
  await getDatabase()
    .update(organizationCardBackgrounds)
    .set({
      status: "ready",
      ...stored,
      contrast: posterContrast(poster.bytes) as Record<string, unknown> | null,
      completedAt: now,
      updatedAt: now,
    })
    .where(
      and(
        eq(organizationCardBackgrounds.id, row.id),
        eq(organizationCardBackgrounds.status, "making"),
      ),
    );
  log.info("brand.card_background.ready", {
    organizationId: row.organizationId,
    backgroundId: row.id,
    loopBytes: loop.bytes.length,
  });
}

async function check(
  row: Row,
  provider: CardBackgroundProvider,
  storage: BrandStorage,
  now: Date,
): Promise<void> {
  // Take this turn: a second job run (the cron and an open studio) skips it.
  const [mine] = await getDatabase()
    .update(organizationCardBackgrounds)
    .set({ updatedAt: now })
    .where(
      and(
        eq(organizationCardBackgrounds.id, row.id),
        eq(organizationCardBackgrounds.status, "making"),
        eq(organizationCardBackgrounds.updatedAt, row.updatedAt),
      ),
    )
    .returning();
  if (!mine) return;
  const age = now.getTime() - (mine.startedAt ?? mine.requestedAt).getTime();
  if (age > brandLimits.generationTimeoutMs)
    return fail(mine, "timed-out", now);
  if (!mine.providerRef) {
    // Claimed but never handed over (a crash in between): give up after two minutes.
    if (age > 120_000) await fail(mine, "service-failed", now);
    return;
  }
  try {
    const status = await provider.status(mine.providerRef);
    if (status.state === "failed") return await fail(mine, status.failure, now);
    if (status.state === "making") {
      await getDatabase()
        .update(organizationCardBackgrounds)
        .set({ providerRef: { ...status.ref } })
        .where(eq(organizationCardBackgrounds.id, mine.id));
      return;
    }
    await finish(
      { ...mine, providerRef: { ...status.ref } },
      provider,
      storage,
      now,
    );
  } catch (error) {
    // A failed poll is not a failed video: the next run asks again, and the
    // timeout above ends it if the service never answers.
    report(error, {
      event: "brand.card_background.check_failed",
      tags: { backgroundId: mine.id },
    });
  }
}

/**
 * One run of the background job: starts queued requests and checks the ones
 * being made. The cron calls it for every club; an open studio calls it for
 * its own club so the person need not wait for the next minute.
 */
export async function advanceCardBackgrounds(input: {
  readonly providers: Readonly<Record<string, CardBackgroundProvider>>;
  readonly storage: BrandStorage;
  /** Writes each club's concept; without one Duna uses a plain concept. */
  readonly writeConcept?: CardConceptWriter;
  readonly now: Date;
  readonly organizationId?: string;
  readonly limit?: number;
}): Promise<{ readonly advanced: number }> {
  const rows = await getDatabase()
    .select()
    .from(organizationCardBackgrounds)
    .where(
      and(
        inArray(organizationCardBackgrounds.status, ["queued", "making"]),
        input.organizationId
          ? eq(organizationCardBackgrounds.organizationId, input.organizationId)
          : undefined,
      ),
    )
    .orderBy(asc(organizationCardBackgrounds.requestedAt))
    .limit(input.limit ?? 10);
  for (const row of rows) {
    const provider = input.providers[row.provider];
    if (!provider) {
      // Its maker is not set up here any more; say so rather than wait forever.
      await fail(row, "service-failed", input.now);
    } else if (row.status === "queued") {
      await start(row, provider, input.writeConcept, input.now);
    } else {
      await check(row, provider, input.storage, input.now);
    }
  }
  return { advanced: rows.length };
}

// ------------------------------------------------- a club's own finished video

/** What is wrong with a finished video, in plain words; undefined when fine. */
export function ownVideoProblem(bytes: Uint8Array): string | undefined {
  const video =
    sniffMedia(bytes)?.kind === "video" ? readMp4(bytes) : undefined;
  if (!video) return "Duna couldn't read that video. Use an MP4.";
  if (video.codec !== "avc1" && video.codec !== "avc3")
    return "Save the video as H.264 MP4, so it plays on every phone.";
  const { min, max } = brandLimits.ownLoopSeconds;
  if (video.seconds < min || video.seconds > max)
    return `Use a video between ${min} and ${max} seconds long.`;
  if (video.width < brandLimits.ownLoopMinWidth)
    return `Use a video at least ${brandLimits.ownLoopMinWidth} pixels wide.`;
  const shape = video.width / Math.max(video.height, 1);
  if (
    shape < brandLimits.ownLoopShape.min ||
    shape > brandLimits.ownLoopShape.max
  )
    return "Use a wide video, close to the shape of a card (1142 by 720 fits exactly).";
  return undefined;
}

/**
 * Adds a finished video the club already uploaded to Duna, with its opening
 * frame (taken by the browser). It joins the list as ready: nothing is made,
 * nothing is counted, and a person still has to publish it. `id` is chosen
 * by the caller, so the same upload sent twice is added once.
 */
export async function addCardVideo(input: {
  readonly writer: BrandWriter;
  readonly storage: BrandStorage;
  readonly id: string;
  readonly url: string;
  readonly posterUrl: string;
}): Promise<CardBackground> {
  const { writer, storage, id } = input;
  assertBrandEditor(writer);
  const row = { id, organizationId: writer.organizationId };
  const existing = async () => {
    const [found] = await getDatabase()
      .select()
      .from(organizationCardBackgrounds)
      .where(eq(organizationCardBackgrounds.id, id))
      .limit(1);
    if (!found) return undefined;
    if (
      found.organizationId !== writer.organizationId ||
      found.provider !== OWN_VIDEO
    )
      bad("Duna couldn't add that video. Try again.");
    return cardBackgroundOf(found);
  };
  const before = await existing();
  if (before) return before;

  const own = async (url: string, maxBytes: number, tooLarge: string) => {
    const file = await storage.head(url);
    if (!file || !isOwnBrandPath(file.pathname, writer.organizationId))
      bad("You can only use a video your club uploaded to Duna.");
    if (file.size > maxBytes) bad(tooLarge);
    return storage.read(file);
  };
  const [loopBytes, posterBytes] = await Promise.all([
    own(input.url, brandLimits.loopMaxBytes, "Videos must be under 12 MB."),
    own(
      input.posterUrl,
      brandLimits.posterMaxBytes,
      "Duna couldn't read a frame of that video. Try another.",
    ),
  ]);
  const problem = ownVideoProblem(loopBytes);
  if (problem) bad(problem);
  const loop = checkedFile(
    { bytes: loopBytes },
    "video",
    brandLimits.loopMaxBytes,
  );
  const poster = checkedFile(
    { bytes: posterBytes },
    "image",
    brandLimits.posterMaxBytes,
  );
  if (!loop || !poster)
    bad("Duna couldn't read a frame of that video. Try another.");
  // Copied, so what was checked is what members' cards play.
  const stored = await storeCardFiles(storage, row, { loop, poster });

  return getTransactionalDatabase().transaction(async (tx) => {
    const [added] = await tx
      .insert(organizationCardBackgrounds)
      .values({
        ...row,
        ...stored,
        status: "ready",
        motionStyle: MOTION_STYLE,
        brandSnapshot: { colors: [] },
        provider: OWN_VIDEO,
        contrast: posterContrast(poster.bytes) as Record<
          string,
          unknown
        > | null,
        requestedByPersonId: writer.personId,
        requestedAt: writer.now,
        completedAt: writer.now,
        updatedAt: writer.now,
      })
      .onConflictDoNothing({ target: organizationCardBackgrounds.id })
      .returning();
    if (!added) return (await existing())!;
    await tx
      .insert(auditLog)
      .values(
        brandAudit(
          writer,
          "card_background.uploaded",
          "organization_card_background",
          id,
          "The club added its own card video.",
          { id, loopBytes: loop.bytes.length },
        ),
      );
    return cardBackgroundOf(added);
  });
}

// ---------------------------------------------------- publish, discard, back

async function ownRow(writer: BrandWriter, id: string): Promise<Row> {
  const [row] = await getDatabase()
    .select()
    .from(organizationCardBackgrounds)
    .where(
      and(
        eq(organizationCardBackgrounds.id, id),
        eq(organizationCardBackgrounds.organizationId, writer.organizationId),
      ),
    )
    .limit(1);
  if (!row) {
    throw new TRPCError({
      code: "NOT_FOUND",
      message:
        "That card background isn't here any more. Reload to see the list.",
    });
  }
  return row;
}

const current = (organizationId: string) =>
  and(
    eq(organizationCardBackgrounds.organizationId, organizationId),
    isNotNull(organizationCardBackgrounds.publishedAt),
    isNull(organizationCardBackgrounds.retiredAt),
  );

/** Puts a ready background on members' cards; the one it replaces is kept. */
export async function publishCardBackground(input: {
  readonly writer: BrandWriter;
  readonly id: string;
  /** Measured by the preview; used only when the server has none. */
  readonly contrast?: unknown;
}): Promise<CardBackground> {
  const { writer } = input;
  assertBrandEditor(writer);
  const row = await ownRow(writer, input.id);
  if (row.status !== "ready")
    bad("Only a finished background can be published.");
  if (row.publishedAt && !row.retiredAt) return cardBackgroundOf(row);
  const measured = row.contrast ? null : storedCardContrast(input.contrast);
  return getTransactionalDatabase().transaction(async (tx) => {
    await tx
      .update(organizationCardBackgrounds)
      .set({ retiredAt: writer.now, updatedAt: writer.now })
      .where(current(writer.organizationId));
    const [published] = await tx
      .update(organizationCardBackgrounds)
      .set({
        publishedAt: writer.now,
        publishedByPersonId: writer.personId,
        retiredAt: null,
        ...(measured ? { contrast: { ...measured } } : {}),
        updatedAt: writer.now,
      })
      .where(eq(organizationCardBackgrounds.id, row.id))
      .returning();
    await tx
      .insert(auditLog)
      .values(
        brandAudit(
          writer,
          "card_background.published",
          "organization_card_background",
          row.id,
          "A membership card background was published to members' cards.",
          { id: row.id, published: true },
        ),
      );
    return cardBackgroundOf(published!);
  });
}

/** Throws away a finished or failed result that is not on members' cards. */
export async function discardCardBackground(input: {
  readonly writer: BrandWriter;
  readonly id: string;
}): Promise<CardBackground> {
  const { writer } = input;
  assertBrandEditor(writer);
  const row = await ownRow(writer, input.id);
  if (row.publishedAt && !row.retiredAt)
    bad(
      "This one is on members' cards. Go back to another before discarding it.",
    );
  if (row.status !== "ready" && row.status !== "failed")
    bad("Wait for it to finish before discarding it.");
  return getTransactionalDatabase().transaction(async (tx) => {
    // A failed row keeps its status (the checks require it); both leave the list.
    const [discarded] = await tx
      .update(organizationCardBackgrounds)
      .set({
        ...(row.status === "ready" ? { status: "discarded" } : {}),
        discardedAt: writer.now,
        updatedAt: writer.now,
      })
      .where(eq(organizationCardBackgrounds.id, row.id))
      .returning();
    await tx
      .insert(auditLog)
      .values(
        brandAudit(
          writer,
          "card_background.discarded",
          "organization_card_background",
          row.id,
          "A membership card background was discarded.",
          { id: row.id, discarded: true },
        ),
      );
    return cardBackgroundOf(discarded!);
  });
}

async function previousRow(organizationId: string): Promise<Row | undefined> {
  const [row] = await getDatabase()
    .select()
    .from(organizationCardBackgrounds)
    .where(
      and(
        eq(organizationCardBackgrounds.organizationId, organizationId),
        eq(organizationCardBackgrounds.status, "ready"),
        isNotNull(organizationCardBackgrounds.publishedAt),
        isNotNull(organizationCardBackgrounds.retiredAt),
      ),
    )
    .orderBy(desc(organizationCardBackgrounds.retiredAt))
    .limit(1);
  return row;
}

/**
 * Goes back: to the background before this one, or to Duna's own art
 * (`none`). What comes off the cards is kept, so this can be undone too.
 */
export async function restoreCardBackground(input: {
  readonly writer: BrandWriter;
  readonly to: "previous" | "none";
}): Promise<{ readonly published: CardBackground | null }> {
  const { writer } = input;
  assertBrandEditor(writer);
  const previous =
    input.to === "previous"
      ? await previousRow(writer.organizationId)
      : undefined;
  if (input.to === "previous" && !previous)
    bad("There is no earlier card background to go back to.");
  return getTransactionalDatabase().transaction(async (tx) => {
    const retired = await tx
      .update(organizationCardBackgrounds)
      .set({ retiredAt: writer.now, updatedAt: writer.now })
      .where(current(writer.organizationId))
      .returning({ id: organizationCardBackgrounds.id });
    let published: Row | undefined;
    if (previous) {
      [published] = await tx
        .update(organizationCardBackgrounds)
        .set({
          publishedAt: writer.now,
          publishedByPersonId: writer.personId,
          retiredAt: null,
          updatedAt: writer.now,
        })
        .where(eq(organizationCardBackgrounds.id, previous.id))
        .returning();
    }
    await tx
      .insert(auditLog)
      .values(
        brandAudit(
          writer,
          "card_background.restored",
          "organization_card_background",
          previous?.id ?? retired[0]?.id ?? writer.organizationId,
          previous
            ? "The club went back to its earlier card background."
            : "The club went back to Duna's card art.",
          { to: input.to, retired: retired.map((row) => row.id) },
        ),
      );
    return { published: published ? cardBackgroundOf(published) : null };
  });
}

// ------------------------------------------------------------- inspirations

/**
 * Records a file the club already uploaded to Duna as inspiration. The
 * address is only accepted when Duna's own storage has it under this club's
 * brand folder, and its recorded type and size are within the limits.
 */
export async function registerInspiration(input: {
  readonly writer: BrandWriter;
  readonly storage: BrandStorage;
  readonly url: string;
  /** For a video: a still frame of it, uploaded the same way. */
  readonly frameUrl?: string;
}): Promise<BrandAsset> {
  const { writer } = input;
  assertBrandEditor(writer);
  const own = async (url: string) => {
    const found = await input.storage.head(url);
    return found && isOwnBrandPath(found.pathname, writer.organizationId)
      ? found
      : undefined;
  };
  const file = await own(input.url);
  if (!file)
    bad("You can only use images and videos your club uploaded to Duna.");
  const image = ["image/png", "image/jpeg", "image/webp"].includes(
    file.contentType,
  );
  const video = file.contentType === "video/mp4";
  if (!image && !video) bad("Use a PNG, JPG or WebP image, or an MP4 video.");
  if (
    file.size <= 0 ||
    file.size >
      (image
        ? brandLimits.inspirationImageMaxBytes
        : brandLimits.inspirationVideoMaxBytes)
  )
    bad(image ? "Images must be under 15 MB." : "Videos must be under 50 MB.");
  let frameUrl: string | null = null;
  if (video) {
    const frame = input.frameUrl ? await own(input.frameUrl) : undefined;
    if (
      !frame ||
      !["image/png", "image/jpeg", "image/webp"].includes(frame.contentType) ||
      frame.size > brandLimits.inspirationImageMaxBytes
    )
      bad("Duna couldn't read a frame of that video. Try another.");
    frameUrl = frame.url;
  }
  const [existing] = await getDatabase()
    .select({ total: sql<number>`count(*)::int` })
    .from(organizationBrandAssets)
    .where(
      and(
        eq(organizationBrandAssets.organizationId, writer.organizationId),
        inArray(organizationBrandAssets.kind, [
          "inspiration-image",
          "inspiration-video",
        ]),
        isNull(organizationBrandAssets.removedAt),
      ),
    );
  if ((existing?.total ?? 0) >= 12)
    bad("Remove an image or video before adding another.");
  return getTransactionalDatabase().transaction(async (tx) => {
    const [row] = await tx
      .insert(organizationBrandAssets)
      .values({
        organizationId: writer.organizationId,
        kind: image ? "inspiration-image" : "inspiration-video",
        url: file.url,
        contentType: file.contentType,
        bytes: file.size,
        frameUrl,
        uploadedByPersonId: writer.personId,
        createdAt: writer.now,
      })
      .returning();
    await tx
      .insert(auditLog)
      .values(
        brandAudit(
          writer,
          "inspiration.added",
          "organization_brand_asset",
          row!.id,
          "An image or video was added as card background inspiration.",
          { kind: row!.kind, bytes: row!.bytes },
        ),
      );
    return assetOf(row!);
  });
}

export async function removeBrandAsset(input: {
  readonly writer: BrandWriter;
  readonly id: string;
}): Promise<{ readonly removed: boolean }> {
  const { writer } = input;
  assertBrandEditor(writer);
  return getTransactionalDatabase().transaction(async (tx) => {
    const removed = await tx
      .update(organizationBrandAssets)
      .set({ removedAt: writer.now })
      .where(
        and(
          eq(organizationBrandAssets.id, input.id),
          eq(organizationBrandAssets.organizationId, writer.organizationId),
          inArray(organizationBrandAssets.kind, [
            "inspiration-image",
            "inspiration-video",
          ]),
          isNull(organizationBrandAssets.removedAt),
        ),
      )
      .returning({ id: organizationBrandAssets.id });
    if (removed.length) {
      await tx
        .insert(auditLog)
        .values(
          brandAudit(
            writer,
            "inspiration.removed",
            "organization_brand_asset",
            input.id,
            "An inspiration image or video was removed.",
            { id: input.id, removed: true },
          ),
        );
    }
    return { removed: removed.length > 0 };
  });
}

// ------------------------------------------------------------------- reads

/** Published backgrounds for these clubs (what a member's card plays). */
export async function loadPublishedCardBackgrounds(
  organizationIds: readonly string[],
) {
  if (organizationIds.length === 0) return [];
  const rows = await getDatabase()
    .select()
    .from(organizationCardBackgrounds)
    .where(
      and(
        inArray(organizationCardBackgrounds.organizationId, [
          ...organizationIds,
        ]),
        eq(organizationCardBackgrounds.status, "ready"),
        isNotNull(organizationCardBackgrounds.publishedAt),
        isNull(organizationCardBackgrounds.retiredAt),
      ),
    );
  return rows.map((row) => ({
    organizationId: row.organizationId,
    loopUrl: row.loopUrl!,
    loopBytes: row.loopBytes!,
    posterUrl: row.posterUrl!,
    stillUrl: row.stillUrl!,
    contrast: storedCardContrast(row.contrast),
  }));
}

export async function loadCardBackgroundRows(organizationId: string) {
  const rows = await getDatabase()
    .select()
    .from(organizationCardBackgrounds)
    .where(
      and(
        eq(organizationCardBackgrounds.organizationId, organizationId),
        isNull(organizationCardBackgrounds.discardedAt),
      ),
    )
    .orderBy(desc(organizationCardBackgrounds.requestedAt))
    .limit(24);
  const published = rows.find((row) => row.publishedAt && !row.retiredAt);
  const previous = await previousRow(organizationId);
  return {
    results: rows.map(cardBackgroundOf),
    published: published ? cardBackgroundOf(published) : null,
    previous:
      previous && !previous.discardedAt ? cardBackgroundOf(previous) : null,
  };
}
