import {
  acceptEditing,
  actOnSite,
  endEditing,
  runWebsiteWork,
} from "@duna/api/website-workspace";
import { usesDemoData } from "@duna/api";
import { log, report } from "@duna/observability";
import { TRPCError } from "@trpc/server";
import { after, NextResponse } from "next/server";
import { z } from "zod";
import { loadOnSite } from "@/components/site-editor/on-site-data";
import type { WebsiteActionResult } from "@/components/website/website-result";
import { bearer } from "@/lib/site-preview";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
/** Duna starts on a request right after it is sent, as on Website. */
export const maxDuration = 300;

/**
 * The editor's reads and writes from a club's own site. HQ's cookies don't
 * reach it there and aren't read: a request carries the editing token or
 * may only look. The rules are website-workspace's.
 */
const actionSchema = z.discriminatedUnion("do", [
  z.object({ do: z.literal("sign-in"), secret: z.string().max(100) }),
  z.object({ do: z.literal("sign-out") }),
  z.object({
    do: z.literal("ask"),
    text: z.string().trim().min(3).max(4000),
    attachmentIds: z.array(z.uuid()).max(12),
    path: z.string().max(300).optional(),
    key: z.uuid(),
  }),
  z.object({
    do: z.literal("attach"),
    url: z.url().max(2000),
    fileName: z.string().trim().min(1).max(180),
    contentType: z.string().min(3).max(100),
    bytes: z.number().int().positive(),
  }),
  z.object({
    do: z.literal("publish"),
    /** Set by the dialog that said what goes live. */
    confirmed: z.literal(true),
    version: z.string().regex(/^[0-9a-f]{40}$/),
    key: z.uuid(),
  }),
  z.object({ do: z.literal("discard"), confirmed: z.literal(true) }),
  z.object({ do: z.literal("refresh") }),
  z.object({ do: z.literal("replace-link"), confirmed: z.literal(true) }),
]);

const CODES: Readonly<
  Record<string, Extract<WebsiteActionResult<never>, { ok: false }>["code"]>
> = {
  UNAUTHORIZED: "denied",
  FORBIDDEN: "denied",
  BAD_REQUEST: "invalid",
  NOT_FOUND: "invalid",
  CONFLICT: "conflict",
  PRECONDITION_FAILED: "not-configured",
};
function failed(error: unknown): NextResponse {
  const known =
    error instanceof TRPCError ? CODES[error.code] : (undefined as never);
  return NextResponse.json({
    ok: false,
    code: known ?? "failed",
    message: known
      ? (error as TRPCError).message
      : "Duna couldn't finish that. The live site is unchanged. Try again.",
    reference: known
      ? undefined
      : report(error, { event: "hq.siteEditor.request.failed" }),
  } satisfies WebsiteActionResult<never>);
}
type Route = { readonly params: Promise<{ readonly code: string }> };

export async function GET(request: Request, { params }: Route) {
  try {
    const view = await loadOnSite((await params).code, bearer(request));
    return NextResponse.json(
      { ok: true, data: view ?? null },
      { headers: { "cache-control": "no-store" } },
    );
  } catch (error) {
    return failed(error);
  }
}

export async function POST(request: Request, { params }: Route) {
  const { code } = await params;
  const token = bearer(request);
  const parsed = actionSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success)
    return NextResponse.json({
      ok: false,
      code: "invalid",
      message: "Check what you wrote and try again. Nothing changed.",
    } satisfies WebsiteActionResult<never>);
  const action = parsed.data;
  if (usesDemoData())
    return NextResponse.json({
      ok: false,
      code: "not-configured",
      message: "This is the demo club, so nothing here changes a real website.",
    } satisfies WebsiteActionResult<never>);
  try {
    let data: Awaited<ReturnType<typeof actOnSite>> | { token: string } = {};
    if (action.do === "sign-in")
      data = await acceptEditing(code, action.secret);
    else if (action.do === "sign-out") await endEditing(code, token);
    else data = await actOnSite(code, token, action);
    if (["ask", "refresh", "publish"].includes(action.do))
      after(async () => {
        await runWebsiteWork();
      });
    log.info("hq.siteEditor.acted", { action: action.do });
    return NextResponse.json({ ok: true, data });
  } catch (error) {
    return failed(error);
  }
}
