/**
 * Schema: platform secrets (owner: VAULT). Credentials of platform-wide
 * integrations that a Super Admin pastes in Duna Admin instead of setting on
 * the server (first: the video generation service).
 *
 * - One row per named secret (`name` is a key of the registry in
 *   packages/api/src/services/platform-secrets/registry.ts).
 * - The value is stored only as AES-256-GCM ciphertext with its own random
 *   nonce and authentication tag. `key_id` names the master key that sealed
 *   it, so the key can be rotated. The plaintext is never stored.
 * - `hint` is the last four characters of a long value, shown as "ending
 *   in"; null for short values.
 * - Disconnecting deletes the row; who and when stays in `audit_log`.
 *
 * Additive only.
 */
import { sql } from "drizzle-orm";
import {
  check,
  integer,
  pgTable,
  text,
  uniqueIndex,
  uuid,
  varchar,
} from "drizzle-orm/pg-core";
import { people } from "../schema";
import { at, createdAtColumn, updatedAtColumn } from "./_columns";

export const platformSecrets = pgTable(
  "platform_secrets",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    name: varchar("name", { length: 96 }).notNull(),
    /** Base64 AES-256-GCM ciphertext. */
    ciphertext: text("ciphertext").notNull(),
    /** Base64 96-bit nonce, random for every write. */
    nonce: varchar("nonce", { length: 24 }).notNull(),
    /** Base64 128-bit authentication tag. */
    authTag: varchar("auth_tag", { length: 32 }).notNull(),
    /** Which master key sealed this row. */
    keyId: varchar("key_id", { length: 32 }).notNull(),
    hint: varchar("hint", { length: 4 }),
    /** Counts replacements; 1 for the first save. */
    version: integer("version").notNull().default(1),
    setByPersonId: uuid("set_by_person_id").references(() => people.id),
    setAt: at("set_at").notNull().defaultNow(),
    /** When a connection test last passed with this value. */
    lastVerifiedAt: at("last_verified_at"),
    createdAt: createdAtColumn(),
    updatedAt: updatedAtColumn(),
  },
  (table) => [
    uniqueIndex("platform_secrets_name_unique").on(table.name),
    check(
      "platform_secrets_name_check",
      sql`${table.name} ~ '^[a-z][a-zA-Z0-9]*(\\.[a-z][a-zA-Z0-9]*)+$'`,
    ),
    check("platform_secrets_version_check", sql`${table.version} >= 1`),
    check(
      "platform_secrets_sealed_check",
      sql`char_length(${table.ciphertext}) > 0 AND char_length(${table.nonce}) = 16 AND char_length(${table.authTag}) = 24`,
    ),
  ],
);
