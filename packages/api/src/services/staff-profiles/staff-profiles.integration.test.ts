/**
 * Staff profiles against a real schema (every migration applied to an
 * in-memory Postgres): who may change a member's photo and gallery, that
 * media stays inside its club and member folder, that each item lands in the
 * club media library and survives its removal from the gallery, the player
 * link rules (only the member starts one; only the player account confirms
 * it; never a junior) and what a public coach page may show.
 */
import {
  afterAll,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";

const state = vi.hoisted(() => ({ db: null as unknown }));
vi.mock("@duna/db", async (importOriginal) => ({
  ...(await importOriginal<object>()),
  getDatabase: () => state.db,
  getTransactionalDatabase: () => state.db,
  isDatabaseConfigured: () => true,
}));

import {
  applyAllMigrations,
  createCatalogTestDatabase,
} from "../../catalog-booking.test-support";
import {
  addStaffMedia,
  confirmStaffLink,
  loadClubMediaLibrary,
  loadPublicCoachShowcase,
  loadStaffLinkInvitation,
  loadStaffPortraitUrls,
  loadStaffShowcase,
  removeStaffMedia,
  reorderStaffMedia,
  setStaffPortrait,
  startStaffPlayerLink,
  staffMediaPath,
  unlinkStaffPlayer,
  updateStaffMedia,
  type StaffProfileViewer,
} from "./index";

const { pg, db } = createCatalogTestDatabase();
state.db = db;

const club = "15000000-0000-4000-8000-0000000000c1";
const otherClub = "15000000-0000-4000-8000-0000000000c2";
const coach = "15000000-0000-4000-8000-0000000000a1";
const manager = "15000000-0000-4000-8000-0000000000a2";
const frontDesk = "15000000-0000-4000-8000-0000000000a3";
const coachOther = "15000000-0000-4000-8000-0000000000a4";
const junior = "15000000-0000-4000-8000-0000000000a5";
const now = new Date("2026-12-07T18:00:00.000Z");

const coachScopes = ["members:read", "sessions:read"];
const managerScopes = ["members:read", "members:write"];

function viewer(
  personId: string,
  scopes: readonly string[],
  organizationId = club,
): StaffProfileViewer {
  return {
    personId,
    scopes,
    organizationId,
    requestId: crypto.randomUUID(),
    ipAddress: "198.51.100.9",
    now,
  };
}

let coachProfile = "";

function file(
  staffProfileId: string,
  options: { organizationId?: string; type?: string; ext?: string } = {},
) {
  const path = staffMediaPath(
    options.organizationId ?? club,
    staffProfileId,
    options.type ?? "image/webp",
  );
  return {
    url: `https://storage.duna.test/${path}`,
    contentType: options.type ?? "image/webp",
    bytes: 120_000,
    width: 1200,
    height: 800,
  };
}

beforeAll(async () => {
  vi.stubEnv("DUNA_DATA_SOURCE", "");
  await applyAllMigrations(pg);
  await pg.exec(`
    INSERT INTO people (id, display_name, handle, profile_claim_status, profile_visibility) VALUES
      ('${coach}', 'Cora Coach', 'cora-coach', 'claimed', 'public'),
      ('${manager}', 'Mo Manager', 'mo-manager', 'claimed', 'private'),
      ('${frontDesk}', 'Fran Desk', 'fran-desk', 'claimed', 'private'),
      ('${coachOther}', 'Cora Plays', 'cora-plays', 'claimed', 'public');
    INSERT INTO people (id, display_name, handle, profile_claim_status, is_minor, age_band) VALUES
      ('${junior}', 'Jun Ior', 'jun-ior', 'claimed', true, 'teen');
    INSERT INTO organizations (id, slug, name, currency, timezone) VALUES
      ('${club}', 'tide-club', 'Tide Club', 'USD', 'America/Los_Angeles'),
      ('${otherClub}', 'other-club', 'Other Club', 'USD', 'America/Los_Angeles');
    INSERT INTO organization_staff_profiles (organization_id, person_id, staff_role) VALUES
      ('${club}', '${coach}', 'coach'),
      ('${club}', '${manager}', 'manager'),
      ('${club}', '${frontDesk}', 'front-desk'),
      ('${club}', '${junior}', 'coach');
    INSERT INTO ratings (person_id, discipline, mu, phi, sigma, display, confidence, current_52_week_peak, rated_matches, last_result_at)
      VALUES ('${coachOther}', 'beach-2s', 1500, 80, 0.06, 4.25, 'Reliable', 4.4, 31, '2026-11-30T00:00:00Z');
  `);
  const result = await pg.query<{ id: string }>(
    `SELECT id FROM organization_staff_profiles WHERE person_id = '${coach}'`,
  );
  coachProfile = result.rows[0]!.id;
}, 120_000);

afterAll(async () => {
  vi.unstubAllEnvs();
  await pg.close();
});

beforeEach(async () => {
  await pg.exec(`
    DELETE FROM organization_staff_media;
    DELETE FROM organization_staff_player_links;
  `);
});

describe("photo and gallery", () => {
  it("lets the coach change their own photo, and lands it in the media library", async () => {
    await setStaffPortrait(viewer(coach, coachScopes), {
      personId: coach,
      ...file(coachProfile),
    });
    const showcase = await loadStaffShowcase(viewer(coach, coachScopes), coach);
    expect(showcase.portrait?.url).toContain(`/staff/${club}/${coachProfile}/`);
    expect(showcase.canEdit).toBe(true);
    const library = await pg.query<{ kind: string; subject: string }>(
      `SELECT kind, subject_staff_profile_id AS subject FROM organization_brand_assets WHERE organization_id = '${club}' AND url = '${showcase.portrait!.url}'`,
    );
    expect(library.rows).toEqual([
      { kind: "library-image", subject: coachProfile },
    ]);
    expect((await loadStaffPortraitUrls(club)).get(coachProfile)).toBe(
      showcase.portrait!.url,
    );
  });

  it("lets a manager change any coach's photo, but not a front desk colleague", async () => {
    await setStaffPortrait(viewer(manager, managerScopes), {
      personId: coach,
      ...file(coachProfile),
    });
    await expect(
      setStaffPortrait(viewer(frontDesk, ["members:read"]), {
        personId: coach,
        ...file(coachProfile),
      }),
    ).rejects.toMatchObject({ code: "FORBIDDEN" });
  });

  it("keeps one current photo when it is replaced", async () => {
    await setStaffPortrait(viewer(coach, coachScopes), {
      personId: coach,
      ...file(coachProfile),
    });
    const second = file(coachProfile);
    await setStaffPortrait(viewer(coach, coachScopes), {
      personId: coach,
      ...second,
    });
    const showcase = await loadStaffShowcase(viewer(coach, coachScopes), coach);
    expect(showcase.portrait?.url).toBe(second.url);
  });

  it("refuses media outside this club and member's folder or outside Duna storage", async () => {
    await expect(
      addStaffMedia(viewer(coach, coachScopes), {
        personId: coach,
        kind: "playing",
        showOnProfile: false,
        showsMinors: false,
        ...file(coachProfile, { organizationId: otherClub }),
      }),
    ).rejects.toMatchObject({ code: "FORBIDDEN" });
    await expect(
      addStaffMedia(viewer(coach, coachScopes), {
        personId: coach,
        kind: "playing",
        showOnProfile: false,
        showsMinors: false,
        ...file(coachProfile),
        url: `https://elsewhere.example/staff/${club}/${coachProfile}/${crypto.randomUUID()}.webp`,
      }),
    ).rejects.toMatchObject({ code: "FORBIDDEN" });
    // A person of another club can't reach this member at all.
    await expect(
      loadStaffShowcase(viewer(manager, managerScopes, otherClub), coach),
    ).rejects.toMatchObject({ code: "NOT_FOUND" });
  });

  it("orders, edits and removes items; removal keeps the library row", async () => {
    const a = await addStaffMedia(viewer(coach, coachScopes), {
      personId: coach,
      kind: "playing",
      caption: "Finals, Hermosa",
      showOnProfile: true,
      showsMinors: false,
      ...file(coachProfile),
    });
    const b = await addStaffMedia(viewer(coach, coachScopes), {
      personId: coach,
      kind: "coaching",
      showOnProfile: true,
      showsMinors: true,
      ...file(coachProfile, { type: "video/mp4" }),
    });
    expect(b.mediaType).toBe("video");
    // Juniors in it: never public, whatever was asked.
    expect(b.showOnProfile).toBe(false);
    await expect(
      updateStaffMedia(viewer(coach, coachScopes), {
        personId: coach,
        mediaId: b.id,
        showOnProfile: true,
      }),
    ).rejects.toMatchObject({ code: "BAD_REQUEST" });

    await reorderStaffMedia(viewer(coach, coachScopes), {
      personId: coach,
      order: [b.id, a.id],
    });
    let showcase = await loadStaffShowcase(viewer(coach, coachScopes), coach);
    expect(showcase.gallery.map((item) => item.id)).toEqual([b.id, a.id]);

    await updateStaffMedia(viewer(manager, managerScopes), {
      personId: coach,
      mediaId: a.id,
      caption: "Semis, Hermosa",
    });
    await removeStaffMedia(viewer(coach, coachScopes), {
      personId: coach,
      mediaId: a.id,
    });
    showcase = await loadStaffShowcase(viewer(coach, coachScopes), coach);
    expect(showcase.gallery.map((item) => item.id)).toEqual([b.id]);
    const library = await pg.query<{ caption: string; removed: unknown }>(
      `SELECT caption, removed_at AS removed FROM organization_brand_assets WHERE id = '${a.libraryAssetId}'`,
    );
    expect(library.rows).toEqual([
      { caption: "Semis, Hermosa", removed: null },
    ]);
    const listed = await loadClubMediaLibrary(club, {
      personId: coach,
      publicOnly: true,
    });
    // Still reusable after leaving the gallery; the clip with juniors is not.
    expect(listed.items.map((item) => item.id)).toContain(a.libraryAssetId);
    expect(listed.items.map((item) => item.id)).not.toContain(b.libraryAssetId);
    expect(listed.items[0]?.subject?.displayName).toBe("Cora Coach");
    expect(
      (await loadClubMediaLibrary(otherClub, { publicOnly: false })).items,
    ).toEqual([]);
    const audit = await pg.query<{ count: string }>(
      `SELECT count(*) FROM audit_log WHERE action LIKE 'staff-profile.media.%' AND organization_id = '${club}'`,
    );
    expect(Number(audit.rows[0]!.count)).toBeGreaterThanOrEqual(4);
  });
});

describe("player link", () => {
  it("links at once when the member is the player", async () => {
    const result = await startStaffPlayerLink(viewer(coach, coachScopes), {
      personId: coach,
      account: "same",
    });
    expect(result).toEqual({ state: "linked" });
    const showcase = await loadStaffShowcase(
      viewer(manager, managerScopes),
      coach,
    );
    expect(showcase.playerLink).toMatchObject({
      state: "linked",
      method: "same-person",
      player: { handle: "cora-coach" },
    });
  });

  it("never lets a manager attach someone's player account", async () => {
    await expect(
      startStaffPlayerLink(viewer(manager, managerScopes), {
        personId: coach,
        account: "same",
      }),
    ).rejects.toMatchObject({ code: "FORBIDDEN" });
    await expect(
      startStaffPlayerLink(viewer(manager, managerScopes), {
        personId: coach,
        account: "other",
      }),
    ).rejects.toMatchObject({ code: "FORBIDDEN" });
  });

  it("asks the other account to confirm, once, and shows its rating", async () => {
    const started = await startStaffPlayerLink(viewer(coach, coachScopes), {
      personId: coach,
      account: "other",
    });
    if (started.state !== "pending") throw new Error("expected pending");
    const token = started.confirmUrl.split("/").pop()!;
    const stored = await pg.query<{ token_hash: string }>(
      `SELECT token_hash FROM organization_staff_player_links`,
    );
    expect(stored.rows[0]!.token_hash).not.toContain(token);

    const confirmer = { personId: coachOther, requestId: "r1", now };
    expect(await loadStaffLinkInvitation(confirmer, token)).toMatchObject({
      state: "pending",
      organizationName: "Tide Club",
      staffDisplayName: "Cora Coach",
    });
    await confirmStaffLink(confirmer, token);
    await expect(confirmStaffLink(confirmer, token)).rejects.toMatchObject({
      code: "NOT_FOUND",
    });
    const showcase = await loadStaffShowcase(viewer(coach, coachScopes), coach);
    expect(showcase.playerLink).toMatchObject({
      state: "linked",
      method: "confirmed",
      player: {
        handle: "cora-plays",
        rating: { display: 4.25, ratedMatches: 31 },
      },
    });

    await unlinkStaffPlayer(viewer(manager, managerScopes), coach);
    expect(
      (await loadStaffShowcase(viewer(coach, coachScopes), coach)).playerLink,
    ).toEqual({ state: "none" });
  });

  it("refuses a junior's player account", async () => {
    const started = await startStaffPlayerLink(viewer(coach, coachScopes), {
      personId: coach,
      account: "other",
    });
    if (started.state !== "pending") throw new Error("expected pending");
    const token = started.confirmUrl.split("/").pop()!;
    await expect(
      confirmStaffLink({ personId: junior, requestId: "r2", now }, token),
    ).rejects.toMatchObject({ code: "FORBIDDEN" });
    await expect(
      startStaffPlayerLink(viewer(junior, coachScopes), {
        personId: junior,
        account: "same",
      }),
    ).rejects.toMatchObject({ code: "FORBIDDEN" });
  });
});

describe("public coach page", () => {
  it("shows only chosen items without juniors, and a public player card", async () => {
    await addStaffMedia(viewer(coach, coachScopes), {
      personId: coach,
      kind: "playing",
      showOnProfile: true,
      showsMinors: false,
      ...file(coachProfile),
    });
    await addStaffMedia(viewer(coach, coachScopes), {
      personId: coach,
      kind: "coaching",
      showOnProfile: false,
      showsMinors: false,
      ...file(coachProfile),
    });
    await startStaffPlayerLink(viewer(coach, coachScopes), {
      personId: coach,
      account: "same",
    });
    const shown = await loadPublicCoachShowcase({
      organizationId: club,
      personId: coach,
      now,
    });
    expect(shown.gallery).toHaveLength(1);
    expect(shown.player?.profileUrl).toContain("/players/cora-coach");
  });

  it("shows nothing of a junior team member", async () => {
    const shown = await loadPublicCoachShowcase({
      organizationId: club,
      personId: junior,
      now,
    });
    expect(shown).toEqual({ portraitUrl: null, gallery: [], player: null });
  });
});
