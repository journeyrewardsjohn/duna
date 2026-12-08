"use client";

import { upload } from "@vercel/blob/client";
import { createStaffMediaPath, optimizeImageUpload } from "@/lib/media-storage";

/** Where a member's files go, from the showcase (never typed by a person). */
export interface StaffUploadTarget {
  readonly organizationId: string;
  readonly staffProfileId: string;
  readonly personId: string;
}

export interface UploadedStaffFile {
  readonly url: string;
  readonly width?: number;
  readonly height?: number;
}

/** Gallery clips are short: one minute at most. */
export const STAFF_CLIP_MAX_SECONDS = 60;

const imageTypes = new Set([
  "image/jpeg",
  "image/png",
  "image/webp",
  "image/avif",
]);
const videoTypes = new Set(["video/mp4", "video/quicktime", "video/webm"]);

/** What's wrong with a chosen file, in words, or undefined when it's fine. */
export async function staffFileProblem(
  file: File,
  options: { readonly allowVideo: boolean },
): Promise<string | undefined> {
  if (imageTypes.has(file.type)) {
    return file.size > 15_000_000
      ? `${file.name} is larger than 15 MB.`
      : undefined;
  }
  if (!options.allowVideo || !videoTypes.has(file.type)) {
    return options.allowVideo
      ? `${file.name} isn't a photo (JPEG, PNG, WebP) or a clip (MP4, MOV, WebM).`
      : `${file.name} isn't a photo. Use a JPEG, PNG or WebP.`;
  }
  if (file.size > 100_000_000) return `${file.name} is larger than 100 MB.`;
  const seconds = await videoSeconds(file);
  if (seconds !== undefined && seconds > STAFF_CLIP_MAX_SECONDS + 0.5) {
    return `${file.name} runs ${Math.round(seconds)} seconds. Clips are up to a minute.`;
  }
  return undefined;
}

function videoSeconds(file: File): Promise<number | undefined> {
  if (typeof document === "undefined") return Promise.resolve(undefined);
  return new Promise((resolve) => {
    const video = document.createElement("video");
    const url = URL.createObjectURL(file);
    const done = (value: number | undefined) => {
      URL.revokeObjectURL(url);
      resolve(value);
    };
    video.preload = "metadata";
    video.onloadedmetadata = () =>
      done(Number.isFinite(video.duration) ? video.duration : undefined);
    video.onerror = () => done(undefined);
    video.src = url;
  });
}

async function imageSize(
  file: File,
): Promise<{ width?: number; height?: number }> {
  if (
    !file.type.startsWith("image/") ||
    typeof createImageBitmap !== "function"
  )
    return {};
  try {
    const bitmap = await createImageBitmap(file);
    const size = { width: bitmap.width, height: bitmap.height };
    bitmap.close();
    return size;
  } catch {
    return {};
  }
}

/**
 * Puts one file in Duna's storage, in this member's folder at this club.
 * The upload route asks the API whether the viewer may, first.
 */
export async function uploadStaffFile(
  target: StaffUploadTarget,
  original: File,
  onProgress?: (percentage: number) => void,
): Promise<UploadedStaffFile> {
  const file = original.type.startsWith("image/")
    ? await optimizeImageUpload(original)
    : original;
  const size = await imageSize(file);
  const stored = await upload(
    createStaffMediaPath(
      target.organizationId,
      target.staffProfileId,
      file.type,
    ),
    file,
    {
      access: "public",
      clientPayload: JSON.stringify({
        organizationId: target.organizationId,
        fileName: file.name,
        contentType: file.type,
        size: file.size,
        purpose: "staff",
        personId: target.personId,
      }),
      contentType: file.type,
      handleUploadUrl: "/api/media/upload",
      onUploadProgress: ({ percentage }) => onProgress?.(percentage),
    },
  );
  return { url: stored.url, ...size };
}
