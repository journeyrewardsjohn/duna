/**
 * Attachments for a club's message: pick photos, videos or documents, then
 * upload them in parts to private storage before the message is sent (the
 * Player's uploader, sending as the club). The background upload module keeps
 * a part going when the app is backgrounded; without it the part is read and
 * sent from JavaScript. Nothing about a file's contents reaches a log.
 */
import {
  cancelFileBackedUpload,
  isBackgroundUploadAvailable,
  uploadFileBackedPart,
} from "@duna/expo-background-upload";
import { File, FileMode } from "expo-file-system";
import * as ImagePicker from "expo-image-picker";
import type { DunaApiClient } from "../../../mobile-api";
import {
  ATTACHMENT_COUNT_LIMIT,
  DOCUMENT_MEDIA_TYPES,
  fallbackMediaType,
  type ChosenAttachment,
  type PickedFile,
} from "./messages-model";

export type PickResult =
  | { readonly kind: "picked"; readonly files: readonly PickedFile[] }
  | { readonly kind: "cancelled" }
  | { readonly kind: "denied" };

export async function pickPhotosOrVideos(
  alreadyChosen: number,
): Promise<PickResult> {
  const permission = await ImagePicker.requestMediaLibraryPermissionsAsync();
  if (!permission.granted) return { kind: "denied" };
  const result = await ImagePicker.launchImageLibraryAsync({
    allowsMultipleSelection: true,
    mediaTypes: ["images", "videos"],
    quality: 1,
    selectionLimit: Math.max(1, ATTACHMENT_COUNT_LIMIT - alreadyChosen),
  });
  if (result.canceled) return { kind: "cancelled" };
  return {
    kind: "picked",
    files: result.assets.map((asset, index) => {
      const kind = asset.type === "video" ? "video" : "image";
      const fileName =
        asset.fileName ??
        `duna-${kind}-${Date.now()}-${index}.${kind === "video" ? "mp4" : "jpg"}`;
      return {
        uri: asset.uri,
        fileName,
        mediaType: asset.mimeType ?? fallbackMediaType(fileName, kind),
        byteSize: asset.fileSize ?? new File(asset.uri).size ?? 0,
      };
    }),
  };
}

export async function pickDocuments(): Promise<PickResult> {
  const result = await File.pickFileAsync({
    mimeTypes: [...DOCUMENT_MEDIA_TYPES],
    multipleFiles: true,
  });
  if (result.canceled) return { kind: "cancelled" };
  return {
    kind: "picked",
    files: result.result.map((file) => ({
      uri: file.uri,
      fileName: file.name,
      mediaType: file.type || fallbackMediaType(file.name),
      byteSize: file.size ?? 0,
    })),
  };
}

async function uploadPart(input: {
  readonly file: File;
  readonly fileUri: string;
  readonly uploadId: string;
  readonly partNumber: number;
  readonly mediaType: string;
  readonly offset: number;
  readonly length: number;
  readonly uploadUrl: string;
}): Promise<string> {
  if (isBackgroundUploadAvailable()) {
    const uploaded = await uploadFileBackedPart({
      uploadId: input.uploadId,
      partNumber: input.partNumber,
      fileUri: input.fileUri,
      uploadUrl: input.uploadUrl,
      offset: input.offset,
      length: input.length,
      contentType: input.mediaType,
      allowCellular: true,
    });
    if (uploaded.sizeBytes !== input.length || !uploaded.etag)
      throw new Error("Private storage did not confirm the upload.");
    return uploaded.etag;
  }
  const handle = input.file.open(FileMode.ReadOnly);
  let bytes: Uint8Array<ArrayBuffer>;
  try {
    handle.offset = input.offset;
    bytes = await handle.readBytes(input.length);
  } finally {
    handle.close();
  }
  if (bytes.byteLength !== input.length)
    throw new Error("The selected file could not be read.");
  const response = await fetch(input.uploadUrl, {
    method: "PUT",
    body: new Blob([bytes], { type: input.mediaType }),
  });
  if (!response.ok)
    throw new Error("Private storage rejected part of the upload.");
  const etag = response.headers.get("etag");
  if (!etag) throw new Error("Private storage did not confirm the upload.");
  return etag;
}

export async function abortUploads(
  client: DunaApiClient,
  uploadIds: readonly string[],
): Promise<void> {
  await Promise.all(
    uploadIds.map((uploadId) =>
      client.messaging.abortAttachmentUpload
        .mutate({ uploadId })
        .then(() => cancelFileBackedUpload(uploadId))
        .catch(() => undefined),
    ),
  );
}

/**
 * Uploads every chosen file for one message and returns the upload ids the
 * send refers to. Reports progress per file (0 to 1). On failure every
 * started upload is aborted and the error is thrown.
 */
export async function uploadAttachments(
  client: DunaApiClient,
  conversationId: string,
  attachments: readonly ChosenAttachment[],
  onProgress: (attachmentId: string, progress: number) => void,
): Promise<string[]> {
  const completed: string[] = [];
  const active: string[] = [];
  try {
    for (const attachment of attachments) {
      const session = await client.messaging.beginAttachmentUpload.mutate({
        asPrincipal: "organization",
        attachment: {
          conversationId,
          fileName: attachment.fileName,
          mediaType: attachment.mediaType,
          byteSize: attachment.byteSize,
        },
      });
      active.push(session.id);
      const file = new File(attachment.uri);
      const parts: { partNumber: number; etag: string }[] = [];
      let nextPart = 1;
      let finished = 0;
      const worker = async () => {
        while (nextPart <= session.totalParts) {
          const partNumber = nextPart++;
          const signed = await client.messaging.attachmentPartUrl.mutate({
            uploadId: session.id,
            partNumber,
          });
          const start = (partNumber - 1) * session.partSizeBytes;
          const end = Math.min(
            attachment.byteSize,
            start + session.partSizeBytes,
          );
          const etag = await uploadPart({
            file,
            fileUri: attachment.uri,
            uploadId: session.id,
            partNumber,
            mediaType: attachment.mediaType,
            offset: start,
            length: end - start,
            uploadUrl: signed.url,
          });
          parts.push({ partNumber, etag });
          finished += 1;
          onProgress(attachment.id, finished / session.totalParts);
        }
      };
      await Promise.all(
        Array.from({ length: Math.min(3, session.totalParts) }, () => worker()),
      );
      await client.messaging.completeAttachmentUpload.mutate({
        uploadId: session.id,
        parts: parts.sort((left, right) => left.partNumber - right.partNumber),
      });
      await cancelFileBackedUpload(session.id).catch(() => undefined);
      active.splice(active.indexOf(session.id), 1);
      completed.push(session.id);
    }
    return completed;
  } catch (reason) {
    await abortUploads(client, [...active, ...completed]);
    throw reason;
  }
}
