/**
 * A club's logo: the upload (checked by its own bytes, an SVG made safe),
 * the two cropped shapes with the sizes Duna makes from them on the server,
 * and "Improve it" (a before / after the person accepts or rejects). The
 * first upload is always kept, so the original can be used again.
 */
import {
  getDatabase,
  getTransactionalDatabase,
  auditLog,
  organizationBrandAssets,
  organizationLogoVersions,
  organizationThemes,
} from "@duna/db";
import { log } from "@duna/observability";
import {
  CLUB_LOGO_SLOTS,
  logoTone,
  partsOfSlot,
  resolveClubLogo,
  type ClubLogoSet,
  type ClubLogoShape,
  type ClubLogoSlot,
} from "@duna/tideline-core";
import { and, eq, inArray, isNull } from "drizzle-orm";
import type {
  BrandAsset,
  BrandLogoGround,
  BrandLogoVersion,
} from "../../contracts/brand";
import { brandLimits } from "./limits";
import {
  decodePng,
  encodePng,
  PngError,
  resizeRgba,
  type RgbaImage,
} from "./png";
import { sniffMedia } from "./sniff";
import {
  assertBrandEditor,
  assetOf,
  bad,
  brandAudit,
  type BrandWriter,
} from "./shared";
import { brandPath, type BrandStorage } from "./storage";
import { sanitizeSvg } from "./svg";
import type { ProviderFile } from "./video-provider";

export function logoVersionOf(
  row: typeof organizationLogoVersions.$inferSelect,
): BrandLogoVersion {
  return {
    id: row.id,
    sourceAssetId: row.sourceAssetId,
    squareGround: row.squareGround as BrandLogoGround,
    wideGround: row.wideGround as BrandLogoGround,
    sizes: row.sizes,
    slots: row.slots,
    createdAt: row.createdAt.toISOString(),
  };
}

export interface CheckedLogoFile {
  readonly bytes: Uint8Array;
  readonly contentType: string;
  readonly extension: string;
  readonly width: number;
  readonly height: number;
  /** The safe SVG text, for the crop tool to draw. */
  readonly svg?: string;
}

/**
 * Checks a logo file by what it is, not what it is called: PNG, JPEG, WebP
 * or SVG, within the size limits. An SVG is rewritten to its safe form.
 */
export function checkLogoFile(bytes: Uint8Array): CheckedLogoFile {
  if (bytes.length === 0) bad("That file is empty.");
  if (bytes.length > brandLimits.logoMaxBytes)
    bad("That file is too large. Use a logo under 4 MB.");
  const media = sniffMedia(bytes);
  if (!media || media.kind === "video")
    bad("Use a PNG, JPG, SVG or WebP image for your logo.");
  if (media.kind === "svg") {
    const safe = sanitizeSvg(new TextDecoder().decode(bytes));
    if (!safe.ok) bad(safe.reason);
    return {
      bytes: new TextEncoder().encode(safe.svg),
      contentType: media.contentType,
      extension: media.extension,
      width: Math.round(safe.width),
      height: Math.round(safe.height),
      svg: safe.svg,
    };
  }
  if (
    Math.min(media.width, media.height) < brandLimits.logoMinEdge ||
    Math.max(media.width, media.height) > brandLimits.logoMaxEdge
  )
    bad(
      `Use a logo between ${brandLimits.logoMinEdge} and ${brandLimits.logoMaxEdge.toLocaleString("en-US")} pixels on each side.`,
    );
  return {
    bytes,
    contentType: media.contentType,
    extension: media.extension,
    width: media.width,
    height: media.height,
  };
}

async function storeAsset(input: {
  readonly writer: BrandWriter;
  readonly storage: BrandStorage;
  readonly kind: "logo-original" | "logo-improved";
  readonly file: CheckedLogoFile;
  readonly sourceAssetId?: string;
  readonly persist: boolean;
}): Promise<BrandAsset> {
  const { writer, file } = input;
  const id = crypto.randomUUID();
  const stored = await input.storage.put(
    brandPath(
      writer.organizationId,
      "logo",
      id,
      `${input.kind}.${file.extension}`,
    ),
    file.bytes,
    file.contentType,
  );
  const row = {
    id,
    organizationId: writer.organizationId,
    kind: input.kind,
    url: stored.url,
    contentType: file.contentType,
    bytes: file.bytes.length,
    width: file.width,
    height: file.height,
    frameUrl: null,
    sourceAssetId: input.sourceAssetId ?? null,
    uploadedByPersonId: writer.personId,
    createdAt: writer.now,
    removedAt: null,
  };
  if (input.persist) {
    await getTransactionalDatabase().transaction(async (tx) => {
      await tx.insert(organizationBrandAssets).values(row);
      await tx.insert(auditLog).values(
        brandAudit(
          writer,
          input.kind === "logo-original" ? "logo.uploaded" : "logo.improved",
          "organization_brand_asset",
          id,
          input.kind === "logo-original"
            ? "A logo was uploaded."
            : "An improved copy of the logo was made.",
          {
            kind: input.kind,
            contentType: row.contentType,
            bytes: row.bytes,
          },
        ),
      );
    });
  }
  log.info("brand.logo.asset_stored", {
    organizationId: writer.organizationId,
    assetId: id,
    kind: input.kind,
  });
  return assetOf(row);
}

/** Keeps the uploaded logo as it came (an SVG in its safe form). */
export async function saveLogoOriginal(input: {
  readonly writer: BrandWriter;
  readonly storage: BrandStorage;
  readonly bytes: Uint8Array;
  /** False in the demo, which has no database. */
  readonly persist?: boolean;
}): Promise<{ readonly asset: BrandAsset; readonly svg?: string }> {
  assertBrandEditor(input.writer);
  const file = checkLogoFile(input.bytes);
  const asset = await storeAsset({
    writer: input.writer,
    storage: input.storage,
    kind: "logo-original",
    file,
    persist: input.persist ?? true,
  });
  return { asset, ...(file.svg ? { svg: file.svg } : {}) };
}

function master(
  bytes: Uint8Array,
  width: number,
  height: number,
  what: string,
): RgbaImage {
  if (bytes.length > brandLimits.masterMaxBytes)
    bad(`The ${what} is too large to save. Try a simpler crop.`);
  let image: RgbaImage;
  try {
    image = decodePng(bytes);
  } catch (error) {
    if (error instanceof PngError)
      bad(`The ${what} could not be read. Crop it again.`);
    throw error;
  }
  if (image.width !== width || image.height !== height)
    bad(`The ${what} is not the size Duna expects. Crop it again.`);
  return image;
}

const SHAPES = {
  square: {
    width: brandLimits.squareMaster,
    height: brandLimits.squareMaster,
    sizes: brandLimits.squareSizes,
    main: "512",
    what: "square logo",
  },
  wide: {
    width: brandLimits.wideMaster.width,
    height: brandLimits.wideMaster.height,
    sizes: brandLimits.wideSizes,
    main: "800",
    what: "horizontal logo",
  },
} as const;

/** Every size of one shape, made on the server from its master (PNG). */
export function deriveShapeSizes(
  shape: ClubLogoShape,
  bytes: Uint8Array,
): readonly { size: number; png: Uint8Array }[] {
  const spec = SHAPES[shape];
  const image = master(bytes, spec.width, spec.height, spec.what);
  const ratio = spec.height / spec.width;
  return spec.sizes.map((size) => ({
    size,
    png: encodePng(resizeRgba(image, size, Math.round(size * ratio))),
  }));
}

/** What the person chose for one slot: keep what is saved, or a new logo. */
export type LogoSlotInput =
  | { readonly keep: true }
  | {
      /** The upload this slot is made from (this club's own). */
      readonly assetId: string;
      readonly backing: BrandLogoGround;
      /** The slot's picture as the person placed it (PNG, the shape's master size). */
      readonly master: Uint8Array;
      /** An SVG used as it came (no crop, no ground): surfaces that can, draw the vector. */
      readonly vector?: boolean;
    };

type SlotRecord =
  (typeof organizationLogoVersions.$inferSelect)["slots"][string];

/** The set every surface resolves from, out of the slots a version filled. */
export function logoSetOf(
  slots: Readonly<Record<string, SlotRecord>>,
): ClubLogoSet {
  const set: { -readonly [K in ClubLogoSlot]?: ClubLogoSet[K] } = {};
  for (const slot of CLUB_LOGO_SLOTS) {
    const record = slots[slot];
    const url = record?.sizes[SHAPES[partsOfSlot(slot).shape].main];
    if (record && url)
      set[slot] = {
        url,
        backing: record.backing,
        ...(record.vectorUrl ? { vectorUrl: record.vectorUrl } : {}),
        ...(record.tone ? { tone: record.tone } : {}),
      };
  }
  return set;
}

/**
 * The four older theme fields, written from the same resolver so a reader
 * that has not moved to the set still draws the right square logo.
 */
export function legacyLogoFields(set: ClubLogoSet) {
  const light = resolveClubLogo(set, {
    shape: "square",
    ground: "light",
  })?.entry;
  const dark = resolveClubLogo(set, { shape: "square", ground: "dark" })?.entry;
  const clear = (entry?: ClubLogoSet[ClubLogoSlot]) =>
    entry?.backing === "transparent" ? entry.url : null;
  const tile = (entry?: ClubLogoSet[ClubLogoSlot]) =>
    entry && entry.backing !== "transparent" ? entry.url : null;
  return {
    logoUrl: clear(light) ?? clear(dark),
    logoDarkUrl: clear(light),
    logoLightUrl: clear(dark),
    markUrl: tile(light) ?? tile(dark),
  };
}

/**
 * Saves the club's logos, all four slots in one go. A slot is kept as it
 * is, given a new logo (its sizes are made here and stored), or left out,
 * which makes it automatic: surfaces borrow the best logo the club has.
 * Leaving every slot out clears the club back to its monogram.
 */
export async function saveLogoSet(input: {
  readonly writer: BrandWriter;
  readonly storage: BrandStorage;
  readonly slots: Partial<Record<ClubLogoSlot, LogoSlotInput>>;
  readonly persist?: boolean;
}): Promise<{
  readonly version: BrandLogoVersion | null;
  readonly logos: ClubLogoSet;
}> {
  const { writer } = input;
  assertBrandEditor(writer);
  const persist = input.persist ?? true;
  const wanted = CLUB_LOGO_SLOTS.filter((slot) => input.slots[slot]);
  const [current] = persist
    ? await getDatabase()
        .select()
        .from(organizationLogoVersions)
        .where(
          and(
            eq(organizationLogoVersions.organizationId, writer.organizationId),
            eq(organizationLogoVersions.active, true),
          ),
        )
        .limit(1)
    : [];
  const fresh = wanted.flatMap((slot) => {
    const value = input.slots[slot]!;
    return "keep" in value ? [] : [{ slot, value }];
  });
  const assets = new Map<string, typeof organizationBrandAssets.$inferSelect>();
  if (persist && fresh.length) {
    const ids = [...new Set(fresh.map((item) => item.value.assetId))];
    const rows = await getDatabase()
      .select()
      .from(organizationBrandAssets)
      .where(
        and(
          inArray(organizationBrandAssets.id, ids),
          eq(organizationBrandAssets.organizationId, writer.organizationId),
          inArray(organizationBrandAssets.kind, [
            "logo-original",
            "logo-improved",
          ]),
          isNull(organizationBrandAssets.removedAt),
        ),
      );
    for (const row of rows) assets.set(row.id, row);
    if (rows.length !== ids.length) bad("Upload your logo again, then save.");
  }
  const id = crypto.randomUUID();
  const slots: Record<string, SlotRecord> = {};
  for (const slot of wanted) {
    const value = input.slots[slot]!;
    if ("keep" in value) {
      const kept = current?.slots[slot];
      if (kept) slots[slot] = kept;
      continue;
    }
    const { shape } = partsOfSlot(slot);
    const derived = deriveShapeSizes(shape, value.master);
    const sizes = Object.fromEntries(
      await Promise.all(
        derived.map(async (item) => [
          String(item.size),
          (
            await input.storage.put(
              brandPath(
                writer.organizationId,
                "logo",
                id,
                `${slot}-${item.size}.png`,
              ),
              item.png,
              "image/png",
            )
          ).url,
        ]),
      ),
    );
    const asset = assets.get(value.assetId);
    slots[slot] = {
      assetId: value.assetId,
      backing: value.backing,
      sizes,
      // Measured here, from the logo as placed: light, dark or mixed.
      ...(value.backing === "transparent"
        ? { tone: logoTone(decodePng(value.master)) }
        : {}),
      ...(value.vector &&
      value.backing === "transparent" &&
      asset?.contentType === "image/svg+xml"
        ? { vectorUrl: asset.url }
        : {}),
    };
  }
  const logos = logoSetOf(slots);
  const filled = Object.keys(slots);
  const first = filled[0] ? slots[filled[0]]! : undefined;
  const pick = (shape: ClubLogoShape) =>
    slots[`${shape}-light`] ?? slots[`${shape}-dark`];
  const row = first
    ? {
        id,
        organizationId: writer.organizationId,
        sourceAssetId: first.assetId,
        squareGround: pick("square")?.backing ?? "transparent",
        wideGround: pick("wide")?.backing ?? "transparent",
        sizes: {
          square: pick("square")?.sizes ?? {},
          wide: pick("wide")?.sizes ?? {},
        },
        slots,
        crop: {},
        active: true,
        createdByPersonId: writer.personId,
        createdAt: writer.now,
        replacedAt: null,
      }
    : null;
  if (persist) {
    await getTransactionalDatabase().transaction(async (tx) => {
      await tx
        .update(organizationLogoVersions)
        .set({ active: false, replacedAt: writer.now })
        .where(
          and(
            eq(organizationLogoVersions.organizationId, writer.organizationId),
            eq(organizationLogoVersions.active, true),
          ),
        );
      if (row) await tx.insert(organizationLogoVersions).values(row);
      const theme = {
        ...legacyLogoFields(logos),
        logoSet: filled.length ? logos : null,
        updatedAt: writer.now,
      };
      await tx
        .insert(organizationThemes)
        .values({ organizationId: writer.organizationId, ...theme })
        .onConflictDoUpdate({
          target: organizationThemes.organizationId,
          set: theme,
        });
      await tx.insert(auditLog).values(
        brandAudit(
          writer,
          filled.length ? "logo.saved" : "logo.cleared",
          "organization_logo_version",
          row?.id ?? current?.id ?? writer.organizationId,
          filled.length
            ? "The club's logos were saved."
            : "The club's logos were cleared.",
          {
            slots: Object.fromEntries(
              filled.map((slot) => [
                slot,
                {
                  assetId: slots[slot]!.assetId,
                  backing: slots[slot]!.backing,
                  vector: Boolean(slots[slot]!.vectorUrl),
                },
              ]),
            ),
          },
        ),
      );
    });
  }
  log.info("brand.logo.saved", {
    organizationId: writer.organizationId,
    versionId: row?.id ?? null,
    slots: filled.length,
  });
  return { version: row ? logoVersionOf(row) : null, logos };
}

/** Makes a cleaner copy of a logo. The real one asks the image service. */
export interface LogoImprover {
  improve(input: { readonly sourceUrl: string }): Promise<ProviderFile>;
}

/**
 * "Improve it": a copy with a flat background removed and more pixels. The
 * result is only ever a suggestion; nothing changes until the person
 * accepts it and saves. The original stays.
 */
export async function improveLogo(input: {
  readonly writer: BrandWriter;
  readonly storage: BrandStorage;
  readonly improver: LogoImprover;
  readonly assetId: string;
}): Promise<BrandAsset> {
  const { writer } = input;
  assertBrandEditor(writer);
  const [source] = await getDatabase()
    .select()
    .from(organizationBrandAssets)
    .where(
      and(
        eq(organizationBrandAssets.id, input.assetId),
        eq(organizationBrandAssets.organizationId, writer.organizationId),
        eq(organizationBrandAssets.kind, "logo-original"),
        isNull(organizationBrandAssets.removedAt),
      ),
    )
    .limit(1);
  if (!source) bad("Upload your logo again, then try.");
  if (source.contentType === "image/svg+xml")
    bad("An SVG logo is already as sharp as it can be.");
  const improved = await input.improver.improve({ sourceUrl: source.url });
  const media = sniffMedia(improved.bytes);
  if (!media || media.kind !== "image")
    bad("That didn't produce a usable image. Your logo is unchanged.");
  if (improved.bytes.length > brandLimits.inspirationImageMaxBytes)
    bad("That didn't produce a usable image. Your logo is unchanged.");
  return storeAsset({
    writer,
    storage: input.storage,
    kind: "logo-improved",
    file: {
      bytes: improved.bytes,
      contentType: media.contentType,
      extension: media.extension,
      width: media.width,
      height: media.height,
    },
    sourceAssetId: source.id,
    persist: true,
  });
}

/**
 * An improver that needs no service: makes a flat background transparent
 * (PNG in, PNG out). Used by tests and the demo.
 */
export function createLocalLogoImprover(
  read: (url: string) => Promise<Uint8Array>,
): LogoImprover {
  return {
    async improve({ sourceUrl }) {
      const image = decodePng(await read(sourceUrl));
      const data = Uint8Array.from(image.data);
      const [r, g, b, a] = data;
      if (a === 255) {
        for (let at = 0; at < data.length; at += 4) {
          const distance =
            Math.abs(data[at]! - r!) +
            Math.abs(data[at + 1]! - g!) +
            Math.abs(data[at + 2]! - b!);
          if (distance < 24) data[at + 3] = 0;
        }
      }
      return { bytes: encodePng({ ...image, data }), contentType: "image/png" };
    },
  };
}
