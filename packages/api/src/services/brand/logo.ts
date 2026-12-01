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
import { and, eq, isNull } from "drizzle-orm";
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

/** Every size of both shapes, made on the server from the cropped masters. */
export function deriveLogoSizes(input: {
  readonly square: Uint8Array;
  readonly wide: Uint8Array;
}): {
  readonly square: readonly { size: number; png: Uint8Array }[];
  readonly wide: readonly { size: number; png: Uint8Array }[];
} {
  const square = master(
    input.square,
    brandLimits.squareMaster,
    brandLimits.squareMaster,
    "square mark",
  );
  const wide = master(
    input.wide,
    brandLimits.wideMaster.width,
    brandLimits.wideMaster.height,
    "wide wordmark",
  );
  const ratio = brandLimits.wideMaster.height / brandLimits.wideMaster.width;
  return {
    square: brandLimits.squareSizes.map((size) => ({
      size,
      png: encodePng(resizeRgba(square, size, size)),
    })),
    wide: brandLimits.wideSizes.map((size) => ({
      size,
      png: encodePng(resizeRgba(wide, size, Math.round(size * ratio))),
    })),
  };
}

/**
 * Saves the cropped logo: makes every size, stores them, makes this the
 * club's active logo and puts the square mark on the club's theme (on the
 * club colour when its ground is transparent, as an edge-to-edge tile
 * otherwise).
 */
export async function saveLogoVersion(input: {
  readonly writer: BrandWriter;
  readonly storage: BrandStorage;
  readonly sourceAssetId: string;
  readonly square: Uint8Array;
  readonly wide: Uint8Array;
  readonly squareGround: BrandLogoGround;
  readonly wideGround: BrandLogoGround;
  readonly crop?: Record<string, unknown>;
  readonly persist?: boolean;
}): Promise<BrandLogoVersion> {
  const { writer } = input;
  assertBrandEditor(writer);
  const persist = input.persist ?? true;
  if (persist) {
    const [source] = await getDatabase()
      .select({ id: organizationBrandAssets.id })
      .from(organizationBrandAssets)
      .where(
        and(
          eq(organizationBrandAssets.id, input.sourceAssetId),
          eq(organizationBrandAssets.organizationId, writer.organizationId),
          isNull(organizationBrandAssets.removedAt),
        ),
      )
      .limit(1);
    if (!source) bad("Upload your logo again, then save.");
  }
  const derived = deriveLogoSizes(input);
  const id = crypto.randomUUID();
  const put = async (shape: "square" | "wide", size: number, png: Uint8Array) =>
    [
      String(size),
      (
        await input.storage.put(
          brandPath(writer.organizationId, "logo", id, `${shape}-${size}.png`),
          png,
          "image/png",
        )
      ).url,
    ] as const;
  const sizes = {
    square: Object.fromEntries(
      await Promise.all(
        derived.square.map((item) => put("square", item.size, item.png)),
      ),
    ),
    wide: Object.fromEntries(
      await Promise.all(
        derived.wide.map((item) => put("wide", item.size, item.png)),
      ),
    ),
  };
  const row = {
    id,
    organizationId: writer.organizationId,
    sourceAssetId: input.sourceAssetId,
    squareGround: input.squareGround,
    wideGround: input.wideGround,
    sizes,
    crop: input.crop ?? {},
    active: true,
    createdByPersonId: writer.personId,
    createdAt: writer.now,
    replacedAt: null,
  };
  if (persist) {
    const mark = sizes.square["512"]!;
    const onColour = input.squareGround === "transparent";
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
      await tx.insert(organizationLogoVersions).values(row);
      const theme = onColour
        ? { logoUrl: mark, updatedAt: writer.now }
        : { logoUrl: null, markUrl: mark, updatedAt: writer.now };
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
          "logo.saved",
          "organization_logo_version",
          id,
          "The club's logo was saved.",
          {
            sourceAssetId: input.sourceAssetId,
            squareGround: input.squareGround,
            wideGround: input.wideGround,
            sizes: {
              square: Object.keys(sizes.square),
              wide: Object.keys(sizes.wide),
            },
          },
        ),
      );
    });
  }
  log.info("brand.logo.saved", {
    organizationId: writer.organizationId,
    versionId: id,
  });
  return logoVersionOf(row);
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
