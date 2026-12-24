import {
  attachmentFolder,
  attachmentRules,
  editingActor,
  siteFor,
} from "@duna/api/website-workspace";
import { report } from "@duna/observability";
import { TRPCError } from "@trpc/server";
import { handleUpload, type HandleUploadBody } from "@vercel/blob/client";
import { NextResponse } from "next/server";
import { z } from "zod";
import { getServerContext } from "@/lib/api";
import { bearer } from "@/lib/site-preview";

const detailsSchema = z.object({
  siteId: z.uuid(),
  contentType: z.string().max(100),
});

/** Someone signed in to HQ, or editing on the club's own site. */
async function uploader(request: Request) {
  const code = request.headers.get("x-duna-preview");
  if (!code) return (await getServerContext()).actor;
  const token = bearer(request);
  return (await editingActor(code, token)).actor;
}

/**
 * Lets one file into the site's own folder in Duna's storage, for someone
 * who may change that site. The browser then registers it (`attachAction`),
 * and it is checked again by what it really is before it reaches a site.
 */
export async function POST(request: Request) {
  try {
    const answer = await handleUpload({
      body: (await request.json()) as HandleUploadBody,
      request,
      onBeforeGenerateToken: async (pathname, clientPayload) => {
        const actor = await uploader(request);
        if (!actor?.organizationId)
          throw new TRPCError({
            code: "UNAUTHORIZED",
            message: "Sign in again to add files.",
          });
        const details = detailsSchema.parse(JSON.parse(clientPayload ?? "{}"));
        await siteFor(actor, details.siteId);
        const { maxBytes } = attachmentRules(details.contentType);
        const folder = attachmentFolder(actor.organizationId, details.siteId);
        if (
          !pathname.startsWith(folder) ||
          !/^[a-z0-9-]+\.[a-z0-9]{1,8}$/.test(pathname.slice(folder.length))
        )
          throw new TRPCError({ code: "BAD_REQUEST" });
        return {
          addRandomSuffix: false,
          allowOverwrite: false,
          allowedContentTypes: [details.contentType],
          maximumSizeInBytes: maxBytes,
          validUntil: Date.now() + 10 * 60_000,
        };
      },
    });
    return NextResponse.json(answer);
  } catch (error) {
    if (!(error instanceof TRPCError))
      report(error, { event: "hq.website.upload_refused" });
    return NextResponse.json(
      {
        error:
          error instanceof TRPCError
            ? error.message
            : "The file couldn't be uploaded.",
      },
      { status: 400 },
    );
  }
}
