/**
 * Schema: Duna Connect (owner: CONNECT). "Sign in with Duna" for a club's
 * own website (docs/product/connect.md).
 *
 * Kept apart from `organization_domains` on purpose: a row there is a
 * verified hostname that serves a Duna-built site; a row here is an origin
 * the club's owner allows to RECEIVE sign-in codes for its members, which
 * may be a site Duna never built or hosts. Mixing the two would let a domain
 * verification grant sign-in delivery, or a sign-in origin look like a
 * hosted site.
 *
 * - `connect_site_origins`: exact origins (`https://beachelite.org`), lower
 *   case, no path. Removing one stamps `removed_at` (history stays) and, in
 *   the same transaction, revokes its grants and sessions.
 * - `connect_site_grants`: a member's remembered "Continue" for one
 *   (person, organization, origin). Revoked with any of its sessions.
 * - `connect_authorization_codes`: one-time codes. Only a SHA-256 hash is
 *   stored; consumed by one conditional UPDATE.
 * - `connect_site_sessions`: one signed-in site session (the refresh family).
 * - `connect_refresh_tokens`: the family's refresh tokens, hashed; a token
 *   used twice (`rotated_at` already set) revokes the whole session.
 *
 * Additive only. Enumerations are varchar plus CHECK, as in the W3 files.
 */
import { sql } from "drizzle-orm";
import {
  check,
  index,
  pgTable,
  text,
  uniqueIndex,
  uuid,
  varchar,
} from "drizzle-orm/pg-core";
import { organizations, people } from "../schema";
import { at, createdAtColumn, updatedAtColumn } from "./_columns";

/** At most this many live origins per organization. */
export const CONNECT_MAX_ORIGINS_PER_ORGANIZATION = 10;

export const connectSiteOrigins = pgTable(
  "connect_site_origins",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    organizationId: uuid("organization_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    /** `scheme://host[:port]`, lower case, exactly as compared. */
    origin: varchar("origin", { length: 300 }).notNull(),
    addedByPersonId: uuid("added_by_person_id").references(() => people.id),
    addedAt: at("added_at").notNull().defaultNow(),
    removedByPersonId: uuid("removed_by_person_id").references(() => people.id),
    removedAt: at("removed_at"),
    updatedAt: updatedAtColumn(),
  },
  (table) => [
    uniqueIndex("connect_site_origins_live_unique")
      .on(table.organizationId, table.origin)
      .where(sql`${table.removedAt} IS NULL`),
    index("connect_site_origins_organization_idx").on(table.organizationId),
    check(
      "connect_site_origins_lower_check",
      sql`${table.origin} = lower(${table.origin})`,
    ),
    check(
      "connect_site_origins_scheme_check",
      sql`${table.origin} LIKE 'https://%' OR ${table.origin} LIKE 'http://localhost:%' OR ${table.origin} LIKE 'http://127.0.0.1:%'`,
    ),
  ],
);

export const connectSiteGrants = pgTable(
  "connect_site_grants",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    personId: uuid("person_id")
      .notNull()
      .references(() => people.id, { onDelete: "cascade" }),
    organizationId: uuid("organization_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    originId: uuid("origin_id")
      .notNull()
      .references(() => connectSiteOrigins.id, { onDelete: "cascade" }),
    grantedAt: at("granted_at").notNull().defaultNow(),
    revokedAt: at("revoked_at"),
    revokedReason: varchar("revoked_reason", { length: 32 }),
  },
  (table) => [
    uniqueIndex("connect_site_grants_live_unique")
      .on(table.personId, table.organizationId, table.originId)
      .where(sql`${table.revokedAt} IS NULL`),
    index("connect_site_grants_origin_idx").on(table.originId),
  ],
);

export const connectAuthorizationCodes = pgTable(
  "connect_authorization_codes",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    /** SHA-256 of the code, hex. The code itself is never stored. */
    codeHash: varchar("code_hash", { length: 64 }).notNull(),
    personId: uuid("person_id")
      .notNull()
      .references(() => people.id, { onDelete: "cascade" }),
    organizationId: uuid("organization_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    originId: uuid("origin_id")
      .notNull()
      .references(() => connectSiteOrigins.id, { onDelete: "cascade" }),
    grantId: uuid("grant_id")
      .notNull()
      .references(() => connectSiteGrants.id, { onDelete: "cascade" }),
    /** The exact `redirect_uri` the code was sent to. */
    redirectUri: text("redirect_uri").notNull(),
    /** PKCE S256 challenge (base64url, 43 characters). */
    codeChallenge: varchar("code_challenge", { length: 128 }).notNull(),
    expiresAt: at("expires_at").notNull(),
    consumedAt: at("consumed_at"),
    createdAt: createdAtColumn(),
  },
  (table) => [
    uniqueIndex("connect_authorization_codes_hash_unique").on(table.codeHash),
    index("connect_authorization_codes_expiry_idx").on(table.expiresAt),
  ],
);

export const connectSiteSessionRevokeReasons = [
  "signed-out",
  "member-revoked",
  "origin-removed",
  "refresh-reuse",
] as const;

export const connectSiteSessions = pgTable(
  "connect_site_sessions",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    personId: uuid("person_id")
      .notNull()
      .references(() => people.id, { onDelete: "cascade" }),
    organizationId: uuid("organization_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    originId: uuid("origin_id")
      .notNull()
      .references(() => connectSiteOrigins.id, { onDelete: "cascade" }),
    grantId: uuid("grant_id")
      .notNull()
      .references(() => connectSiteGrants.id, { onDelete: "cascade" }),
    /** Copied from the origin row so a token check needs no join. */
    origin: varchar("origin", { length: 300 }).notNull(),
    createdAt: createdAtColumn(),
    lastUsedAt: at("last_used_at").notNull().defaultNow(),
    /** Idle expiry: moved forward on every refresh. */
    expiresAt: at("expires_at").notNull(),
    revokedAt: at("revoked_at"),
    revokedReason: varchar("revoked_reason", { length: 32 }),
  },
  (table) => [
    index("connect_site_sessions_person_idx").on(table.personId),
    index("connect_site_sessions_grant_idx").on(table.grantId),
    index("connect_site_sessions_origin_idx").on(table.originId),
    check(
      "connect_site_sessions_reason_check",
      sql`${table.revokedReason} IS NULL OR ${table.revokedReason} IN ('signed-out', 'member-revoked', 'origin-removed', 'refresh-reuse')`,
    ),
  ],
);

export const connectRefreshTokens = pgTable(
  "connect_refresh_tokens",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    sessionId: uuid("session_id")
      .notNull()
      .references(() => connectSiteSessions.id, { onDelete: "cascade" }),
    /** SHA-256 of the token, hex. */
    tokenHash: varchar("token_hash", { length: 64 }).notNull(),
    createdAt: createdAtColumn(),
    /** Set when the token is exchanged; a second use is reuse. */
    rotatedAt: at("rotated_at"),
  },
  (table) => [
    uniqueIndex("connect_refresh_tokens_hash_unique").on(table.tokenHash),
    index("connect_refresh_tokens_session_idx").on(table.sessionId),
  ],
);
