/**
 * The stream allow-list through its procedures, in demo mode (no database):
 * Super Admin only on the server, confirmed and reasoned, idempotent, and
 * only display names reach the public.
 */
import { isAllowedStreamHost, type PersonRole } from "@duna/core";
import { demoOrganization } from "@duna/core/demo";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createApiContext, type ApiActor } from "../context";
import { scopesForRoles } from "../role-scopes";
import { createCaller } from "../router";
import {
  loadStreamHostRules,
  resetDemoStreamHosts,
} from "../services/stream-hosts";

const now = new Date("2026-11-30T20:00:00.000Z");
const key = () => crypto.randomUUID();
const reason = "The league streams its finals on this service.";

/** A new person per test: the change limit is counted per person. */
let personId = crypto.randomUUID();

function actor(roles: PersonRole[]): ApiActor {
  return {
    personId,
    displayName: "Test person",
    roles,
    organizationId: demoOrganization.id,
    scopes: [...scopesForRoles(roles)],
    ageBand: "adult",
    isDemo: true,
  };
}
const api = (roles?: PersonRole[]) =>
  createCaller(
    createApiContext({
      actor: roles ? actor(roles) : undefined,
      now,
      useDemoActor: roles !== undefined,
    }),
  );
const staff = () => api(["super-admin"]).admin.streamHosts;

beforeEach(() => {
  vi.stubEnv("DATABASE_URL", "");
  vi.stubEnv("NEXT_PUBLIC_DEMO_MODE", "true");
  resetDemoStreamHosts();
  personId = crypto.randomUUID();
});
afterEach(() => vi.unstubAllEnvs());

describe("admin.streamHosts", () => {
  it("lists the owner's five services with their hosts", async () => {
    const list = await staff().list();
    expect(list.services).toEqual([
      "AVP",
      "Cloudflare Stream",
      "Vimeo",
      "Volleyball World",
      "YouTube",
    ]);
    expect(list.items.map((item) => item.hostPattern)).toEqual(
      expect.arrayContaining([
        "youtube.com",
        "www.youtube.com",
        "m.youtube.com",
        "youtu.be",
        "youtube-nocookie.com",
        "*.cloudflarestream.com",
        "watch.cloudflarestream.com",
        "*.videodelivery.net",
        "vimeo.com",
        "player.vimeo.com",
        "volleyballworld.com",
        "www.volleyballworld.com",
        "tv.volleyballworld.com",
        "avp.com",
        "www.avp.com",
      ]),
    );
    expect(list.items.every((item) => item.active)).toBe(true);
  });

  it.each([
    ["a signed-out visitor", undefined, "UNAUTHORIZED"],
    ["a player", ["player"], "FORBIDDEN"],
    ["a club owner", ["owner"], "FORBIDDEN"],
    ["a club manager", ["manager"], "FORBIDDEN"],
    ["a platform admin who is not Super Admin", ["admin"], "FORBIDDEN"],
  ] as const)("refuses %s on every procedure", async (_who, roles, code) => {
    const hosts = api(roles ? [...roles] : undefined).admin.streamHosts;
    const id = "5712ea11-0000-4000-8000-000000000001";
    const base = { reason, confirmed: true as const };
    for (const call of [
      () => hosts.list(),
      () =>
        hosts.add({
          ...base,
          hostPattern: "streams.example.org",
          service: "Example",
          mode: "open-outside",
          idempotencyKey: key(),
        }),
      () => hosts.remove({ ...base, id, idempotencyKey: key() }),
      () =>
        hosts.setActive({ ...base, id, active: false, idempotencyKey: key() }),
    ]) {
      await expect(call()).rejects.toMatchObject({ code });
    }
    expect((await staff().list()).items).toHaveLength(17);
  });

  it("adds a host once, however often the same request arrives", async () => {
    const input = {
      hostPattern: " Streams.Example.ORG ",
      service: "Example  Streams",
      mode: "open-outside" as const,
      reason,
      confirmed: true as const,
      idempotencyKey: key(),
    };
    const first = await staff().add(input);
    expect(first).toMatchObject({
      hostPattern: "streams.example.org",
      service: "Example Streams",
      active: true,
      changed: true,
    });
    // The same key replays the same answer; a new key finds it already there.
    expect(await staff().add(input)).toEqual(first);
    expect(
      await staff().add({ ...input, idempotencyKey: key() }),
    ).toMatchObject({ id: first.id, changed: false });
    const list = await staff().list();
    expect(
      list.items.filter((item) => item.hostPattern === "streams.example.org"),
    ).toEqual([
      expect.objectContaining({
        id: first.id,
        mode: "open-outside",
        embedTemplate: null,
        addedByName: "Test person",
      }),
    ]);
    expect(list.services).toContain("Example Streams");
    // The same key with different input is refused, not applied.
    await expect(
      staff().add({ ...input, service: "Something else" }),
    ).rejects.toMatchObject({ code: "CONFLICT" });
    // The same host a different way: refused, remove it first.
    await expect(
      staff().add({ ...input, service: "Other", idempotencyKey: key() }),
    ).rejects.toMatchObject({ code: "CONFLICT" });
  });

  it("needs a confirmation and a reason", async () => {
    const input = {
      hostPattern: "streams.example.org",
      service: "Example",
      mode: "open-outside" as const,
      reason,
      confirmed: true as const,
      idempotencyKey: key(),
    };
    await expect(
      staff().add({ ...input, confirmed: false as unknown as true }),
    ).rejects.toMatchObject({ code: "BAD_REQUEST" });
    await expect(
      staff().add({ ...input, reason: "because" }),
    ).rejects.toMatchObject({ code: "BAD_REQUEST" });
    const id = (await staff().list()).items[0]!.id;
    await expect(
      staff().remove({
        id,
        reason: "no",
        confirmed: true,
        idempotencyKey: key(),
      }),
    ).rejects.toMatchObject({ code: "BAD_REQUEST" });
    await expect(
      staff().setActive({
        id,
        active: false,
        reason,
        confirmed: undefined as unknown as true,
        idempotencyKey: key(),
      }),
    ).rejects.toMatchObject({ code: "BAD_REQUEST" });
  });

  it.each([
    ["https://evil.example/", "open-outside", undefined],
    ["evil.example/path", "open-outside", undefined],
    ["evil.example:8443", "open-outside", undefined],
    ["user@evil.example", "open-outside", undefined],
    ["*.com", "open-outside", undefined],
    ["*.github.io", "open-outside", undefined],
    ["127.0.0.1", "open-outside", undefined],
    ["xn--80ak6aa92e.com", "open-outside", undefined],
    ["уoutube.com", "open-outside", undefined],
    ["streams.example.org.", "open-outside", undefined],
    // Embedding needs a template built around {id}.
    ["streams.example.org", "embed", undefined],
    ["streams.example.org", "embed", "https://streams.example.org/embed"],
    ["streams.example.org", "embed", "javascript:alert('{id}')"],
    ["streams.example.org", "embed", "https://streams.example.org/{id}?u={id}"],
  ] as const)(
    "refuses to add %s (%s, %s)",
    async (hostPattern, mode, embedTemplate) => {
      await expect(
        staff().add({
          hostPattern,
          service: "Example",
          mode,
          embedTemplate,
          reason,
          confirmed: true,
          idempotencyKey: key(),
        }),
      ).rejects.toMatchObject({ code: "BAD_REQUEST" });
      expect((await staff().list()).items).toHaveLength(17);
    },
  );

  it("an embedding host plays through its template, built from the parsed id only", async () => {
    await staff().add({
      hostPattern: "streams.example.org",
      service: "Example",
      mode: "embed",
      embedTemplate: "https://player.example.org/embed/{id}",
      reason,
      confirmed: true,
      idempotencyKey: key(),
    });
    const rules = await loadStreamHostRules();
    expect(
      isAllowedStreamHost(
        "https://streams.example.org/live/final-court-1?autoplay=1",
        rules,
      ),
    ).toMatchObject({
      allowed: true,
      service: "Example",
      mode: "embed",
      embedUrl: "https://player.example.org/embed/final-court-1",
    });
    expect(
      isAllowedStreamHost("https://streams.example.org.evil.test/x", rules),
    ).toMatchObject({ allowed: false, reason: "host-not-allowed" });
  });

  it("turning a service off stops its links, and on brings them back", async () => {
    const vimeo = (await staff().list()).items.filter(
      (item) => item.service === "Vimeo",
    );
    for (const host of vimeo) {
      expect(
        await staff().setActive({
          id: host.id,
          active: false,
          reason,
          confirmed: true,
          idempotencyKey: key(),
        }),
      ).toMatchObject({ active: false, removed: false, changed: true });
    }
    const off = await staff().list();
    expect(off.services).not.toContain("Vimeo");
    expect(off.items.filter((item) => item.service === "Vimeo")).toHaveLength(
      2,
    );
    expect(
      isAllowedStreamHost(
        "https://vimeo.com/76979871",
        await loadStreamHostRules(),
      ),
    ).toMatchObject({ allowed: false, reason: "host-not-allowed" });
    expect((await api().public.live.streamServices()).services).not.toContain(
      "Vimeo",
    );
    // Already off: nothing changes.
    expect(
      await staff().setActive({
        id: vimeo[0]!.id,
        active: false,
        reason,
        confirmed: true,
        idempotencyKey: key(),
      }),
    ).toMatchObject({ changed: false });
    await staff().setActive({
      id: vimeo.find((host) => host.hostPattern === "vimeo.com")!.id,
      active: true,
      reason,
      confirmed: true,
      idempotencyKey: key(),
    });
    expect(
      isAllowedStreamHost(
        "https://vimeo.com/76979871",
        await loadStreamHostRules(),
      ),
    ).toMatchObject({ allowed: true, service: "Vimeo" });
  });

  it("removes a host once; it leaves the list and cannot be switched back on", async () => {
    const avp = (await staff().list()).items.find(
      (item) => item.hostPattern === "www.avp.com",
    )!;
    const input = {
      id: avp.id,
      reason,
      confirmed: true as const,
      idempotencyKey: key(),
    };
    expect(await staff().remove(input)).toMatchObject({
      removed: true,
      active: false,
      changed: true,
    });
    expect(
      await staff().remove({ ...input, idempotencyKey: key() }),
    ).toMatchObject({ removed: true, changed: false });
    expect(
      (await staff().list()).items.map((item) => item.hostPattern),
    ).not.toContain("www.avp.com");
    await expect(
      staff().setActive({ ...input, active: true, idempotencyKey: key() }),
    ).rejects.toMatchObject({ code: "NOT_FOUND" });
    await expect(
      staff().remove({
        ...input,
        id: "00000000-0000-4000-8000-000000000000",
        idempotencyKey: key(),
      }),
    ).rejects.toMatchObject({ code: "NOT_FOUND" });
    expect(
      isAllowedStreamHost(
        "https://www.avp.com/watch",
        await loadStreamHostRules(),
      ),
    ).toMatchObject({ allowed: false });
    // The bare host is its own row and still accepted.
    expect(
      isAllowedStreamHost("https://avp.com/watch", await loadStreamHostRules()),
    ).toMatchObject({ allowed: true, service: "AVP" });
  });
});

describe("public.live.streamServices", () => {
  it("gives anyone the display names and nothing else", async () => {
    const result = await api().public.live.streamServices();
    expect(result).toEqual({
      services: [
        "AVP",
        "Cloudflare Stream",
        "Vimeo",
        "Volleyball World",
        "YouTube",
      ],
    });
    expect(JSON.stringify(result)).not.toMatch(/\.com|\.net|https|addedBy/);
  });
});
