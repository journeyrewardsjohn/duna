import "server-only";

import { onMomentsShareRevoked } from "@duna/api/moments-revoke";
import { forgetMomentVideos } from "@/app/(next)/s/[token]/video-store";

/**
 * When a share link is turned off (from the web, the app or by a guardian),
 * its stored preview video is deleted at once. The card images are never
 * stored: they are drawn on request and answer 410 from that moment.
 * Imported for its effect by every module that can run a revoke.
 */
const registry = globalThis as { __dunaMomentRevoke?: () => void };
registry.__dunaMomentRevoke ??= onMomentsShareRevoked(forgetMomentVideos);
