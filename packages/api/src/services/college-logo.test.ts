import { describe, expect, it } from "vitest";
import {
  collegeLogoResponse,
  type FetchFile,
  findCollegeLogo,
  iconLinks,
} from "./college-logo";

/** The start of a PNG: the signature and a header with its size. */
function png(width: number, height: number): Uint8Array {
  const bytes = Buffer.alloc(64);
  Buffer.from("89504e470d0a1a0a0000000d49484452", "hex").copy(bytes);
  bytes.writeUInt32BE(width, 16);
  bytes.writeUInt32BE(height, 20);
  return new Uint8Array(bytes);
}
const web = (files: Record<string, string | Uint8Array>) => {
  const asked: string[] = [];
  const fetchFile: FetchFile = async (url) => {
    asked.push(url);
    const file = files[url];
    return file
      ? {
          ok: true,
          url,
          bytes: typeof file === "string" ? Buffer.from(file) : file,
        }
      : { ok: false, reason: "gone" };
  };
  return { asked, fetchFile };
};
const STANFORD = "us-stanford-university";
const request = (path = "") =>
  new Request(`https://duna.example.test/api/college-logo/x${path}`);

describe("a school's mark", () => {
  it("takes the icon made for phones before a browser tab's", () => {
    expect(
      iconLinks(
        `<link rel="shortcut icon" href="/favicon.ico">
         <link rel="icon" sizes="32x32" href="/small.png">
         <link rel="icon" sizes="192x192" href="/big.png">
         <link rel="mask-icon" href="/mask.svg">
         <link sizes=180x180 rel=apple-touch-icon href=/touch.png?a=1&amp;b=2>
         <link rel="stylesheet" href="/site.css">`,
        "https://www.stanford.edu/home/",
      ),
    ).toEqual([
      "https://www.stanford.edu/touch.png?a=1&b=2",
      "https://www.stanford.edu/big.png",
    ]);
  });

  it("is only a square picture, whatever the file is called", async () => {
    const page = `<link rel="apple-touch-icon" href="/a.png">
      <link rel="icon" sizes="512x512" href="/b.png">
      <link rel="icon" sizes="96x96" href="/c.png">`;
    const { fetchFile } = web({
      "https://www.stanford.edu/": page,
      "https://www.stanford.edu/a.png": "<svg onload=alert(1)>",
      "https://www.stanford.edu/b.png": png(600, 120),
      "https://www.stanford.edu/c.png": png(96, 96),
    });
    const logo = await findCollegeLogo(STANFORD, fetchFile);
    expect(logo).toMatchObject({ contentType: "image/png" });
  });

  it("asks only schools in the catalog, at their own address", async () => {
    const { asked, fetchFile } = web({});
    for (const [id, status] of [
      ["us-not-a-school", 204],
      ["../../etc", 404],
      ["evil.example", 404],
    ] as const) {
      const answer = await collegeLogoResponse(request(), id, fetchFile);
      expect(answer.status).toBe(status);
    }
    expect(
      (await collegeLogoResponse(request("?x=1"), STANFORD, fetchFile)).status,
    ).toBe(400);
    expect(asked).toEqual([]);
    const none = await collegeLogoResponse(request(), STANFORD, fetchFile);
    expect(none.status).toBe(204);
    expect(none.headers.get("cache-control")).toContain("max-age=86400");
    expect(asked).toEqual([
      "https://www.stanford.edu/",
      "https://stanford.edu/",
    ]);
  });

  it("is sent as a picture and nothing else", async () => {
    const { fetchFile } = web({
      "https://www.stanford.edu/": "<html></html>",
      "https://www.stanford.edu/apple-touch-icon.png": png(180, 180),
    });
    const answer = await collegeLogoResponse(request(), STANFORD, fetchFile);
    expect(answer.status).toBe(200);
    expect(answer.headers.get("content-type")).toBe("image/png");
    expect(answer.headers.get("x-content-type-options")).toBe("nosniff");
  });
});
