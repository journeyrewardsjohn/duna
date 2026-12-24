import { timingSafeEqual } from "node:crypto";
import { isFeatureEnabled } from "@duna/api";
import {
  advanceCardBackgrounds,
  createCardConceptWriter,
} from "@duna/api/brand";
import { finishWebsiteIdentities } from "@duna/api/brand-website";
import { NextResponse } from "next/server";
import { cardBackgroundProviders } from "@/components/brand/brand-data";
import {
  hostedBrandStorage,
  isBrandStorageConfigured,
} from "@/components/brand/brand-storage";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 300;

/**
 * The club brand job, once a minute. First it finishes the identity of clubs
 * that kept a logo or photo from their website, which may ask for their first
 * card background; then it starts queued backgrounds and checks the ones
 * being made, for every club. Without storage it does
 * nothing (a request cannot be made without it either).
 */
export async function GET(request: Request) {
  const expected = Buffer.from(process.env.CRON_SECRET || "");
  const received = Buffer.from(
    request.headers.get("authorization")?.replace(/^Bearer /, "") || "",
  );
  if (
    !expected.length ||
    expected.length !== received.length ||
    !timingSafeEqual(expected, received)
  )
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  if (!isBrandStorageConfigured() || !process.env.DATABASE_URL)
    return NextResponse.json({ advanced: 0 });
  const now = new Date();
  const providers = await cardBackgroundProviders();
  const identities = await finishWebsiteIdentities({
    storage: hostedBrandStorage,
    now,
    cardProviderKey: Object.keys(providers)[0],
    cardsOn: (organizationId) =>
      isFeatureEnabled("brand.cardBackgrounds", { organizationId }),
  });
  return NextResponse.json({
    ...(await advanceCardBackgrounds({
      providers,
      storage: hostedBrandStorage,
      writeConcept: createCardConceptWriter(),
      now,
    })),
    identities,
  });
}
