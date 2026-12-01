/** Everything the brand tools show in HQ, in one read. */
import {
  getDatabase,
  organizationBrandAssets,
  organizationLogoVersions,
  organizationThemes,
} from "@duna/db";
import type { PersonRole } from "@duna/core";
import { and, desc, eq, inArray, isNull } from "drizzle-orm";
import type { BrandStudio } from "../../contracts/brand";
import {
  cardBackgroundAllowance,
  loadCardBackgroundRows,
} from "./card-backgrounds";
import { cardMotionStyles } from "./direction";
import { brandLimits } from "./limits";
import { logoVersionOf } from "./logo";
import { assetOf, canEditBrand } from "./shared";

export const brandStudioStatics = {
  motionStyles: cardMotionStyles.map(({ key, label, description }) => ({
    key,
    label,
    description,
  })),
  limits: {
    promptMaxLength: brandLimits.promptMaxLength,
    inspirationMax: brandLimits.inspirationMax,
  },
} as const;

export async function loadBrandStudio(input: {
  readonly organizationId: string;
  readonly roles: readonly PersonRole[];
  readonly now: Date;
  /** The image and video service is set up here. */
  readonly configured: boolean;
}): Promise<BrandStudio> {
  const database = getDatabase();
  const { organizationId } = input;
  const [[theme], [version], assets, allowance, backgrounds] =
    await Promise.all([
      database
        .select({ palette: organizationThemes.palette })
        .from(organizationThemes)
        .where(eq(organizationThemes.organizationId, organizationId))
        .limit(1),
      database
        .select()
        .from(organizationLogoVersions)
        .where(
          and(
            eq(organizationLogoVersions.organizationId, organizationId),
            eq(organizationLogoVersions.active, true),
          ),
        )
        .limit(1),
      database
        .select()
        .from(organizationBrandAssets)
        .where(
          and(
            eq(organizationBrandAssets.organizationId, organizationId),
            isNull(organizationBrandAssets.removedAt),
            inArray(organizationBrandAssets.kind, [
              "logo-original",
              "logo-improved",
              "inspiration-image",
              "inspiration-video",
            ]),
          ),
        )
        .orderBy(desc(organizationBrandAssets.createdAt))
        .limit(60),
      cardBackgroundAllowance(organizationId, input.now),
      loadCardBackgroundRows(organizationId),
    ]);
  const source = version
    ? assets.find((asset) => asset.id === version.sourceAssetId)
    : undefined;
  // The first upload behind the current logo (an improved copy points at it).
  const original = source
    ? source.kind === "logo-original"
      ? source
      : assets.find((asset) => asset.id === source.sourceAssetId)
    : assets.find((asset) => asset.kind === "logo-original");
  return {
    canEdit: canEditBrand(input.roles),
    colors: theme ? [theme.palette.primary, theme.palette.accent] : [],
    logo: {
      version: version ? logoVersionOf(version) : null,
      source: source ? assetOf(source) : null,
      original: original ? assetOf(original) : null,
      improveAvailable: input.configured,
    },
    cardBackground: {
      configured: input.configured,
      allowance,
      ...brandStudioStatics,
      inspirations: assets
        .filter((asset) => asset.kind.startsWith("inspiration-"))
        .map(assetOf),
      ...backgrounds,
    },
  };
}
