import { timingSafeEqual } from "node:crypto";
import {
  advanceCardBackgrounds,
  createCardConceptWriter,
} from "@duna/api/brand";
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
 * The membership card background job, once a minute: starts queued requests
 * and checks the ones being made, for every club. Without storage it does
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
  return NextResponse.json(
    await advanceCardBackgrounds({
      providers: await cardBackgroundProviders(),
      storage: hostedBrandStorage,
      writeConcept: createCardConceptWriter(),
      now: new Date(),
    }),
  );
}
