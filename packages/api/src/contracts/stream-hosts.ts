/**
 * Contract: allowed stream hosts (owner: STREAM-ALLOW). The services a
 * pasted live-stream link may come from: `admin.streamHosts.*` (Super Admin
 * only) and `public.live.streamServices` (display names only, for the
 * "accepted services" message). The verdict on a link is the pure helper
 * `isAllowedStreamHost` in @duna/core, given `streamHostListSchema.items`.
 */
import { streamHostPlayModes } from "@duna/db/schema";
import { z } from "zod";
import { w3DateTimeSchema, w3IdSchema } from "./w3-common";

export const streamHostPlayModeSchema = z.enum(streamHostPlayModes);

export const streamHostSchema = z.object({
  id: w3IdSchema,
  /** `vimeo.com`, or `*.cloudflarestream.com` for one label under it. */
  hostPattern: z.string(),
  /** The service's display name (several hosts share one). */
  service: z.string(),
  mode: streamHostPlayModeSchema,
  embedTemplate: z.string().nullable(),
  active: z.boolean(),
  /** Who added it; `null` for the owner's first list. */
  addedByName: z.string().nullable(),
  addedAt: w3DateTimeSchema,
});
export type StreamHost = z.infer<typeof streamHostSchema>;

export const streamHostListSchema = z.object({
  items: z.array(streamHostSchema),
  /** Active services' display names, each once. */
  services: z.array(z.string()),
});
export type StreamHostList = z.infer<typeof streamHostListSchema>;

/** Why the change is made; kept in the audit log. */
const reason = z.string().trim().min(10).max(500);
const confirmed = z.literal(true);
const idempotencyKey = z.uuid();

export const streamHostAddInputSchema = z.object({
  hostPattern: z.string().trim().min(1).max(255),
  service: z
    .string()
    .trim()
    .regex(
      /^[\p{L}\p{N}][\p{L}\p{N} .&'+-]{1,59}$/u,
      "Use 2 to 60 letters, numbers and spaces for the service's name.",
    ),
  mode: streamHostPlayModeSchema,
  /** Required when `mode` is `embed`; ignored otherwise. */
  embedTemplate: z.string().trim().max(300).optional(),
  reason,
  confirmed,
  idempotencyKey,
});
export type StreamHostAddInput = z.infer<typeof streamHostAddInputSchema>;

export const streamHostRemoveInputSchema = z.object({
  id: w3IdSchema,
  reason,
  confirmed,
  idempotencyKey,
});

export const streamHostSetActiveInputSchema = z.object({
  id: w3IdSchema,
  active: z.boolean(),
  reason,
  confirmed,
  idempotencyKey,
});

export const streamHostChangeSchema = z.object({
  id: w3IdSchema,
  hostPattern: z.string(),
  service: z.string(),
  active: z.boolean(),
  removed: z.boolean(),
  /** False when the list already was as asked: nothing written, nothing logged. */
  changed: z.boolean(),
});
export type StreamHostChange = z.infer<typeof streamHostChangeSchema>;

/** Display names only: never hosts, templates or who added them. */
export const streamServicesSchema = z.object({
  services: z.array(z.string()),
});
export type StreamServices = z.infer<typeof streamServicesSchema>;
