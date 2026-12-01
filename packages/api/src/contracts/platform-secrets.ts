/**
 * Contracts: the video generation service's connection (owner: VAULT),
 * `admin.videoService.*`. A Super Admin pastes the service's token and
 * workspace id in Duna Admin; they are sealed in the platform secrets store
 * (../services/platform-secrets).
 *
 * No output schema here has a field that can hold a credential: a saved
 * value is described by "ending in" its last four characters, nothing more.
 */
import { z } from "zod";

/** Why the change is made; kept in the audit log. */
const reason = z.string().trim().min(10).max(500);
const confirmed = z.literal(true);
const idempotencyKey = z.uuid();
/** Bounds only; the service layer checks the shape and never echoes it. */
const pasted = z.string().max(600);

/** All a platform admin who is not a Super Admin may know. */
export const videoServiceStatusSchema = z.object({ connected: z.boolean() });
export type VideoServiceStatus = z.infer<typeof videoServiceStatusSchema>;

const fieldStatusSchema = z.object({
  saved: z.boolean(),
  endingIn: z.string().max(4).nullable(),
});

export const videoServiceDetailSchema = z.object({
  connected: z.boolean(),
  source: z.enum(["saved", "server-setting"]).nullable(),
  problem: z
    .enum([
      "database",
      "key-not-configured",
      "key-invalid",
      "key-unavailable",
      "tampered",
      "incomplete",
    ])
    .nullable(),
  serverSettingPresent: z.boolean(),
  saving: z.discriminatedUnion("available", [
    z.object({ available: z.literal(true) }),
    z.object({
      available: z.literal(false),
      reason: z.enum(["key-not-configured", "key-invalid"]),
      /** The name of a server setting, never its value. */
      setting: z.string(),
    }),
  ]),
  connectedSince: z.string().nullable(),
  changedByName: z.string().nullable(),
  changedAt: z.string().nullable(),
  lastVerifiedAt: z.string().nullable(),
  apiToken: fieldStatusSchema,
  workspaceId: fieldStatusSchema,
  savedModel: z.string().max(48).nullable(),
  model: z.string().max(48),
});
export type VideoServiceDetailView = z.infer<typeof videoServiceDetailSchema>;

export const videoServiceSaveInputSchema = z
  .object({
    apiToken: pasted.optional(),
    workspaceId: pasted.optional(),
    /** A model name saves it; an empty string clears a saved one. */
    model: z.string().max(48).optional(),
    reason,
    confirmed,
    idempotencyKey,
  })
  .refine(
    (input) =>
      Boolean(input.apiToken?.trim()) ||
      Boolean(input.workspaceId?.trim()) ||
      input.model !== undefined,
    { message: "Paste a value to save." },
  );
export type VideoServiceSaveInput = z.infer<typeof videoServiceSaveInputSchema>;

export const videoServiceFieldSchema = z.enum([
  "apiToken",
  "workspaceId",
  "model",
]);
export type VideoServiceField = z.infer<typeof videoServiceFieldSchema>;

export const videoServiceSaveResultSchema = z.object({
  /** The fields that changed: names only. */
  changed: z.array(videoServiceFieldSchema),
});
export type VideoServiceSaveResult = z.infer<
  typeof videoServiceSaveResultSchema
>;

export const videoServiceTestInputSchema = z.object({
  apiToken: pasted.optional(),
  workspaceId: pasted.optional(),
});

export const videoServiceTestResultSchema = z.object({
  outcome: z.enum(["accepted", "rejected", "unreachable", "nothing-to-test"]),
  tested: z.enum(["pasted", "saved", "server-setting"]).nullable(),
});
export type VideoServiceTestResultView = z.infer<
  typeof videoServiceTestResultSchema
>;

export const videoServiceDisconnectInputSchema = z.object({
  reason,
  confirmed,
  idempotencyKey,
});

export const videoServiceDisconnectResultSchema = z.object({
  removed: z.array(videoServiceFieldSchema),
  /** The server settings exist, so the service stays connected through them. */
  fallsBackToServerSetting: z.boolean(),
});
export type VideoServiceDisconnectResult = z.infer<
  typeof videoServiceDisconnectResultSchema
>;
