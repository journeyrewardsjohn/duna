import { appStoreNotificationResponse } from "@duna/api/premium-iap-webhook";
import { NextResponse } from "next/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * App Store Server Notifications (version 2) for Duna Premium bought in the
 * Player app. The address to paste into App Store Connect is in
 * docs/product/premium-in-app-purchase.md. Trust comes from Apple's
 * signature, checked in @duna/api; this route holds no secret.
 */
export async function POST(request: Request) {
  const answer = await appStoreNotificationResponse(await request.text());
  return NextResponse.json(answer.body, { status: answer.status });
}
