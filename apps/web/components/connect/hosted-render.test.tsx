import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

import { AuthEntry } from "@/components/site/auth-entry";
import type { HostedClub } from "./club-context";
import { AuthorizeConfirm, AuthorizeError } from "./authorize-view";

const club: HostedClub = {
  slug: "beach-test",
  view: {
    name: "Beach Elite",
    themed: true,
    logo: "https://cdn.example/logo.svg",
    style: { "--club-fill": "#1F4E79" },
  },
  back: { href: "https://beachelite.org/", host: "beachelite.org" },
};

const params = {
  organization: "beach-test",
  redirectUri: "https://beachelite.org/cb?x=1",
  state: "s",
  codeChallenge: "E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM",
};

const noop = async () => {};

describe("club-themed hosted steps", () => {
  it("sign-in for a club: its logo and name, no Duna site chrome, a safe back link", () => {
    const html = renderToStaticMarkup(
      <AuthEntry
        club={club}
        mode="sign-in"
        returnTo="/clubs/beach-test/member"
      />,
    );
    expect(html).toContain("Sign in to Beach Elite");
    expect(html).toContain('src="https://cdn.example/logo.svg"');
    expect(html).toContain("Secured by Duna");
    expect(html).toContain('href="https://beachelite.org/"');
    expect(html).toContain("Back to beachelite.org");
    expect(html).toContain("--club-fill:#1F4E79");
    expect(html).not.toContain("Duna home");
    expect(html).not.toContain("auth__photo");
    expect(html).toContain(
      'href="/sign-in/start?returnTo=%2Fclubs%2Fbeach-test%2Fmember"',
    );
  });

  it("without a logo the club's name is the mark, never a broken image", () => {
    const html = renderToStaticMarkup(
      <AuthEntry
        club={{ ...club, view: { ...club.view, logo: undefined } }}
        mode="sign-up"
        returnTo="/app"
      />,
    );
    expect(html).toContain('<p class="hosted__name">Beach Elite</p>');
    expect(html).not.toContain("<img");
    expect(html).toContain("Join Beach Elite");
  });

  it("the plain Duna sign-in is unchanged without a club", () => {
    const html = renderToStaticMarkup(
      <AuthEntry mode="sign-in" returnTo="/app" />,
    );
    expect(html).toContain("Duna home");
    expect(html).toContain("auth__photo");
    expect(html).not.toContain("hosted");
    expect(html).not.toContain("Secured by Duna");
  });

  it("the confirmation names the club, the host and the person; back only to the validated site", () => {
    const html = renderToStaticMarkup(
      <AuthorizeConfirm
        cancelAction={noop}
        club={club}
        continueAction={noop}
        host="beachelite.org"
        params={params}
        personName="Mia Player"
      />,
    );
    expect(html).toContain("Continue to Beach Elite");
    expect(html).toContain("<strong>beachelite.org</strong>");
    expect(html).toContain("<strong>Mia Player</strong>");
    // The only link off duna.coach is the validated site.
    expect(html.match(/<a [^>]*href="https?:\/\/[^"]+"/g)).toEqual([
      '<a class="hosted__back" href="https://beachelite.org/"',
    ]);
  });

  it("an error for an unlisted site is themed but has no back link", () => {
    const html = renderToStaticMarkup(
      <AuthorizeError
        club={{ slug: club.slug, view: club.view }}
        problem="unregistered-redirect"
      />,
    );
    expect(html).toContain("Beach Elite");
    expect(html).not.toContain("Back to");
    const plain = renderToStaticMarkup(
      <AuthorizeError problem="unknown-organization" />,
    );
    expect(plain).toContain("Duna home");
  });
});
