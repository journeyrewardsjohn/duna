/**
 * Sharing a moment (docs/product/moments.md, "Sharing"): the link is made
 * on the server (`player.moments.share.create`), which also builds and
 * cleans the card. The phone offers the link, the 9:16 image and the
 * animation through the system share sheet; the two files are downloaded
 * to the cache first and shared as files (Stories and Photos both take the
 * image from there). Nothing is posted for the person.
 */
import { momentsDemoToken } from "@duna/core/demo/moments";
import { File, Paths } from "expo-file-system";
import { Platform, Share } from "react-native";
import { dunaWebUrl } from "../../../mobile-api";
import type { PlayerRuntime } from "../../../runtime";
import { shareFileName, shareUrls } from "./moments-model";

export interface MomentShareLink {
  readonly token: string;
  readonly path: string;
  /** What the card says, for the system sheet's words. */
  readonly headline: string;
  /** A preview build: nothing was saved, the page will not open. */
  readonly preview: boolean;
}

export interface MomentShareOptions {
  readonly showRating: boolean;
  readonly hideOpponents: boolean;
}

/** The system sheet can carry a file on iOS; Android's takes words only. */
export const canShareFiles = Platform.OS === "ios";

export async function createMomentShare(
  runtime: PlayerRuntime,
  input: { readonly key: string; readonly title: string } & MomentShareOptions,
): Promise<MomentShareLink> {
  const client = runtime.mode === "live" ? runtime.client : undefined;
  if (!client) {
    const token = momentsDemoToken(input.key, input);
    return {
      token,
      path: `/s/${token}`,
      headline: input.title,
      preview: true,
    };
  }
  const link = await client.player.moments.share.create.mutate({
    key: input.key,
    showRating: input.showRating,
    hideOpponents: input.hideOpponents,
  });
  return {
    token: link.token,
    path: link.path,
    headline: link.card.headline,
    preview: false,
  };
}

export async function revokeMomentShare(
  runtime: PlayerRuntime,
  link: MomentShareLink,
): Promise<void> {
  const client = runtime.mode === "live" ? runtime.client : undefined;
  if (!client || link.preview) return;
  await client.player.moments.share.revoke.mutate({ token: link.token });
}

/** True when the system sheet reports that something was shared. */
export async function shareMomentLink(link: MomentShareLink): Promise<boolean> {
  const url = shareUrls(dunaWebUrl, link.path).page;
  const result = await Share.share(
    Platform.OS === "android"
      ? { message: `${link.headline} ${url}` }
      : { message: link.headline, url },
  );
  return result.action === Share.sharedAction;
}

export type FileShareOutcome = "shared" | "dismissed" | "missing";

/**
 * Downloads the card image or the animation to the cache and hands the file
 * to the system sheet. `missing`: the server has no such file (a quiet
 * moment has no animation).
 */
export async function shareMomentFile(
  link: MomentShareLink,
  kind: "story" | "animation",
): Promise<FileShareOutcome> {
  const urls = shareUrls(dunaWebUrl, link.path);
  const target = new File(Paths.cache, shareFileName(link.token, kind));
  let file: File;
  try {
    file = await File.downloadFileAsync(
      kind === "story" ? urls.story : urls.animation,
      target,
      { idempotent: true },
    );
  } catch (reason) {
    const message = reason instanceof Error ? reason.message : String(reason);
    if (/status 404/.test(message)) return "missing";
    throw reason;
  }
  const result = await Share.share({ url: file.uri });
  return result.action === Share.sharedAction ? "shared" : "dismissed";
}
