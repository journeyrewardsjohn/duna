import { handleUpload, type HandleUploadBody } from "@vercel/blob/client";
import { NextResponse } from "next/server";
import { getServerCaller } from "@/lib/api";
import {
  assertBrandMediaPath,
  assertCourtMediaPath,
  assertEventMediaPath,
  assertProductMediaPath,
  assertStaffMediaPath,
  assertVenueMediaPath,
  STAFF_VIDEO_MAX_BYTES,
  validateEventMediaInput,
} from "@/lib/media-storage";

interface MediaClientPayload {
  readonly organizationId: string;
  readonly fileName: string;
  readonly contentType: string;
  readonly size: number;
  readonly purpose?:
    "brand" | "court" | "event" | "product" | "staff" | "venue";
  /** For `staff`: whose photo or gallery it is. */
  readonly personId?: string;
}

function parseClientPayload(value: string | null): MediaClientPayload {
  if (!value) throw new Error("Media details are required.");
  const parsed = JSON.parse(value) as Partial<MediaClientPayload>;
  if (
    typeof parsed.organizationId !== "string" ||
    typeof parsed.fileName !== "string" ||
    typeof parsed.contentType !== "string" ||
    typeof parsed.size !== "number"
  ) {
    throw new Error("Media details are invalid.");
  }
  return {
    organizationId: parsed.organizationId,
    fileName: parsed.fileName,
    contentType: parsed.contentType,
    size: parsed.size,
    personId: typeof parsed.personId === "string" ? parsed.personId : undefined,
    purpose:
      parsed.purpose === "staff"
        ? "staff"
        : parsed.purpose === "brand"
          ? "brand"
          : parsed.purpose === "product"
            ? "product"
            : parsed.purpose === "venue"
              ? "venue"
              : parsed.purpose === "court"
                ? "court"
                : "event",
  };
}

export async function POST(request: Request) {
  try {
    const body = (await request.json()) as HandleUploadBody;
    const response = await handleUpload({
      body,
      request,
      onBeforeGenerateToken: async (pathname, clientPayload) => {
        const caller = await getServerCaller();
        const payload = parseClientPayload(clientPayload);
        if (payload.purpose === "staff") {
          // A team member's photo or gallery: the member themselves, or an
          // owner or manager (checked by the API), into their own folder.
          if (!payload.personId) throw new Error("Choose a team member.");
          const staff = await caller.operator.staffProfiles.uploadContext({
            personId: payload.personId,
          });
          if (payload.organizationId !== staff.organizationId) {
            throw new Error("Media must stay inside your organization.");
          }
          const media = validateEventMediaInput(payload);
          if (media.kind === "video" && payload.size > STAFF_VIDEO_MAX_BYTES) {
            throw new Error("Clips must be smaller than 100 MB.");
          }
          assertStaffMediaPath(
            pathname,
            staff.organizationId,
            staff.staffProfileId,
            media.extension,
          );
          return {
            addRandomSuffix: false,
            allowOverwrite: false,
            allowedContentTypes: [media.contentType],
            cacheControlMaxAge: 31_536_000,
            maximumSizeInBytes:
              media.kind === "video" ? STAFF_VIDEO_MAX_BYTES : media.maxBytes,
            tokenPayload: JSON.stringify({
              organizationId: staff.organizationId,
              kind: media.kind,
              pathname,
            }),
            validUntil: Date.now() + 10 * 60_000,
          };
        }
        const context = await caller.operator.eventMediaUploadContext();
        if (payload.organizationId !== context.organizationId) {
          throw new Error("Media must stay inside your organization.");
        }
        const media = validateEventMediaInput(payload);
        if (payload.purpose === "brand") {
          assertBrandMediaPath(
            pathname,
            context.organizationId,
            media.extension,
          );
        } else if (payload.purpose === "product") {
          assertProductMediaPath(
            pathname,
            context.organizationId,
            media.extension,
          );
        } else if (payload.purpose === "venue" || payload.purpose === "court") {
          if (media.kind !== "image") {
            throw new Error("Facility media must be an image.");
          }
          if (payload.purpose === "court") {
            assertCourtMediaPath(
              pathname,
              context.organizationId,
              media.extension,
            );
          } else {
            assertVenueMediaPath(
              pathname,
              context.organizationId,
              media.extension,
            );
          }
        } else {
          assertEventMediaPath(
            pathname,
            context.organizationId,
            media.extension,
          );
        }
        return {
          addRandomSuffix: false,
          allowOverwrite: false,
          allowedContentTypes: [media.contentType],
          cacheControlMaxAge: 31_536_000,
          maximumSizeInBytes: media.maxBytes,
          tokenPayload: JSON.stringify({
            organizationId: context.organizationId,
            kind: media.kind,
            pathname,
          }),
          validUntil: Date.now() + 10 * 60_000,
        };
      },
    });
    return NextResponse.json(response);
  } catch (error) {
    return NextResponse.json(
      {
        error:
          error instanceof Error
            ? error.message
            : "The media upload could not be authorized.",
      },
      { status: 400 },
    );
  }
}
