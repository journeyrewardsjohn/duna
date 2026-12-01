import { encodeQr, type QrErrorCorrection } from "@duna/tideline-core";
import { describe, expect, it } from "vitest";
import { decodeQrImage, decodeQrMatrix } from "./qr-decode";

const pass = "DP17ZK3M9QW2X4N8RTV5B6C0DEFGH000000A1B2C3D4E5F6G";
const legacy = `duna:member:v1:${"a1b2c3d4".repeat(8)}`;

/** Draws a code into an RGBA frame: scaled, turned, on a grey desk. */
function draw(
  text: string,
  options: {
    scale?: number;
    degrees?: number;
    width?: number;
    height?: number;
    mirror?: boolean;
    level?: QrErrorCorrection;
    /** Perspective: how much smaller the far edge is (0 = flat on). */
    tilt?: number;
  } = {},
) {
  const {
    scale = 7,
    degrees = 0,
    width = 480,
    height = 420,
    mirror = false,
    level = "M",
    tilt = 0,
  } = options;
  const matrix = encodeQr(text, level);
  const rgba = new Uint8ClampedArray(width * height * 4);
  const angle = (degrees * Math.PI) / 180;
  const cos = Math.cos(angle);
  const sin = Math.sin(angle);
  const half = (matrix.size * scale) / 2;
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const sx = mirror ? width - 1 - x : x;
      const dx = sx + 0.5 - width / 2;
      const dy = y + 0.5 - height / 2;
      // Back-rotate into the code's own frame, then undo the tilt (a true
      // perspective: both axes shrink towards the far edge).
      const flatU = dx * cos + dy * sin;
      const flatV = -dx * sin + dy * cos;
      const depth = 1 - tilt * (flatV / (half * 2));
      const u = flatU / depth;
      const v = flatV / depth;
      const mx = Math.floor((u + half) / scale);
      const my = Math.floor((v + half) / scale);
      const quiet = 3;
      let value = 96; // the desk
      if (
        mx >= -quiet &&
        my >= -quiet &&
        mx < matrix.size + quiet &&
        my < matrix.size + quiet
      ) {
        const inside =
          mx >= 0 && my >= 0 && mx < matrix.size && my < matrix.size;
        value = inside && matrix.modules[my * matrix.size + mx] ? 18 : 240;
      }
      const at = (y * width + x) * 4;
      rgba[at] = value;
      rgba[at + 1] = value;
      rgba[at + 2] = value;
      rgba[at + 3] = 255;
    }
  }
  return { rgba, width, height };
}

describe("reading a module grid", () => {
  it("reads back what the encoder drew, at every level and many lengths", () => {
    for (const level of ["L", "M", "Q", "H"] as const) {
      for (const text of [
        "A",
        pass,
        legacy,
        "https://duna.coach/waivers/complete?organizationId=10000000-0000-4000-8000-000000000001&waiverDocumentId=d0240000-0000-4000-8000-000000000200&subjectPersonId=10000000-0000-4000-8000-000000000014",
        "Olá, ça va? 🏐".repeat(9),
      ]) {
        const matrix = encodeQr(text, level);
        expect(decodeQrMatrix(matrix.modules, matrix.size)).toBe(text);
      }
    }
  });

  it("corrects damaged modules", () => {
    const matrix = encodeQr(pass, "M");
    const modules = [...matrix.modules];
    // A smudge across the data area: 5 x 5 modules flipped.
    for (let y = 14; y < 19; y += 1) {
      for (let x = 14; x < 19; x += 1) {
        modules[y * matrix.size + x] = !modules[y * matrix.size + x];
      }
    }
    expect(decodeQrMatrix(modules, matrix.size)).toBe(pass);
  });

  it("answers nothing for a grid that is too damaged or not a code", () => {
    const matrix = encodeQr(pass, "L");
    const wrecked = matrix.modules.map((dark, index) =>
      index % 3 === 0 ? !dark : dark,
    );
    expect(decodeQrMatrix(wrecked, matrix.size)).toBeUndefined();
    expect(decodeQrMatrix(new Array(21 * 21).fill(false), 21)).toBeUndefined();
    expect(decodeQrMatrix([], 20)).toBeUndefined();
  });
});

describe("reading a camera frame", () => {
  it("reads a pass held straight", () => {
    const frame = draw(pass);
    expect(decodeQrImage(frame.rgba, frame.width, frame.height)).toBe(pass);
  });

  it("reads it turned, small, large and upside down", () => {
    for (const options of [
      { degrees: 9 },
      { degrees: -17, scale: 6 },
      { degrees: 90 },
      { degrees: 180, scale: 5 },
      { degrees: 33, scale: 4 },
      { scale: 10, width: 640, height: 480 },
    ]) {
      const frame = draw(pass, options);
      expect(
        decodeQrImage(frame.rgba, frame.width, frame.height),
        JSON.stringify(options),
      ).toBe(pass);
    }
  });

  it("reads a tilted pass, a mirrored one and the earlier credential", () => {
    for (const tilt of [0.06, 0.12, 0.2, 0.3]) {
      const tilted = draw(pass, { tilt, degrees: 5 });
      expect(
        decodeQrImage(tilted.rgba, tilted.width, tilted.height),
        `tilt ${tilt}`,
      ).toBe(pass);
    }
    const mirrored = draw(pass, { mirror: true, degrees: 8 });
    expect(decodeQrImage(mirrored.rgba, mirrored.width, mirrored.height)).toBe(
      pass,
    );
    const old = draw(legacy, { scale: 6, degrees: -6 });
    expect(decodeQrImage(old.rgba, old.width, old.height)).toBe(legacy);
  });

  it("answers nothing for a frame with no code in it", () => {
    const width = 320;
    const height = 240;
    const rgba = new Uint8ClampedArray(width * height * 4);
    for (let i = 0; i < width * height; i += 1) {
      const value = (i * 37 + (i >> 6) * 91) % 255;
      rgba.set([value, value, value, 255], i * 4);
    }
    expect(decodeQrImage(rgba, width, height)).toBeUndefined();
    expect(decodeQrImage(new Uint8ClampedArray(16), 2, 2)).toBeUndefined();
  });
});
