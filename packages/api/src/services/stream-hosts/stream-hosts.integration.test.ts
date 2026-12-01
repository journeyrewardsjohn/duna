/**
 * The stream allow-list against a real schema (every migration applied to an
 * in-memory Postgres): the seed the migration writes, and each change with
 * its audit row.
 */
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

const state = vi.hoisted(() => ({ db: null as unknown }));
vi.mock("@duna/db", async (importOriginal) => ({
  ...(await importOriginal<object>()),
  getDatabase: () => state.db,
  getTransactionalDatabase: () => state.db,
  isDatabaseConfigured: () => true,
}));

import { defaultStreamHostRules, isAllowedStreamHost } from "@duna/core";
import {
  applyAllMigrations,
  createCatalogTestDatabase,
} from "../../catalog-booking.test-support";
import {
  addStreamHost,
  changeStreamHost,
  listStreamHosts,
  loadStreamHostRules,
  loadStreamServiceNames,
  type StreamHostWriter,
} from "./index";

const { pg, db } = createCatalogTestDatabase();
state.db = db;

const staff = "13000000-0000-4000-8000-0000000000a1";
const now = new Date("2026-11-30T20:00:00.000Z");
const reason = "The league streams its finals on this service.";
const writer = (): StreamHostWriter => ({
  personId: staff,
  displayName: "Dana Staff",
  requestId: crypto.randomUUID(),
  ipAddress: "198.51.100.7",
  now,
});

async function audits(entityId: string) {
  const result = await pg.query<{
    action: string;
    reason: string;
    actor_person_id: string;
  }>(
    `select action, reason, actor_person_id from audit_log where entity_type = 'stream_allowed_host' and entity_id = $1 order by created_at, action`,
    [entityId],
  );
  return result.rows;
}

beforeAll(async () => {
  vi.stubEnv("DUNA_DATA_SOURCE", "");
  await applyAllMigrations(pg);
  await pg.exec(
    `INSERT INTO people (id, display_name, handle, profile_claim_status) VALUES ('${staff}', 'Dana Staff', 'dana-staff', 'claimed')`,
  );
}, 120_000);

afterAll(async () => {
  vi.unstubAllEnvs();
  await pg.close();
});

describe("stream allow-list on the database", () => {
  it("starts from the owner's list, written by the migration", async () => {
    const list = await listStreamHosts();
    expect(
      list.items
        .map((item) => ({
          hostPattern: item.hostPattern,
          service: item.service,
          mode: item.mode,
          embedTemplate: item.embedTemplate,
        }))
        .sort((a, b) => a.hostPattern.localeCompare(b.hostPattern)),
    ).toEqual(
      defaultStreamHostRules
        .map((rule) => ({ ...rule }))
        .sort((a, b) => a.hostPattern.localeCompare(b.hostPattern)),
    );
    expect(list.items.every((item) => item.active && !item.addedByName)).toBe(
      true,
    );
    expect(await loadStreamServiceNames()).toEqual([
      "AVP",
      "Cloudflare Stream",
      "Vimeo",
      "Volleyball World",
      "YouTube",
    ]);
    expect(
      isAllowedStreamHost(
        "https://youtu.be/dQw4w9WgXcQ",
        await loadStreamHostRules(),
      ),
    ).toMatchObject({ allowed: true, service: "YouTube", mode: "embed" });
  });

  it("adds a host once, with who added it and an audit row", async () => {
    const input = {
      hostPattern: "Streams.Example.org",
      service: "Example Streams",
      mode: "embed" as const,
      embedTemplate: "https://player.example.org/embed/{id}",
      reason,
      confirmed: true as const,
      idempotencyKey: crypto.randomUUID(),
    };
    const added = await addStreamHost(writer(), input);
    expect(added).toMatchObject({
      hostPattern: "streams.example.org",
      changed: true,
    });
    expect(await addStreamHost(writer(), input)).toMatchObject({
      id: added.id,
      changed: false,
    });
    await expect(
      addStreamHost(writer(), { ...input, mode: "open-outside" }),
    ).rejects.toMatchObject({ code: "CONFLICT" });
    expect(
      (await listStreamHosts()).items.find((item) => item.id === added.id),
    ).toMatchObject({
      addedByName: "Dana Staff",
      addedAt: now.toISOString(),
      embedTemplate: "https://player.example.org/embed/{id}",
    });
    expect(await audits(added.id)).toEqual([
      { action: "stream_host.added", reason, actor_person_id: staff },
    ]);
  });

  it("turns a host off and on, logging only real changes", async () => {
    const host = (await listStreamHosts()).items.find(
      (item) => item.hostPattern === "avp.com",
    )!;
    const off = { id: host.id, reason, to: { active: false } } as const;
    expect(await changeStreamHost(writer(), off)).toMatchObject({
      active: false,
      changed: true,
    });
    expect(await changeStreamHost(writer(), off)).toMatchObject({
      changed: false,
    });
    expect(
      isAllowedStreamHost("https://avp.com/watch", await loadStreamHostRules()),
    ).toMatchObject({ allowed: false, reason: "host-not-allowed" });
    await changeStreamHost(writer(), { ...off, to: { active: true } });
    expect((await audits(host.id)).map((row) => row.action)).toEqual([
      "stream_host.activated",
      "stream_host.deactivated",
    ]);
  });

  it("removes a host but keeps its row, who removed it and when; it can be added again", async () => {
    const host = (await listStreamHosts()).items.find(
      (item) => item.hostPattern === "www.avp.com",
    )!;
    const remove = { id: host.id, reason, to: "removed" } as const;
    expect(await changeStreamHost(writer(), remove)).toMatchObject({
      removed: true,
      changed: true,
    });
    expect(await changeStreamHost(writer(), remove)).toMatchObject({
      removed: true,
      changed: false,
    });
    await expect(
      changeStreamHost(writer(), { ...remove, to: { active: true } }),
    ).rejects.toMatchObject({ code: "NOT_FOUND" });
    const kept = await pg.query<{
      active: boolean;
      removed_by_person_id: string;
      removed_at: Date;
    }>(
      `select active, removed_by_person_id, removed_at from stream_allowed_hosts where id = $1`,
      [host.id],
    );
    expect(kept.rows[0]).toMatchObject({
      active: false,
      removed_by_person_id: staff,
    });
    expect(new Date(kept.rows[0]!.removed_at).toISOString()).toBe(
      now.toISOString(),
    );
    expect(
      (await listStreamHosts()).items.map((item) => item.hostPattern),
    ).not.toContain("www.avp.com");
    expect((await audits(host.id)).map((row) => row.action)).toEqual([
      "stream_host.removed",
    ]);
    const again = await addStreamHost(writer(), {
      hostPattern: "www.avp.com",
      service: "AVP",
      mode: "open-outside",
      reason,
      confirmed: true,
      idempotencyKey: crypto.randomUUID(),
    });
    expect(again.changed).toBe(true);
    expect(again.id).not.toBe(host.id);
  });

  it("the table itself refuses a mixed-case host and an embed without a template", async () => {
    await expect(
      pg.exec(
        `insert into stream_allowed_hosts (host_pattern, display_name, play_mode) values ('Evil.example', 'Evil', 'open-outside')`,
      ),
    ).rejects.toThrow(/stream_allowed_hosts_pattern_lower_check/);
    await expect(
      pg.exec(
        `insert into stream_allowed_hosts (host_pattern, display_name, play_mode) values ('evil.example', 'Evil', 'embed')`,
      ),
    ).rejects.toThrow(/stream_allowed_hosts_embed_template_check/);
    await expect(
      pg.exec(
        `insert into stream_allowed_hosts (host_pattern, display_name, play_mode) values ('vimeo.com', 'Vimeo again', 'open-outside')`,
      ),
    ).rejects.toThrow(/stream_allowed_hosts_live_pattern_unique/);
  });
});
