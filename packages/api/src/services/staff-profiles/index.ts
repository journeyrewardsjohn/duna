/**
 * Staff profiles (STAFF-PROFILE): a team member's photo, their playing and
 * coaching gallery, and the Duna player profile they connected.
 *
 * Who may do what, checked here on every call (never only in a screen):
 * - see a member's profile: anyone on the team (`members:read`);
 * - change a member's photo and gallery: the member themselves, or an owner
 *   or manager (`members:write`);
 * - connect a player profile: ONLY the member themselves. When the signed-in
 *   account is the player, it links at once; otherwise Duna makes a one-time
 *   link that only the other account, signed in, can confirm. Nobody can
 *   attach someone else's player account;
 * - unlink: the member, or an owner or manager.
 *
 * Every file must already be in Duna's own storage under
 * `staff/<organization>/<staff profile>/`, so media never crosses clubs.
 * Every gallery item (and the photo) is also a row of the club media library
 * (`organization_brand_assets`, kind `library-image` / `library-video`),
 * tagged with the member. Removing an item from the gallery never touches
 * the library row or the file, so a page already using it keeps working.
 *
 * Juniors: a junior's player profile is never connected or shown, and an
 * item marked as showing juniors is never put on a public page.
 */
import { createHash, randomBytes } from "node:crypto";
import { agedDisplay } from "@duna/rating";
import {
  auditLog,
  getDatabase,
  getTransactionalDatabase,
  organizationBrandAssets,
  organizationStaffMedia,
  organizationStaffPlayerLinks,
  organizationStaffProfiles,
  organizations,
  people,
  playerPublicProfiles,
  ratings,
} from "@duna/db";
import { TRPCError } from "@trpc/server";
import { and, asc, desc, eq, inArray, isNull } from "drizzle-orm";
import { currentAgeBand } from "../../age-band";
import { stableHash } from "../../canonical";
import type {
  ClubMediaLibrary,
  PublicCoachShowcase,
  StaffLinkInvitation,
  StaffLinkedPlayer,
  StaffMediaKind,
  StaffPlayerLink,
  StaffProfileMediaItem,
  StaffProfileShowcase,
  StaffStartPlayerLinkResult,
} from "../../contracts/staff-profiles";
import { canonicalPublicWebUrl } from "../../public-web-url";

export const STAFF_GALLERY_LIMIT = 40;
export const STAFF_LINK_DAYS = 7;
export const STAFF_IMAGE_MAX_BYTES = 15_000_000;
export const STAFF_VIDEO_MAX_BYTES = 100_000_000;

/** Who is asking, from the signed-in context (never from input). */
export interface StaffProfileViewer {
  readonly personId: string;
  readonly scopes: readonly string[];
  readonly organizationId: string;
  readonly requestId: string;
  readonly ipAddress?: string;
  readonly now: Date;
}

const extensions: Readonly<Record<string, string>> = {
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
  "image/avif": "avif",
  "video/mp4": "mp4",
  "video/quicktime": "mov",
  "video/webm": "webm",
};

const UUID =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

function refuse(
  code: "BAD_REQUEST" | "FORBIDDEN" | "NOT_FOUND" | "CONFLICT",
  message: string,
): never {
  throw new TRPCError({ code, message });
}

export function canManageTeam(scopes: readonly string[]): boolean {
  return scopes.includes("*") || scopes.includes("members:write");
}

/** The staff media path for one file: `staff/<org>/<profile>/<uuid>.<ext>`. */
export function staffMediaPath(
  organizationId: string,
  staffProfileId: string,
  contentType: string,
  identifier: string = crypto.randomUUID(),
): string {
  const extension = extensions[contentType];
  if (
    !extension ||
    !UUID.test(organizationId) ||
    !UUID.test(staffProfileId) ||
    !UUID.test(identifier)
  ) {
    throw new Error("Duna could not create a safe staff media path.");
  }
  return `staff/${organizationId}/${staffProfileId}/${identifier}.${extension}`;
}

/**
 * Duna's own public file store (and the in-memory one the tests use). When
 * the runtime holds the store's write token, only that store's host counts,
 * so a file in some other store can never be registered.
 */
function isOwnStorageHost(hostname: string): boolean {
  if (process.env.NODE_ENV === "test" && hostname === "storage.duna.test") {
    return true;
  }
  const suffix = ".public.blob.vercel-storage.com";
  if (!hostname.endsWith(suffix)) return false;
  const store = /^vercel_blob_rw_([a-z0-9]+)_/i.exec(
    process.env.BLOB_READ_WRITE_TOKEN?.trim() ?? "",
  )?.[1];
  return !store || hostname === `${store.toLowerCase()}${suffix}`;
}

export interface StaffMediaFile {
  readonly url: string;
  readonly contentType: string;
  readonly bytes: number;
  readonly width?: number;
  readonly height?: number;
}

/**
 * A file is acceptable only when it sits in Duna's own storage under this
 * club's and this member's folder, with an extension that matches its type.
 */
export function checkStaffMediaFile(
  file: StaffMediaFile,
  organizationId: string,
  staffProfileId: string,
  options: { readonly allowVideo: boolean },
): "image" | "video" {
  const extension = extensions[file.contentType];
  if (!extension) {
    refuse(
      "BAD_REQUEST",
      "Use a JPEG, PNG, WebP, AVIF, MP4, MOV or WebM file.",
    );
  }
  const mediaType = file.contentType.startsWith("video/") ? "video" : "image";
  if (mediaType === "video" && !options.allowVideo) {
    refuse("BAD_REQUEST", "A profile photo must be an image.");
  }
  const limit =
    mediaType === "video" ? STAFF_VIDEO_MAX_BYTES : STAFF_IMAGE_MAX_BYTES;
  if (file.bytes > limit) {
    refuse(
      "BAD_REQUEST",
      mediaType === "video"
        ? "Clips must be smaller than 100 MB."
        : "Images must be smaller than 15 MB.",
    );
  }
  let url: URL;
  try {
    url = new URL(file.url);
  } catch {
    refuse("BAD_REQUEST", "That file address isn't valid.");
  }
  const path = new RegExp(
    `^/staff/${organizationId}/${staffProfileId}/[0-9a-f-]{36}\\.${extension}$`,
    "i",
  );
  if (
    url.protocol !== "https:" ||
    !isOwnStorageHost(url.hostname) ||
    !path.test(url.pathname) ||
    url.search ||
    url.hash
  ) {
    refuse(
      "FORBIDDEN",
      "Media must be uploaded to this team member at this club. Nothing was changed.",
    );
  }
  return mediaType;
}

function isJunior(
  person: {
    readonly isMinor: boolean;
    readonly birthDate: string | null;
    readonly ageBand: string | null;
  },
  now: Date,
): boolean {
  if (person.isMinor) return true;
  const band = currentAgeBand(person, now);
  return band === "under-13" || band === "teen";
}

export function hashLinkToken(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}

/* ------------------------------------------------------------------ reads */

interface StaffRow {
  readonly id: string;
  readonly organizationId: string;
  readonly personId: string;
  readonly displayName: string;
  readonly handle: string;
  readonly isMinor: boolean;
  readonly birthDate: string | null;
  readonly ageBand: string | null;
}

async function findStaff(
  organizationId: string,
  personId: string,
): Promise<StaffRow> {
  const [row] = await getDatabase()
    .select({
      id: organizationStaffProfiles.id,
      organizationId: organizationStaffProfiles.organizationId,
      personId: organizationStaffProfiles.personId,
      displayName: people.displayName,
      handle: people.handle,
      isMinor: people.isMinor,
      birthDate: people.birthDate,
      ageBand: people.ageBand,
    })
    .from(organizationStaffProfiles)
    .innerJoin(people, eq(people.id, organizationStaffProfiles.personId))
    .where(
      and(
        eq(organizationStaffProfiles.organizationId, organizationId),
        eq(organizationStaffProfiles.personId, personId),
      ),
    )
    .limit(1);
  if (!row) refuse("NOT_FOUND", "That team member wasn't found at this club.");
  return row;
}

function assertCanEdit(viewer: StaffProfileViewer, staff: StaffRow): void {
  if (viewer.personId === staff.personId) return;
  if (canManageTeam(viewer.scopes)) return;
  refuse(
    "FORBIDDEN",
    "Only this team member, a manager or the owner can change this profile. Nothing was changed.",
  );
}

type MediaRow = {
  readonly media: typeof organizationStaffMedia.$inferSelect;
  readonly asset: typeof organizationBrandAssets.$inferSelect;
};

async function activeMedia(
  organizationId: string,
  staffProfileId: string,
): Promise<MediaRow[]> {
  return getDatabase()
    .select({ media: organizationStaffMedia, asset: organizationBrandAssets })
    .from(organizationStaffMedia)
    .innerJoin(
      organizationBrandAssets,
      eq(organizationBrandAssets.id, organizationStaffMedia.libraryAssetId),
    )
    .where(
      and(
        eq(organizationStaffMedia.organizationId, organizationId),
        eq(organizationStaffMedia.staffProfileId, staffProfileId),
        isNull(organizationStaffMedia.removedAt),
      ),
    )
    .orderBy(
      asc(organizationStaffMedia.sortOrder),
      asc(organizationStaffMedia.createdAt),
    );
}

function itemOf(row: MediaRow): StaffProfileMediaItem {
  return {
    id: row.media.id,
    libraryAssetId: row.asset.id,
    url: row.asset.url,
    mediaType: row.asset.kind === "library-video" ? "video" : "image",
    kind: row.media.kind as StaffMediaKind,
    caption: row.media.caption,
    altText: row.media.altText,
    showOnProfile: row.media.showOnProfile,
    showsMinors: row.media.showsMinors,
    createdAt: row.media.createdAt.toISOString(),
  };
}

/** The public facts of a player, or undefined for a junior. */
async function linkedPlayerCard(
  playerPersonId: string,
  now: Date,
  options: { readonly publicOnly: boolean },
): Promise<StaffLinkedPlayer | undefined> {
  const database = getDatabase();
  const [person] = await database
    .select({
      id: people.id,
      displayName: people.displayName,
      handle: people.handle,
      avatarUrl: people.avatarUrl,
      isMinor: people.isMinor,
      birthDate: people.birthDate,
      ageBand: people.ageBand,
      profileVisibility: people.profileVisibility,
    })
    .from(people)
    .where(eq(people.id, playerPersonId))
    .limit(1);
  if (!person || isJunior(person, now)) return undefined;
  const isPublic = person.profileVisibility === "public";
  if (options.publicOnly && !isPublic) return undefined;
  const rows = await database
    .select({
      discipline: ratings.discipline,
      display: ratings.display,
      confidence: ratings.confidence,
      ratedMatches: ratings.ratedMatches,
      lastResultAt: ratings.lastResultAt,
    })
    .from(ratings)
    .where(eq(ratings.personId, playerPersonId))
    .orderBy(desc(ratings.ratedMatches));
  const best =
    rows.find((row) => row.discipline === "beach-2s" && row.ratedMatches > 0) ??
    rows.find((row) => row.ratedMatches > 0);
  return {
    personId: person.id,
    displayName: person.displayName,
    handle: person.handle,
    avatarUrl: person.avatarUrl,
    rating: best
      ? {
          display: agedDisplay(best.display, best.lastResultAt, now),
          confidence: best.confidence,
          ratedMatches: best.ratedMatches,
        }
      : null,
    profileUrl: isPublic
      ? canonicalPublicWebUrl(`/players/${encodeURIComponent(person.handle)}`)
      : null,
  };
}

async function hasPlayedOnDuna(personId: string): Promise<boolean> {
  const database = getDatabase();
  const [rating] = await database
    .select({ personId: ratings.personId })
    .from(ratings)
    .where(eq(ratings.personId, personId))
    .limit(1);
  if (rating) return true;
  const [profile] = await database
    .select({ personId: playerPublicProfiles.personId })
    .from(playerPublicProfiles)
    .where(eq(playerPublicProfiles.personId, personId))
    .limit(1);
  return Boolean(profile);
}

async function playerLinkOf(
  staff: StaffRow,
  now: Date,
): Promise<StaffPlayerLink> {
  const [link] = await getDatabase()
    .select()
    .from(organizationStaffPlayerLinks)
    .where(eq(organizationStaffPlayerLinks.staffProfileId, staff.id))
    .limit(1);
  if (!link) return { state: "none" };
  if (link.status === "pending") {
    if (!link.expiresAt || link.expiresAt <= now) return { state: "none" };
    return { state: "pending", expiresAt: link.expiresAt.toISOString() };
  }
  if (!link.playerPersonId || isJunior(staff, now)) return { state: "none" };
  const player = await linkedPlayerCard(link.playerPersonId, now, {
    publicOnly: false,
  });
  if (!player) return { state: "none" };
  return {
    state: "linked",
    method: link.method === "confirmed" ? "confirmed" : "same-person",
    linkedAt: (link.linkedAt ?? link.updatedAt).toISOString(),
    player,
  };
}

export async function loadStaffShowcase(
  viewer: StaffProfileViewer,
  personId: string,
): Promise<StaffProfileShowcase> {
  const staff = await findStaff(viewer.organizationId, personId);
  const isSelf = viewer.personId === staff.personId;
  const manager = canManageTeam(viewer.scopes);
  const [rows, playerLink, selfHasPlayerProfile] = await Promise.all([
    activeMedia(staff.organizationId, staff.id),
    playerLinkOf(staff, viewer.now),
    isSelf ? hasPlayedOnDuna(staff.personId) : Promise.resolve(false),
  ]);
  const portrait = rows.find((row) => row.media.kind === "portrait");
  return {
    organizationId: staff.organizationId,
    staffProfileId: staff.id,
    personId: staff.personId,
    isSelf,
    canEdit: isSelf || manager,
    canUnlink: isSelf || manager,
    isMinor: isJunior(staff, viewer.now),
    portrait: portrait
      ? {
          id: portrait.media.id,
          url: portrait.asset.url,
          altText: portrait.media.altText,
          updatedAt: portrait.media.createdAt.toISOString(),
        }
      : null,
    gallery: rows.filter((row) => row.media.kind !== "portrait").map(itemOf),
    playerLink,
    selfHasPlayerProfile,
    galleryLimit: STAFF_GALLERY_LIMIT,
  };
}

/** Where an upload for this member may go: checked before a token is made. */
export async function staffUploadContext(
  viewer: StaffProfileViewer,
  personId: string,
): Promise<{ organizationId: string; staffProfileId: string }> {
  const staff = await findStaff(viewer.organizationId, personId);
  assertCanEdit(viewer, staff);
  return { organizationId: staff.organizationId, staffProfileId: staff.id };
}

/* ----------------------------------------------------------------- writes */

type AuditInsert = typeof auditLog.$inferInsert;

function audit(
  viewer: StaffProfileViewer,
  action: string,
  entityType: string,
  entityId: string,
  reason: string,
  after: unknown,
): AuditInsert {
  return {
    organizationId: viewer.organizationId,
    actorPersonId: viewer.personId,
    actorType: "person",
    action: `staff-profile.${action}`,
    entityType,
    entityId,
    afterHash: stableHash(after),
    reason,
    traceId: viewer.requestId,
    ipAddress: viewer.ipAddress,
    createdAt: viewer.now,
  };
}

function libraryRow(
  viewer: StaffProfileViewer,
  staff: StaffRow,
  file: StaffMediaFile,
  mediaType: "image" | "video",
  details: {
    readonly caption?: string | null;
    readonly altText?: string | null;
    readonly showsMinors: boolean;
  },
): typeof organizationBrandAssets.$inferInsert {
  return {
    id: crypto.randomUUID(),
    organizationId: staff.organizationId,
    kind: mediaType === "video" ? "library-video" : "library-image",
    url: file.url,
    contentType: file.contentType,
    bytes: file.bytes,
    width: file.width ?? null,
    height: file.height ?? null,
    uploadedByPersonId: viewer.personId,
    subjectStaffProfileId: staff.id,
    caption: details.caption || null,
    altText: details.altText || null,
    showsMinors: details.showsMinors,
    createdAt: viewer.now,
  };
}

export async function setStaffPortrait(
  viewer: StaffProfileViewer,
  input: StaffMediaFile & {
    readonly personId: string;
    readonly altText?: string;
  },
): Promise<{ readonly id: string; readonly url: string }> {
  const staff = await findStaff(viewer.organizationId, input.personId);
  assertCanEdit(viewer, staff);
  checkStaffMediaFile(input, staff.organizationId, staff.id, {
    allowVideo: false,
  });
  const altText = input.altText || `${staff.displayName}`;
  const asset = libraryRow(viewer, staff, input, "image", {
    caption: `${staff.displayName}, profile photo`,
    altText,
    showsMinors: false,
  });
  const id = crypto.randomUUID();
  await getTransactionalDatabase().transaction(async (tx) => {
    await tx
      .update(organizationStaffMedia)
      .set({ removedAt: viewer.now, updatedAt: viewer.now })
      .where(
        and(
          eq(organizationStaffMedia.staffProfileId, staff.id),
          eq(organizationStaffMedia.kind, "portrait"),
          isNull(organizationStaffMedia.removedAt),
        ),
      );
    await tx.insert(organizationBrandAssets).values(asset);
    await tx.insert(organizationStaffMedia).values({
      id,
      organizationId: staff.organizationId,
      staffProfileId: staff.id,
      libraryAssetId: asset.id!,
      kind: "portrait",
      caption: null,
      altText,
      sortOrder: 0,
      showOnProfile: true,
      showsMinors: false,
      createdByPersonId: viewer.personId,
      createdAt: viewer.now,
      updatedAt: viewer.now,
    });
    await tx
      .insert(auditLog)
      .values(
        audit(
          viewer,
          "portrait.set",
          "organization_staff_media",
          id,
          "A team member's profile photo was changed.",
          { staffProfileId: staff.id, libraryAssetId: asset.id },
        ),
      );
  });
  return { id, url: input.url };
}

export async function removeStaffPortrait(
  viewer: StaffProfileViewer,
  personId: string,
): Promise<{ readonly removed: boolean }> {
  const staff = await findStaff(viewer.organizationId, personId);
  assertCanEdit(viewer, staff);
  const removed = await getTransactionalDatabase().transaction(async (tx) => {
    const rows = await tx
      .update(organizationStaffMedia)
      .set({ removedAt: viewer.now, updatedAt: viewer.now })
      .where(
        and(
          eq(organizationStaffMedia.staffProfileId, staff.id),
          eq(organizationStaffMedia.kind, "portrait"),
          isNull(organizationStaffMedia.removedAt),
        ),
      )
      .returning({ id: organizationStaffMedia.id });
    for (const row of rows) {
      await tx
        .insert(auditLog)
        .values(
          audit(
            viewer,
            "portrait.removed",
            "organization_staff_media",
            row.id,
            "A team member's profile photo was removed (it stays in the club media library).",
            { staffProfileId: staff.id },
          ),
        );
    }
    return rows.length > 0;
  });
  return { removed };
}

export async function addStaffMedia(
  viewer: StaffProfileViewer,
  input: StaffMediaFile & {
    readonly personId: string;
    readonly kind: StaffMediaKind;
    readonly caption?: string;
    readonly altText?: string;
    readonly showOnProfile: boolean;
    readonly showsMinors: boolean;
  },
): Promise<StaffProfileMediaItem> {
  const staff = await findStaff(viewer.organizationId, input.personId);
  assertCanEdit(viewer, staff);
  const mediaType = checkStaffMediaFile(input, staff.organizationId, staff.id, {
    allowVideo: true,
  });
  const existing = await activeMedia(staff.organizationId, staff.id);
  const same = existing.find(
    (row) => row.asset.url === input.url && row.media.kind !== "portrait",
  );
  if (same) return itemOf(same);
  const gallery = existing.filter((row) => row.media.kind !== "portrait");
  if (gallery.length >= STAFF_GALLERY_LIMIT) {
    refuse(
      "CONFLICT",
      `A gallery holds up to ${STAFF_GALLERY_LIMIT} items. Remove one first.`,
    );
  }
  const showsMinors = input.showsMinors;
  // A junior on the team, or juniors in the picture: never public.
  const showOnProfile =
    input.showOnProfile && !showsMinors && !isJunior(staff, viewer.now);
  const asset = libraryRow(viewer, staff, input, mediaType, {
    caption: input.caption,
    altText: input.altText,
    showsMinors,
  });
  const row = {
    id: crypto.randomUUID(),
    organizationId: staff.organizationId,
    staffProfileId: staff.id,
    libraryAssetId: asset.id!,
    kind: input.kind,
    caption: input.caption || null,
    altText: input.altText || null,
    sortOrder:
      gallery.reduce((max, item) => Math.max(max, item.media.sortOrder), -1) +
      1,
    showOnProfile,
    showsMinors,
    createdByPersonId: viewer.personId,
    createdAt: viewer.now,
    updatedAt: viewer.now,
    removedAt: null,
  };
  await getTransactionalDatabase().transaction(async (tx) => {
    await tx.insert(organizationBrandAssets).values(asset);
    await tx.insert(organizationStaffMedia).values(row);
    await tx.insert(auditLog).values(
      audit(
        viewer,
        "media.added",
        "organization_staff_media",
        row.id,
        "Media was added to a team member's gallery and the club media library.",
        {
          staffProfileId: staff.id,
          libraryAssetId: asset.id,
          kind: input.kind,
          mediaType,
          showOnProfile,
          showsMinors,
        },
      ),
    );
  });
  return itemOf({
    media: row as typeof organizationStaffMedia.$inferSelect,
    asset: asset as typeof organizationBrandAssets.$inferSelect,
  });
}

async function findItem(staff: StaffRow, mediaId: string): Promise<MediaRow> {
  const rows = await activeMedia(staff.organizationId, staff.id);
  const found = rows.find(
    (row) => row.media.id === mediaId && row.media.kind !== "portrait",
  );
  if (!found) refuse("NOT_FOUND", "That item isn't in this gallery any more.");
  return found;
}

export async function updateStaffMedia(
  viewer: StaffProfileViewer,
  input: {
    readonly personId: string;
    readonly mediaId: string;
    readonly kind?: StaffMediaKind;
    readonly caption?: string | null;
    readonly altText?: string | null;
    readonly showOnProfile?: boolean;
    readonly showsMinors?: boolean;
  },
): Promise<StaffProfileMediaItem> {
  const staff = await findStaff(viewer.organizationId, input.personId);
  assertCanEdit(viewer, staff);
  const found = await findItem(staff, input.mediaId);
  const showsMinors = input.showsMinors ?? found.media.showsMinors;
  const wantsPublic = input.showOnProfile ?? found.media.showOnProfile;
  if (input.showOnProfile && showsMinors) {
    refuse(
      "BAD_REQUEST",
      "Photos with juniors in them stay off public pages. Nothing was changed.",
    );
  }
  if (input.showOnProfile && isJunior(staff, viewer.now)) {
    refuse(
      "BAD_REQUEST",
      "A junior team member's media stays off public pages. Nothing was changed.",
    );
  }
  const media = {
    kind: input.kind ?? (found.media.kind as StaffMediaKind),
    caption:
      input.caption === undefined ? found.media.caption : input.caption || null,
    altText:
      input.altText === undefined ? found.media.altText : input.altText || null,
    showOnProfile: wantsPublic && !showsMinors,
    showsMinors,
    updatedAt: viewer.now,
  };
  await getTransactionalDatabase().transaction(async (tx) => {
    await tx
      .update(organizationStaffMedia)
      .set(media)
      .where(eq(organizationStaffMedia.id, found.media.id));
    // The library keeps the same words and the juniors flag, so a site
    // reusing it knows what it shows.
    await tx
      .update(organizationBrandAssets)
      .set({
        caption: media.caption,
        altText: media.altText,
        showsMinors: media.showsMinors,
      })
      .where(eq(organizationBrandAssets.id, found.asset.id));
    await tx.insert(auditLog).values(
      audit(
        viewer,
        "media.updated",
        "organization_staff_media",
        found.media.id,
        "A gallery item was changed.",
        {
          kind: media.kind,
          showOnProfile: media.showOnProfile,
          showsMinors: media.showsMinors,
        },
      ),
    );
  });
  return itemOf({
    media: { ...found.media, ...media },
    asset: {
      ...found.asset,
      caption: media.caption,
      altText: media.altText,
      showsMinors: media.showsMinors,
    },
  });
}

export async function reorderStaffMedia(
  viewer: StaffProfileViewer,
  input: { readonly personId: string; readonly order: readonly string[] },
): Promise<{ readonly order: readonly string[] }> {
  const staff = await findStaff(viewer.organizationId, input.personId);
  assertCanEdit(viewer, staff);
  const gallery = (await activeMedia(staff.organizationId, staff.id)).filter(
    (row) => row.media.kind !== "portrait",
  );
  const ids = new Set(gallery.map((row) => row.media.id));
  if (
    input.order.length !== ids.size ||
    new Set(input.order).size !== input.order.length ||
    input.order.some((id) => !ids.has(id))
  ) {
    refuse(
      "CONFLICT",
      "The gallery changed while you were arranging it. Reload and try again.",
    );
  }
  await getTransactionalDatabase().transaction(async (tx) => {
    for (const [index, id] of input.order.entries()) {
      await tx
        .update(organizationStaffMedia)
        .set({ sortOrder: index, updatedAt: viewer.now })
        .where(
          and(
            eq(organizationStaffMedia.id, id),
            eq(organizationStaffMedia.staffProfileId, staff.id),
          ),
        );
    }
    await tx
      .insert(auditLog)
      .values(
        audit(
          viewer,
          "media.reordered",
          "organization_staff_profile",
          staff.id,
          "A team member's gallery was put in a new order.",
          { order: input.order },
        ),
      );
  });
  return { order: input.order };
}

export async function removeStaffMedia(
  viewer: StaffProfileViewer,
  input: { readonly personId: string; readonly mediaId: string },
): Promise<{ readonly removed: true }> {
  const staff = await findStaff(viewer.organizationId, input.personId);
  assertCanEdit(viewer, staff);
  const found = await findItem(staff, input.mediaId);
  await getTransactionalDatabase().transaction(async (tx) => {
    // The gallery item only: the library row and the file stay.
    await tx
      .update(organizationStaffMedia)
      .set({ removedAt: viewer.now, updatedAt: viewer.now })
      .where(eq(organizationStaffMedia.id, found.media.id));
    await tx
      .insert(auditLog)
      .values(
        audit(
          viewer,
          "media.removed",
          "organization_staff_media",
          found.media.id,
          "A gallery item was removed (it stays in the club media library).",
          { libraryAssetId: found.asset.id },
        ),
      );
  });
  return { removed: true };
}

/** Restores an item removed by mistake (the toast's Undo). */
export async function restoreStaffMedia(
  viewer: StaffProfileViewer,
  input: { readonly personId: string; readonly mediaId: string },
): Promise<{ readonly restored: boolean }> {
  const staff = await findStaff(viewer.organizationId, input.personId);
  assertCanEdit(viewer, staff);
  const rows = await getDatabase()
    .update(organizationStaffMedia)
    .set({ removedAt: null, updatedAt: viewer.now })
    .where(
      and(
        eq(organizationStaffMedia.id, input.mediaId),
        eq(organizationStaffMedia.staffProfileId, staff.id),
        inArray(organizationStaffMedia.kind, ["playing", "coaching", "other"]),
      ),
    )
    .returning({ id: organizationStaffMedia.id });
  return { restored: rows.length > 0 };
}

/* ------------------------------------------------------------ player link */

export async function startStaffPlayerLink(
  viewer: StaffProfileViewer,
  input: { readonly personId: string; readonly account: "same" | "other" },
): Promise<StaffStartPlayerLinkResult> {
  const staff = await findStaff(viewer.organizationId, input.personId);
  if (viewer.personId !== staff.personId) {
    refuse(
      "FORBIDDEN",
      "Only the team member can connect their own player profile. Nothing was changed.",
    );
  }
  if (isJunior(staff, viewer.now)) {
    refuse(
      "FORBIDDEN",
      "Player profiles of juniors aren't shown on a staff profile.",
    );
  }
  const database = getTransactionalDatabase();
  if (input.account === "same") {
    await database.transaction(async (tx) => {
      await tx
        .delete(organizationStaffPlayerLinks)
        .where(eq(organizationStaffPlayerLinks.staffProfileId, staff.id));
      await tx.insert(organizationStaffPlayerLinks).values({
        organizationId: staff.organizationId,
        staffProfileId: staff.id,
        playerPersonId: staff.personId,
        status: "linked",
        method: "same-person",
        requestedByPersonId: viewer.personId,
        linkedAt: viewer.now,
        createdAt: viewer.now,
        updatedAt: viewer.now,
      });
      await tx
        .insert(auditLog)
        .values(
          audit(
            viewer,
            "player.linked",
            "organization_staff_profile",
            staff.id,
            "A team member showed their own player profile on their staff profile.",
            { method: "same-person" },
          ),
        );
    });
    return { state: "linked" };
  }
  const token = randomBytes(32).toString("base64url");
  const expiresAt = new Date(
    viewer.now.getTime() + STAFF_LINK_DAYS * 86_400_000,
  );
  await database.transaction(async (tx) => {
    await tx
      .delete(organizationStaffPlayerLinks)
      .where(eq(organizationStaffPlayerLinks.staffProfileId, staff.id));
    await tx.insert(organizationStaffPlayerLinks).values({
      organizationId: staff.organizationId,
      staffProfileId: staff.id,
      playerPersonId: null,
      status: "pending",
      tokenHash: hashLinkToken(token),
      expiresAt,
      requestedByPersonId: viewer.personId,
      createdAt: viewer.now,
      updatedAt: viewer.now,
    });
    await tx
      .insert(auditLog)
      .values(
        audit(
          viewer,
          "player.link_requested",
          "organization_staff_profile",
          staff.id,
          "A team member asked to connect another Duna account's player profile.",
          { expiresAt: expiresAt.toISOString() },
        ),
      );
  });
  return {
    state: "pending",
    confirmUrl: canonicalPublicWebUrl(`/app/coach-link/${token}`),
    expiresAt: expiresAt.toISOString(),
  };
}

export async function unlinkStaffPlayer(
  viewer: StaffProfileViewer,
  personId: string,
): Promise<{ readonly unlinked: boolean }> {
  const staff = await findStaff(viewer.organizationId, personId);
  if (viewer.personId !== staff.personId && !canManageTeam(viewer.scopes)) {
    refuse(
      "FORBIDDEN",
      "Only this team member, a manager or the owner can unlink it. Nothing was changed.",
    );
  }
  const unlinked = await getTransactionalDatabase().transaction(async (tx) => {
    const rows = await tx
      .delete(organizationStaffPlayerLinks)
      .where(eq(organizationStaffPlayerLinks.staffProfileId, staff.id))
      .returning({ id: organizationStaffPlayerLinks.id });
    if (rows.length > 0) {
      await tx
        .insert(auditLog)
        .values(
          audit(
            viewer,
            "player.unlinked",
            "organization_staff_profile",
            staff.id,
            "A player profile was disconnected from a staff profile.",
            {},
          ),
        );
    }
    return rows.length > 0;
  });
  return { unlinked };
}

/** The signed-in player who opened a link. */
export interface StaffLinkConfirmer {
  readonly personId: string;
  readonly requestId: string;
  readonly ipAddress?: string;
  readonly now: Date;
}

async function linkByToken(token: string) {
  const [row] = await getDatabase()
    .select({
      link: organizationStaffPlayerLinks,
      organizationName: organizations.name,
      staffPersonId: organizationStaffProfiles.personId,
      staffDisplayName: people.displayName,
    })
    .from(organizationStaffPlayerLinks)
    .innerJoin(
      organizationStaffProfiles,
      eq(
        organizationStaffProfiles.id,
        organizationStaffPlayerLinks.staffProfileId,
      ),
    )
    .innerJoin(
      organizations,
      eq(organizations.id, organizationStaffPlayerLinks.organizationId),
    )
    .innerJoin(people, eq(people.id, organizationStaffProfiles.personId))
    .where(eq(organizationStaffPlayerLinks.tokenHash, hashLinkToken(token)))
    .limit(1);
  return row;
}

export async function loadStaffLinkInvitation(
  confirmer: StaffLinkConfirmer,
  token: string,
): Promise<StaffLinkInvitation> {
  const row = await linkByToken(token);
  if (!row) refuse("NOT_FOUND", "This link isn't valid any more.");
  const expired = !row.link.expiresAt || row.link.expiresAt <= confirmer.now;
  return {
    state:
      row.link.status !== "pending"
        ? "used"
        : expired
          ? "expired"
          : row.staffPersonId === confirmer.personId
            ? "same-person"
            : "pending",
    organizationName: row.organizationName,
    staffDisplayName: row.staffDisplayName,
    expiresAt: row.link.expiresAt?.toISOString() ?? null,
  };
}

export async function confirmStaffLink(
  confirmer: StaffLinkConfirmer,
  token: string,
): Promise<{ readonly state: "linked"; readonly organizationName: string }> {
  const row = await linkByToken(token);
  if (!row || row.link.status !== "pending") {
    refuse("NOT_FOUND", "This link isn't valid any more.");
  }
  if (!row.link.expiresAt || row.link.expiresAt <= confirmer.now) {
    refuse(
      "BAD_REQUEST",
      "This link has expired. Ask for a new one from your staff profile in Duna HQ.",
    );
  }
  const [player] = await getDatabase()
    .select({
      isMinor: people.isMinor,
      birthDate: people.birthDate,
      ageBand: people.ageBand,
    })
    .from(people)
    .where(eq(people.id, confirmer.personId))
    .limit(1);
  if (!player) refuse("NOT_FOUND", "Your Duna account wasn't found.");
  if (isJunior(player, confirmer.now)) {
    refuse(
      "FORBIDDEN",
      "A junior's player profile can't be shown on a staff profile.",
    );
  }
  const same = confirmer.personId === row.staffPersonId;
  await getTransactionalDatabase().transaction(async (tx) => {
    const updated = await tx
      .update(organizationStaffPlayerLinks)
      .set({
        status: "linked",
        method: same ? "same-person" : "confirmed",
        playerPersonId: confirmer.personId,
        tokenHash: null,
        linkedAt: confirmer.now,
        updatedAt: confirmer.now,
      })
      .where(
        and(
          eq(organizationStaffPlayerLinks.id, row.link.id),
          eq(organizationStaffPlayerLinks.status, "pending"),
        ),
      )
      .returning({ id: organizationStaffPlayerLinks.id });
    if (updated.length === 0) {
      refuse("CONFLICT", "This link was already used.");
    }
    await tx.insert(auditLog).values({
      organizationId: row.link.organizationId,
      actorPersonId: confirmer.personId,
      actorType: "person",
      action: "staff-profile.player.linked",
      entityType: "organization_staff_profile",
      entityId: row.link.staffProfileId,
      afterHash: stableHash({ method: same ? "same-person" : "confirmed" }),
      reason:
        "The player account confirmed showing its profile on a staff profile.",
      traceId: confirmer.requestId,
      ipAddress: confirmer.ipAddress,
      createdAt: confirmer.now,
    });
  });
  return { state: "linked", organizationName: row.organizationName };
}

/* ----------------------------------------------------------------- public */

/**
 * What a public coach page adds: the photo, the items the coach chose to
 * show (never one with juniors in it) and their player card when the player
 * profile is public. Call only for a coach the public coach page already
 * shows (adult, public).
 */
export async function loadPublicCoachShowcase(input: {
  readonly organizationId: string;
  readonly personId: string;
  readonly now: Date;
}): Promise<PublicCoachShowcase> {
  const empty: PublicCoachShowcase = {
    portraitUrl: null,
    gallery: [],
    player: null,
  };
  const [staff] = await getDatabase()
    .select({
      id: organizationStaffProfiles.id,
      organizationId: organizationStaffProfiles.organizationId,
      personId: organizationStaffProfiles.personId,
      displayName: people.displayName,
      handle: people.handle,
      isMinor: people.isMinor,
      birthDate: people.birthDate,
      ageBand: people.ageBand,
    })
    .from(organizationStaffProfiles)
    .innerJoin(people, eq(people.id, organizationStaffProfiles.personId))
    .where(
      and(
        eq(organizationStaffProfiles.organizationId, input.organizationId),
        eq(organizationStaffProfiles.personId, input.personId),
        eq(organizationStaffProfiles.active, true),
      ),
    )
    .limit(1);
  if (!staff || isJunior(staff, input.now)) return empty;
  const rows = await activeMedia(staff.organizationId, staff.id);
  const portrait = rows.find((row) => row.media.kind === "portrait");
  const [link] = await getDatabase()
    .select()
    .from(organizationStaffPlayerLinks)
    .where(
      and(
        eq(organizationStaffPlayerLinks.staffProfileId, staff.id),
        eq(organizationStaffPlayerLinks.status, "linked"),
      ),
    )
    .limit(1);
  const player = link?.playerPersonId
    ? await linkedPlayerCard(link.playerPersonId, input.now, {
        publicOnly: true,
      })
    : undefined;
  return {
    portraitUrl: portrait?.asset.url ?? null,
    gallery: rows
      .filter(
        (row) =>
          row.media.kind !== "portrait" &&
          row.media.showOnProfile &&
          !row.media.showsMinors &&
          !row.asset.showsMinors,
      )
      .map((row) => {
        const item = itemOf(row);
        return {
          id: item.id,
          url: item.url,
          mediaType: item.mediaType,
          kind: item.kind,
          caption: item.caption,
          altText: item.altText,
        };
      }),
    player: player ?? null,
  };
}

/**
 * The club media library (newest first): every photo and clip the club
 * added, tagged with the member it shows, including items since removed from
 * a gallery. Only this club's rows; never another's.
 */
export async function loadClubMediaLibrary(
  organizationId: string,
  input: { readonly personId?: string; readonly publicOnly: boolean },
): Promise<ClubMediaLibrary> {
  const rows = await getDatabase()
    .select({
      asset: organizationBrandAssets,
      personId: organizationStaffProfiles.personId,
      displayName: people.displayName,
    })
    .from(organizationBrandAssets)
    .leftJoin(
      organizationStaffProfiles,
      and(
        eq(
          organizationStaffProfiles.id,
          organizationBrandAssets.subjectStaffProfileId,
        ),
        eq(organizationStaffProfiles.organizationId, organizationId),
      ),
    )
    .leftJoin(people, eq(people.id, organizationStaffProfiles.personId))
    .where(
      and(
        eq(organizationBrandAssets.organizationId, organizationId),
        inArray(organizationBrandAssets.kind, [
          "library-image",
          "library-video",
        ]),
        isNull(organizationBrandAssets.removedAt),
        input.personId
          ? eq(organizationStaffProfiles.personId, input.personId)
          : undefined,
        input.publicOnly
          ? eq(organizationBrandAssets.showsMinors, false)
          : undefined,
      ),
    )
    .orderBy(desc(organizationBrandAssets.createdAt))
    .limit(500);
  return {
    items: rows.map((row) => ({
      id: row.asset.id,
      url: row.asset.url,
      mediaType: row.asset.kind === "library-video" ? "video" : "image",
      caption: row.asset.caption,
      altText: row.asset.altText,
      showsMinors: row.asset.showsMinors,
      width: row.asset.width,
      height: row.asset.height,
      subject:
        row.personId && row.displayName
          ? { personId: row.personId, displayName: row.displayName }
          : null,
      createdAt: row.asset.createdAt.toISOString(),
    })),
  };
}

/** The current photo of each member at a club (for the team list). */
export async function loadStaffPortraitUrls(
  organizationId: string,
): Promise<ReadonlyMap<string, string>> {
  const rows = await getDatabase()
    .select({
      staffProfileId: organizationStaffMedia.staffProfileId,
      url: organizationBrandAssets.url,
    })
    .from(organizationStaffMedia)
    .innerJoin(
      organizationBrandAssets,
      eq(organizationBrandAssets.id, organizationStaffMedia.libraryAssetId),
    )
    .where(
      and(
        eq(organizationStaffMedia.organizationId, organizationId),
        eq(organizationStaffMedia.kind, "portrait"),
        isNull(organizationStaffMedia.removedAt),
      ),
    );
  return new Map(rows.map((row) => [row.staffProfileId, row.url]));
}
