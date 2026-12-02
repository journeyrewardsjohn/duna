import { describe, expect, it } from "vitest";
import { backLinkFor, hostedClubRoute } from "./hosted-model";

describe("backLinkFor", () => {
  it("only ever links to a listed, validated origin", () => {
    expect(
      backLinkFor("https://beachelite.org", ["https://beachelite.org"]),
    ).toEqual({ href: "https://beachelite.org/", host: "beachelite.org" });
    expect(
      backLinkFor("https://evil.example", ["https://beachelite.org"]),
    ).toBeUndefined();
    expect(backLinkFor(undefined, ["https://beachelite.org"])).toBeUndefined();
    expect(
      backLinkFor("https://beachelite.org/path", [
        "https://beachelite.org/path",
      ]),
    ).toBeUndefined();
  });
});

describe("hostedClubRoute", () => {
  it("reads the club from the member link and the authorize request", () => {
    expect(hostedClubRoute("/clubs/beach-test/member?to=plans")).toEqual({
      kind: "member",
      slug: "beach-test",
    });
    expect(
      hostedClubRoute(
        "/connect/authorize?organization=beach-test&redirect_uri=https%3A%2F%2Fbeachelite.org%2Fcb&state=s",
      ),
    ).toEqual({
      kind: "connect",
      slug: "beach-test",
      redirectUri: "https://beachelite.org/cb",
    });
  });

  it("reads a club name that ends in capitals and digits", () => {
    expect(
      hostedClubRoute("/clubs/beach-test-X3N0ZSW4/member?to=wallet"),
    ).toEqual({ kind: "member", slug: "beach-test-X3N0ZSW4" });
    expect(
      hostedClubRoute(
        "/connect/authorize?organization=beach-test-X3N0ZSW4&redirect_uri=https%3A%2F%2Fbeachelite.org%2Fcb&state=s",
      ),
    ).toEqual({
      kind: "connect",
      slug: "beach-test-X3N0ZSW4",
      redirectUri: "https://beachelite.org/cb",
    });
  });

  it("is nothing for any other page", () => {
    for (const path of ["/app", "/clubs/beach-test", "/events/x", "/connect"]) {
      expect(hostedClubRoute(path), path).toBeUndefined();
    }
  });
});
