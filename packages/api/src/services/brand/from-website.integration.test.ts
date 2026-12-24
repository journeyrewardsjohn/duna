/**
 * What becomes of a logo and a photo a club kept from its website, against a
 * real schema. No network: the site's files are made here.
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

import { resolveClubLogo } from "@duna/tideline-core";
import sharp from "sharp";
import {
  applyAllMigrations,
  createCatalogTestDatabase,
} from "../../catalog-booking.test-support";
import {
  advanceSetupRun,
  applySetupProposals,
  decideSetupProposal,
  listSetupProposals,
  type SetupRunDependencies,
  startSetupRun,
} from "../setup";
import { emptySetupExtraction } from "../setup/extraction-schema";
import { loadPublicOrganizationStorefront } from "../../catalog-service";
import { finishWebsiteIdentities } from "./from-website";
import { createMemoryBrandStorage } from "./storage";
import { drawWebsiteLogo, type FetchedImage } from "./website-images";

const { pg, db } = createCatalogTestDatabase();
state.db = db;
const org = "61000000-0000-4000-8000-000000000001";
const owner = "62000000-0000-4000-8000-000000000001";
const site = "https://harbor.example.com";
const now = new Date("2026-12-01T12:00:00.000Z");
const later = (minutes: number) => new Date(now.getTime() + minutes * 60_000);

const mark = (width: number, height: number, color: string, ground?: string) =>
  sharp({
    create: {
      width: width + 80,
      height: height + 80,
      channels: 4,
      background: ground ?? { r: 0, g: 0, b: 0, alpha: 0 },
    },
  })
    .composite([
      {
        input: { create: { width, height, channels: 4, background: color } },
        left: 40,
        top: 40,
      },
    ])
    .png()
    .toBuffer();

let video: string | undefined;
let files: Record<string, FetchedImage>;
const fetchImage = vi.fn(
  async (url: string): Promise<FetchedImage> =>
    files[url] ?? { ok: false, reason: "gone" },
);
const ok = (bytes: Buffer): FetchedImage => ({
  ok: true,
  bytes: new Uint8Array(bytes),
});
let storage = createMemoryBrandStorage();
const finish = (at = now) =>
  finishWebsiteIdentities({
    storage,
    now: at,
    cardProviderKey: "fake",
    fetchImage,
  });

const deps: SetupRunDependencies = {
  reader: {
    read: async (url) => ({
      finalUrl: url,
      statusCode: 200,
      markdown: "Harbor Volleyball plays indoor volleyball in the harbor.",
      links: [],
      branding: {
        logo: `${site}/logo.png`,
        icon: `${site}/icon.png`,
        photo: `${site}/team.jpg`,
        video,
        colors: { primary: "#0B5D7A", accent: "#F2C14E" },
      },
    }),
    readRobots: async () => undefined,
  },
  extractor: async () => emptySetupExtraction,
  resolveHost: async () => ["151.101.1.1"],
  schedule: () => {},
  clock: () => now,
};

async function read() {
  const run = await startSetupRun({
    organizationId: org,
    personId: owner,
    request: { sourceKind: "website", sourceUrl: site },
    now,
    deps,
  });
  await advanceSetupRun(run.id, deps);
  return listSetupProposals({ organizationId: org, runId: run.id });
}

async function keepAll() {
  const { proposals } = await read();
  for (const proposal of proposals)
    await decideSetupProposal({
      organizationId: org,
      personId: owner,
      decision: { proposalId: proposal.id, decision: "kept" },
      now,
    });
  await applySetupProposals({
    organizationId: org,
    personId: owner,
    runId: proposals[0]!.runId,
    idempotencyKey: crypto.randomUUID(),
    requestId: "test",
    now,
  });
  return proposals.map((proposal) => proposal.fieldKey).sort();
}

const theme = async () => (await db.query.organizationThemes.findFirst())!;
const cards = async () => db.query.organizationCardBackgrounds.findMany();

beforeAll(() => applyAllMigrations(pg), 180_000);
afterAll(() => pg.close());
beforeEach(async () => {
  storage = createMemoryBrandStorage();
  fetchImage.mockClear();
  video = undefined;
  files = {
    [`${site}/logo.png`]: ok(await mark(900, 200, "#0B1E3A")),
    [`${site}/icon.png`]: ok(await mark(400, 400, "#0B1E3A")),
    [`${site}/team.jpg`]: ok(
      await sharp({
        create: { width: 1600, height: 900, channels: 3, background: "#456" },
      })
        .jpeg()
        .toBuffer(),
    ),
  };
  await pg.exec(`
    TRUNCATE organizations, people CASCADE;
    INSERT INTO organizations (id, slug, name, currency, timezone, country_code, volleyball_types)
      VALUES ('${org}', 'harbor-test', 'Harbor Test', 'USD', 'America/Denver', 'US', '{indoor}');
    INSERT INTO people (id, display_name, handle) VALUES ('${owner}', 'Owner', 'owner-setup');
    INSERT INTO organization_memberships (organization_id, person_id, role)
      VALUES ('${org}', '${owner}', 'owner');
  `);
});

describe("a club's identity from its website", () => {
  it("fills the logos, the club photo and starts the card video", async () => {
    expect(await keepAll()).toEqual(
      expect.arrayContaining([
        "identity.colors",
        "identity.logo",
        "identity.photo",
      ]),
    );
    expect(await finish()).toEqual({ finished: 2, cards: 1 });

    const saved = await theme();
    expect(Object.keys(saved.logoSet ?? {}).sort()).toEqual([
      "square-dark",
      "square-light",
      "wide-dark",
      "wide-light",
    ]);
    // A dark logo stays clear on white and is given a light ground on dark.
    expect(
      resolveClubLogo(saved.logoSet!, { shape: "wide", ground: "light" })?.entry
        .backing,
    ).toBe("transparent");
    expect(
      resolveClubLogo(saved.logoSet!, { shape: "square", ground: "dark" })
        ?.entry.backing,
    ).toBe("light");
    expect(saved.palette.primary).toBe("#0B5D7A");
    expect(saved.publishedAt).toEqual(now);
    expect(saved.heroMediaType).toBe("image");
    expect(saved.heroMediaUrl).toMatch(/^https:\/\/storage\.duna\.test\//);
    const [card] = await cards();
    expect(card).toMatchObject({
      status: "queued",
      motionStyle: "abstract-colour",
      publishedAt: null,
    });
    expect(card!.inspirationAssetIds).toHaveLength(1);
    expect(card!.brandSnapshot.colors).toEqual(["#0B5D7A", "#F2C14E"]);
    expect(card!.brandSnapshot.logoUrl).toBeTruthy();

    // Done once, and a second read of the same site finds nothing new.
    expect(await finish(later(1))).toEqual({ finished: 0, cards: 0 });
    expect(
      (await read()).proposals.filter((row) => row.category === "identity"),
    ).toEqual([]);
  });

  it("puts a kept video on the page with the photo in front of it", async () => {
    const film = new Uint8Array(64);
    film.set(new TextEncoder().encode("ftypisom"), 4);
    files[`${site}/film.mp4`] = { ok: true, bytes: film };
    video = `${site}/film.mp4`;
    await keepAll();
    expect(await theme()).toMatchObject({
      heroMediaType: "video",
      heroMediaUrl: `${site}/film.mp4`,
      heroPosterUrl: `${site}/team.jpg`,
    });
    expect((await finish()).finished).toBe(3);
    const saved = await theme();
    expect(saved.heroMediaType).toBe("video");
    expect(saved.heroMediaUrl).toMatch(/storage\.duna\.test.*\.mp4/);
    expect(saved.heroPosterUrl).toMatch(/storage\.duna\.test.*\.jpg/);
    expect((await cards())[0]!.inspirationAssetIds).toHaveLength(1);
  });

  it("shows the photo when the video can't be used", async () => {
    video = `${site}/gone.mp4`;
    await keepAll();
    await finish();
    const saved = await theme();
    expect(saved.heroMediaType).toBe("image");
    expect(saved.heroMediaUrl).toMatch(/storage\.duna\.test.*\.jpg/);
    expect(saved.heroPosterUrl).toBeNull();
  });

  it("asks again while the site is down, then lets go of the address", async () => {
    await keepAll();
    files[`${site}/logo.png`] = { ok: false, reason: "unreachable" };
    // The photo is in; the card waits for the logo.
    expect(await finish()).toEqual({ finished: 1, cards: 0 });
    expect((await theme()).logoUrl).toBe(`${site}/logo.png`);
    expect(await finish(later(61))).toEqual({ finished: 1, cards: 1 });
    expect((await theme()).logoUrl).toBeNull();
    expect((await finish(later(62))).finished).toBe(0);
  });

  it("never replaces a logo somebody saved since", async () => {
    await keepAll();
    await pg.query(
      `UPDATE organization_themes SET logo_url = 'https://storage.duna.test/own.png'`,
    );
    await finish();
    expect((await theme()).logoUrl).toBe("https://storage.duna.test/own.png");
    expect(fetchImage).not.toHaveBeenCalledWith(
      `${site}/logo.png`,
      expect.anything(),
    );
  });

  it("puts the club's own words from its identity on its page", async () => {
    await keepAll();
    await pg.exec(`
      UPDATE organization_themes SET tagline = 'An older line', profile_summary = 'Kept';
      INSERT INTO organization_profiles (organization_id, tagline, about)
        VALUES ('${org}', 'Indoor volleyball by the harbor', '')
        ON CONFLICT (organization_id)
        DO UPDATE SET tagline = EXCLUDED.tagline, about = EXCLUDED.about`);
    const page = await loadPublicOrganizationStorefront("harbor-test");
    expect(page?.theme).toMatchObject({
      tagline: "Indoor volleyball by the harbor",
      profileSummary: "Kept",
    });
  });
});

describe("drawing a logo", () => {
  const slots = async (bytes: Buffer) =>
    (await drawWebsiteLogo(new Uint8Array(bytes))).map(
      ({ slot, backing }) => `${slot} ${backing}`,
    );

  it("gives a light logo a dark ground where the page is white", async () => {
    expect(await slots(await mark(300, 300, "#FFFFFF"))).toEqual([
      "square-dark transparent",
      "square-light dark",
    ]);
  });
  it("keeps the ground a logo came on", async () => {
    expect(await slots(await mark(300, 300, "#FFFFFF", "#101010"))).toEqual([
      "square-light dark",
    ]);
  });
  it("draws an SVG, and refuses what is not a logo", async () => {
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100" width="100" height="100"><circle cx="50" cy="50" r="40" fill="#0B1E3A"/></svg>`;
    expect(await slots(Buffer.from(svg))).toHaveLength(2);
    expect(await slots(Buffer.from("<html></html>"))).toEqual([]);
    expect(await slots(await mark(16, 16, "#0B1E3A"))).toEqual([]);
  });
});
