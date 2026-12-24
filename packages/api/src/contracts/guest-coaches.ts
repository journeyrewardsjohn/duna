/**
 * Contract: guest coaches (`operator.guestCoaches.*`), a name a club can put
 * on its set-date offerings with no account, contact, hours, access or pay.
 * Rules: docs/product/team.md. Nothing here sends a message.
 */
import { z } from "zod";

const id = z.string().uuid();
const displayName = z
  .string()
  .transform((value) => value.replace(/\s+/g, " ").trim())
  .pipe(
    z
      .string()
      .min(2, "Enter their name (at least 2 letters).")
      .max(80, "Use a name of up to 80 characters."),
  );

export const guestCoachAddInputSchema = z.object({
  displayName,
  idempotencyKey: id,
});

export const guestCoachRenameInputSchema = z.object({
  personId: id,
  displayName,
  idempotencyKey: id,
});

export const guestCoachRemoveInputSchema = z.object({
  personId: id,
  confirmed: z.literal(true),
  idempotencyKey: id,
});

export const guestCoachSchema = z.object({
  personId: id,
  displayName: z.string(),
  active: z.boolean(),
});

export type GuestCoach = z.infer<typeof guestCoachSchema>;
