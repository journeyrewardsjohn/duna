import { describe, expect, it } from "vitest";
import {
  assertBrandMediaPath,
  assertCourtMediaPath,
  assertEventMediaPath,
  assertPlayerMediaPath,
  assertProfessionalEventMediaPath,
  assertVenueMediaPath,
  createBrandMediaPath,
  createCourtMediaPath,
  createEventMediaPath,
  createPlayerMediaPath,
  createProfessionalEventMediaPath,
  createVenueMediaPath,
  inferMediaKindFromUrl,
  validateEventMediaInput,
} from "./media-storage";

const organizationId = "10000000-0000-4000-8000-000000000001";
const identifier = "20000000-0000-4000-8000-000000000002";

describe("event media storage", () => {
  it("accepts optimized images and large-video multipart candidates", () => {
    expect(
      validateEventMediaInput({
        fileName: "cover.webp",
        contentType: "image/webp",
        size: 1_200_000,
      }),
    ).toMatchObject({
      extension: "webp",
      kind: "image",
      maxBytes: 15_000_000,
    });
    expect(
      validateEventMediaInput({
        fileName: "event.mp4",
        contentType: "video/mp4",
        size: 120_000_000,
      }),
    ).toMatchObject({
      extension: "mp4",
      kind: "video",
      maxBytes: 250_000_000,
    });
  });

  it("rejects unsupported and oversized uploads", () => {
    expect(() =>
      validateEventMediaInput({
        fileName: "event.svg",
        contentType: "image/svg+xml",
        size: 1_000,
      }),
    ).toThrow("Use a JPEG");
    expect(() =>
      validateEventMediaInput({
        fileName: "huge.mov",
        contentType: "video/quicktime",
        size: 250_000_001,
      }),
    ).toThrow("Videos must be smaller");
  });

  it("infers hosted hero media without asking operators for a type", () => {
    expect(inferMediaKindFromUrl("https://cdn.test/club-hero.WEBM")).toBe(
      "video",
    );
    expect(
      inferMediaKindFromUrl("https://images.test/render?id=hero&format=avif"),
    ).toBe("image");
    expect(inferMediaKindFromUrl("https://cdn.test/asset-without-format")).toBe(
      undefined,
    );
  });

  it("keeps every object inside its organization UUID path", () => {
    const pathname = createEventMediaPath(
      organizationId,
      "image/jpeg",
      identifier,
    );
    expect(pathname).toBe(`events/${organizationId}/${identifier}.jpg`);
    expect(() =>
      assertEventMediaPath(pathname, organizationId, "jpg"),
    ).not.toThrow();
    expect(() =>
      assertEventMediaPath(
        `events/${organizationId}/../outside.jpg`,
        organizationId,
        "jpg",
      ),
    ).toThrow("destination is invalid");

    const professionalPath = createProfessionalEventMediaPath(
      organizationId,
      "image/jpeg",
      identifier,
    );
    expect(professionalPath).toBe(
      `professional-events/${organizationId}/${identifier}.jpg`,
    );
    expect(() =>
      assertProfessionalEventMediaPath(professionalPath, organizationId, "jpg"),
    ).not.toThrow();
    expect(() =>
      assertProfessionalEventMediaPath(
        `professional-events/${organizationId}/../outside.jpg`,
        organizationId,
        "jpg",
      ),
    ).toThrow("destination is invalid");

    const venuePath = createVenueMediaPath(
      organizationId,
      "image/webp",
      identifier,
    );
    expect(venuePath).toBe(`venues/${organizationId}/${identifier}.webp`);
    expect(() =>
      assertVenueMediaPath(venuePath, organizationId, "webp"),
    ).not.toThrow();
    expect(() =>
      createVenueMediaPath(organizationId, "video/mp4", identifier),
    ).toThrow("safe venue image path");

    const courtPath = createCourtMediaPath(
      organizationId,
      "image/png",
      identifier,
    );
    expect(courtPath).toBe(`courts/${organizationId}/${identifier}.png`);
    expect(() =>
      assertCourtMediaPath(courtPath, organizationId, "png"),
    ).not.toThrow();
    expect(() =>
      assertCourtMediaPath(
        `courts/${organizationId}/../outside.png`,
        organizationId,
        "png",
      ),
    ).toThrow("destination is invalid");
    expect(() =>
      createCourtMediaPath(organizationId, "video/mp4", identifier),
    ).toThrow("safe court image path");

    const brandPath = createBrandMediaPath(
      organizationId,
      "video/mp4",
      identifier,
    );
    expect(brandPath).toBe(`brand/${organizationId}/${identifier}.mp4`);
    expect(() =>
      assertBrandMediaPath(brandPath, organizationId, "mp4"),
    ).not.toThrow();
    expect(() =>
      assertBrandMediaPath(
        `brand/${organizationId}/../outside.mp4`,
        organizationId,
        "mp4",
      ),
    ).toThrow("destination is invalid");
  });
});

describe("player media storage", () => {
  it("keeps a club's player films under that club", () => {
    const path = createPlayerMediaPath(organizationId, "video/mp4", identifier);
    expect(path).toBe(`players/${organizationId}/${identifier}.mp4`);
    expect(() =>
      assertPlayerMediaPath(path, organizationId, "mp4"),
    ).not.toThrow();
    expect(() => assertPlayerMediaPath(path, identifier, "mp4")).toThrow();
    expect(() => assertPlayerMediaPath(path, organizationId, "webp")).toThrow();
  });
});
