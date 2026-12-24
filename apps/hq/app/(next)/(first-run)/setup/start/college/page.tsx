import { HQ_TERMS_VERSION } from "@duna/api";
import { isWorkOSAuthKitConfigured } from "@duna/api/workos-environment";
import { hqHref } from "@duna/core/hq-routes";
import { Button, NotConfigured } from "@duna/ui/tideline";
import { withAuth } from "@workos-inc/authkit-nextjs";
import type { Metadata } from "next";
import { CollegeSignUp } from "@/components/recruiting/college-sign-up";
import "@/components/recruiting/recruiting.css";
import { loadCollegeChoice } from "@/components/recruiting/recruiting-data";
import { getHqSession } from "@/components/shell/hq-session";

export const metadata: Metadata = { title: "Set up a college account" };
export const dynamic = "force-dynamic";

const publicWebUrl =
  process.env.NEXT_PUBLIC_WEB_URL?.replace(/\/$/, "") ??
  process.env.NEXT_PUBLIC_DUNA_WEB_URL?.replace(/\/$/, "") ??
  "https://duna.coach";

/**
 * A college coach's way in: pick the school, ask to join its account or
 * start one, and land in Recruiting. `?college=` arrives chosen, from the
 * public Recruiting page.
 */
export default async function CollegeSetupPage({
  searchParams,
}: {
  readonly searchParams: Promise<{ readonly college?: string }>;
}) {
  const [{ college }, session] = await Promise.all([
    searchParams,
    getHqSession(),
  ]);
  const configured = isWorkOSAuthKitConfigured();
  const back = `${hqHref("setupStartCollege")}${college ? `?college=${encodeURIComponent(college)}` : ""}`;
  const head = (
    <header className="setup-first__head">
      <h1 className="td-display setup-first__title">
        Recruit for your college
      </h1>
      <p className="setup-first__lead">
        Find players, keep favorites and see where they play next. It is free,
        and it takes about a minute.
      </p>
    </header>
  );
  if (configured && session.access === "none") {
    return (
      <div className="setup-first">
        {head}
        <p className="setup-quiet">
          Use your school email if you have one. We can confirm you faster.
        </p>
        <div className="recruit-waiting__actions">
          <Button
            href={`/sign-up?returnTo=${encodeURIComponent(back)}`}
            variant="primary"
          >
            Create your account
          </Button>
          <Button
            href={`/sign-in?returnTo=${encodeURIComponent(back)}`}
            variant="secondary"
          >
            Sign in
          </Button>
        </div>
      </div>
    );
  }
  const email = configured ? (await withAuth()).user?.email : undefined;
  return (
    <div className="setup-first">
      {head}
      {configured ? null : (
        <NotConfigured
          feature="Creating a college account"
          message="Signing in isn't switched on here yet. You can look around, but nothing is saved."
          title="This is a preview"
        />
      )}
      <CollegeSignUp
        canCreate={configured}
        email={email}
        initialCollege={college ? await loadCollegeChoice(college) : undefined}
        privacyUrl={`${publicWebUrl}/legal/privacy`}
        termsUrl={`${publicWebUrl}/legal/hq-terms`}
        termsVersion={HQ_TERMS_VERSION}
      />
    </div>
  );
}
