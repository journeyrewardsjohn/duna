/**
 * Finishes a club's identity after somebody kept what Duna found on its
 * website (docs/product/club-brand.md, "From the club's website"). Keeping a
 * logo, photo or video only notes its address; this job then
 *
 *   1. copies the logo into Duna's storage and draws the club's logo slots,
 *   2. copies the photo and the video and puts them on the club page (the
 *      photo is the still in front of the video), the photo also among the
 *      club's own card inspiration,
 *   3. asks for the club's first membership card background from both.
 *
 * What a person changed since is never touched, and the finished background
 * still waits for a person to publish it.
 *
 * The state is on the kept proposal: applying records what it changed (the
 * theme); finishing replaces that with what was made of it, or with
 * `UNUSABLE` when nothing could be.
 */
import {
  getDatabase,
  organizationCardBackgrounds,
  organizations,
  organizationThemes,
  setupProposals,
} from "@duna/db";
import { log } from "@duna/observability";
import type { ClubLogoSlot } from "@duna/tideline-core";
import { TRPCError } from "@trpc/server";
import { and, asc, eq, inArray, isNotNull, sql } from "drizzle-orm";
import { report } from "@duna/observability";
import { registerInspiration, requestCardBackground } from "./card-backgrounds";
import type { CardMotionStyle } from "./direction";
import { brandLimits } from "./limits";
import { type LogoSlotInput, saveLogoOriginal, saveLogoSet } from "./logo";
import type { BrandWriter } from "./shared";
import { brandPath, type BrandStorage } from "./storage";
import { sniffMedia } from "./sniff";
import {
  drawWebsiteLogo,
  type FetchImage,
  fetchPublicImage,
  readWebsitePhoto,
} from "./website-images";

const WAITING = "organization_theme";
const UNUSABLE = "website_image_unusable";
/** A site that does not answer is asked again for this long. */
const RETRY_MS = 60 * 60_000;
/** Only a fresh import starts a video: older ones are left to the club. */
const FRESH_MS = 24 * 60 * 60_000;

type Proposal = typeof setupProposals.$inferSelect;
type Outcome =
  { readonly type: string; readonly id: string } | "unusable" | "later";

interface Work {
  readonly proposal: Proposal;
  readonly writer: BrandWriter;
  readonly url: string;
  readonly storage: BrandStorage;
  readonly fetchImage: FetchImage;
}

const themeOf = async (organizationId: string) =>
  (
    await getDatabase()
      .select()
      .from(organizationThemes)
      .where(eq(organizationThemes.organizationId, organizationId))
      .limit(1)
  )[0];

async function finishLogo(work: Work): Promise<Outcome> {
  const { writer, storage, url } = work;
  // Somebody saved other logos since: theirs stay.
  if ((await themeOf(writer.organizationId))?.logoUrl !== url)
    return "unusable";
  const found = await work.fetchImage(url, brandLimits.logoMaxBytes);
  if (!found.ok) return found.reason === "gone" ? "unusable" : "later";
  const drawn = await drawWebsiteLogo(found.bytes);
  if (drawn.length === 0) return "unusable";
  const slots: Partial<Record<ClubLogoSlot, LogoSlotInput>> = {};
  const { asset } = await saveLogoOriginal({
    writer,
    storage,
    bytes: found.bytes,
  });
  for (const { slot, backing, master } of drawn)
    slots[slot] = { assetId: asset.id, backing, master };

  // A wordmark has no square mark; the site's icon is one when it is large.
  const { icon } = work.proposal.payload;
  if (drawn[0]!.slot.startsWith("wide") && typeof icon === "string") {
    const file = await work.fetchImage(icon, brandLimits.logoMaxBytes);
    const marks = file.ok ? await drawWebsiteLogo(file.bytes, "square") : [];
    if (file.ok && marks.length) {
      const mark = await saveLogoOriginal({
        writer,
        storage,
        bytes: file.bytes,
      });
      for (const { slot, backing, master } of marks)
        slots[slot] = { assetId: mark.asset.id, backing, master };
    }
  }
  const { version } = await saveLogoSet({ writer, storage, slots });
  return version
    ? { type: "organization_logo_version", id: version.id }
    : "unusable";
}

async function finishPhoto(work: Work): Promise<Outcome> {
  const { writer, storage, url } = work;
  const theme = await themeOf(writer.organizationId);
  if (theme?.heroMediaUrl !== url && theme?.heroPosterUrl !== url)
    return "unusable";
  const found = await work.fetchImage(
    url,
    brandLimits.inspirationImageMaxBytes,
  );
  if (!found.ok) return found.reason === "gone" ? "unusable" : "later";
  const photo = await readWebsitePhoto(found.bytes);
  if (!photo) return "unusable";
  const stored = await storage.put(
    brandPath(
      writer.organizationId,
      "website",
      work.proposal.id,
      "club-page.jpg",
    ),
    photo.bytes,
    photo.contentType,
  );
  await replaceAddress(work, "heroMediaUrl", stored.url);
  await replaceAddress(work, "heroPosterUrl", stored.url);
  const asset = await registerInspiration({ writer, storage, url: stored.url });
  return { type: "organization_brand_asset", id: asset.id };
}

/** Only where the address still stands: a person may have changed it. */
async function replaceAddress(
  { writer, url }: Work,
  field: "heroMediaUrl" | "heroPosterUrl",
  stored: string,
): Promise<void> {
  await getDatabase()
    .update(organizationThemes)
    .set({ [field]: stored, updatedAt: writer.now })
    .where(
      and(
        eq(organizationThemes.organizationId, writer.organizationId),
        eq(organizationThemes[field], url),
      ),
    );
}

async function finishVideo(work: Work): Promise<Outcome> {
  const { writer, storage, url } = work;
  if ((await themeOf(writer.organizationId))?.heroMediaUrl !== url)
    return "unusable";
  const found = await work.fetchImage(
    url,
    brandLimits.inspirationVideoMaxBytes,
  );
  if (!found.ok) return found.reason === "gone" ? "unusable" : "later";
  if (sniffMedia(found.bytes)?.kind !== "video") return "unusable";
  const stored = await storage.put(
    brandPath(
      writer.organizationId,
      "website",
      work.proposal.id,
      "club-page.mp4",
    ),
    found.bytes,
    "video/mp4",
  );
  await replaceAddress(work, "heroMediaUrl", stored.url);
  return { type: "organization_theme_video", id: writer.organizationId };
}

/** An address Duna could not use must not stay as a broken picture. */
async function dropAddress({ proposal, writer, url }: Work): Promise<void> {
  const own = eq(organizationThemes.organizationId, writer.organizationId);
  if (proposal.fieldKey === "identity.video") {
    // The still in front of the video takes its place.
    await getDatabase()
      .update(organizationThemes)
      .set({
        heroMediaType: sql`CASE WHEN ${organizationThemes.heroPosterUrl} IS NULL THEN NULL ELSE 'image' END`,
        heroMediaUrl: sql`${organizationThemes.heroPosterUrl}`,
        heroPosterUrl: null,
        updatedAt: writer.now,
      })
      .where(and(own, eq(organizationThemes.heroMediaUrl, url)));
    return;
  }
  if (proposal.fieldKey === "identity.photo") {
    await getDatabase()
      .update(organizationThemes)
      .set({ heroPosterUrl: null, updatedAt: writer.now })
      .where(and(own, eq(organizationThemes.heroPosterUrl, url)));
  }
  const logo = proposal.fieldKey === "identity.logo";
  const column = logo
    ? organizationThemes.logoUrl
    : organizationThemes.heroMediaUrl;
  await getDatabase()
    .update(organizationThemes)
    .set({
      ...(logo
        ? { logoUrl: null }
        : { heroMediaType: null, heroMediaUrl: null }),
      updatedAt: writer.now,
    })
    .where(and(own, eq(column, url)));
}

async function askForCard(
  writer: BrandWriter,
  providerKey: string,
): Promise<boolean> {
  const database = getDatabase();
  const [earlier] = await database
    .select({ id: organizationCardBackgrounds.id })
    .from(organizationCardBackgrounds)
    .where(
      eq(organizationCardBackgrounds.organizationId, writer.organizationId),
    )
    .limit(1);
  if (earlier) return false;
  const [club] = await database
    .select({ types: organizations.volleyballTypes })
    .from(organizations)
    .where(eq(organizations.id, writer.organizationId))
    .limit(1);
  const photos = await database
    .select({ id: setupProposals.appliedEntityId })
    .from(setupProposals)
    .where(
      and(
        eq(setupProposals.organizationId, writer.organizationId),
        eq(setupProposals.appliedEntityType, "organization_brand_asset"),
      ),
    )
    .limit(1);
  if (photos.length === 0 && !(await themeOf(writer.organizationId))?.logoSet)
    return false;
  const motionStyle: CardMotionStyle = club?.types.includes("beach")
    ? "water-light"
    : "abstract-colour";
  try {
    await requestCardBackground({
      writer,
      providerKey,
      motionStyle,
      inspirationAssetIds: photos.flatMap((photo) => photo.id ?? []),
    });
    return true;
  } catch (error) {
    // Somebody at the club asked first, or used up the month.
    if (error instanceof TRPCError) return false;
    throw error;
  }
}

const FINISH: Readonly<Record<string, (work: Work) => Promise<Outcome>>> = {
  "identity.logo": finishLogo,
  "identity.photo": finishPhoto,
  "identity.video": finishVideo,
};

/** One run of the job, for every club with something waiting. */
export async function finishWebsiteIdentities(input: {
  readonly storage: BrandStorage;
  readonly now: Date;
  /** Absent: the video service is not set up, or switched off. */
  readonly cardProviderKey?: string;
  /** The club's switch for card backgrounds. */
  readonly cardsOn?: (organizationId: string) => Promise<boolean>;
  readonly fetchImage?: FetchImage;
  readonly limit?: number;
}): Promise<{ readonly finished: number; readonly cards: number }> {
  const { now, storage } = input;
  const waiting = await getDatabase()
    .select()
    .from(setupProposals)
    .where(
      and(
        eq(setupProposals.decision, "applied"),
        inArray(setupProposals.fieldKey, Object.keys(FINISH)),
        eq(setupProposals.appliedEntityType, WAITING),
        isNotNull(setupProposals.decidedByPersonId),
      ),
    )
    .orderBy(asc(setupProposals.appliedAt), asc(setupProposals.id))
    .limit(input.limit ?? 10);

  let finished = 0;
  const cards = new Map<string, BrandWriter>();
  const unfinished = new Set<string>();
  for (const proposal of waiting) {
    const { organizationId } = proposal;
    const writer: BrandWriter = {
      personId: proposal.decidedByPersonId!,
      // Setup checked who kept it; this only carries their decision out.
      roles: ["owner"],
      organizationId,
      requestId: `website-identity:${proposal.id}`,
      now,
    };
    const age = now.getTime() - proposal.appliedAt!.getTime();
    const kept = (
      proposal.editedPayload ? proposal.editedPayload : proposal.payload
    ).url;
    const work: Work = {
      proposal,
      writer,
      url: String(kept),
      storage,
      fetchImage: input.fetchImage ?? fetchPublicImage,
    };
    let outcome: Outcome;
    try {
      outcome = await FINISH[proposal.fieldKey]!(work);
    } catch (error) {
      if (error instanceof TRPCError) {
        outcome = "unusable";
      } else {
        report(error, {
          event: "brand.website_identity.failed",
          tags: { proposalId: proposal.id },
        });
        outcome = "later";
      }
    }
    if (outcome === "later" && age < RETRY_MS) {
      unfinished.add(organizationId);
      continue;
    }
    const made = typeof outcome === "string" ? undefined : outcome;
    if (!made) await dropAddress(work);
    await getDatabase()
      .update(setupProposals)
      .set({
        appliedEntityType: made?.type ?? UNUSABLE,
        appliedEntityId: made?.id ?? null,
        updatedAt: now,
      })
      .where(eq(setupProposals.id, proposal.id));
    log.info("brand.website_identity.finished", {
      organizationId,
      field: proposal.fieldKey,
      used: Boolean(made),
    });
    finished += 1;
    if (age < FRESH_MS) cards.set(organizationId, writer);
  }

  let asked = 0;
  if (input.cardProviderKey) {
    for (const [organizationId, writer] of cards) {
      if (unfinished.has(organizationId)) continue;
      if (input.cardsOn && !(await input.cardsOn(organizationId))) continue;
      if (await askForCard(writer, input.cardProviderKey)) asked += 1;
    }
  }
  return { finished, cards: asked };
}
