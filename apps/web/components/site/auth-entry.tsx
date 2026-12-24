import { legalDocument } from "@duna/core/legal-documents";
import { Icon } from "@duna/ui/tideline";
import Image from "next/image";
import { SiteBrand } from "@/components/site/brand";
import Link from "@/components/site/site-link";
import type { HostedClub } from "@/components/connect/club-context";
import { HostedFrame } from "@/components/connect/hosted-frame";
import type { CatalogPurchaseAuthContext } from "@/lib/catalog-auth";

type AuthContext = {
  readonly title: string;
  readonly description: string;
};

/** Why the person is here, when the page they came from tells us. */
function contextFor(
  returnTo: string,
  purchaseContext?: CatalogPurchaseAuthContext,
): AuthContext | undefined {
  if (purchaseContext) {
    return {
      title: "Continue where you left off.",
      description: `Sign in or create a free Duna account, and we'll pick up your purchase of ${purchaseContext.productTitle} from ${purchaseContext.organizationName} and take you straight to secure payment. Nothing has been charged yet.`,
    };
  }
  if (returnTo.startsWith("/app/checkout/")) {
    return {
      title: "Finish your registration.",
      description:
        "A free Duna account keeps your place, payment, and team details together from the first serve onward.",
    };
  }
  if (returnTo.startsWith("/app/venues/")) {
    return {
      title: "Reserve your time on sand.",
      description:
        "Create a free Duna account to book this court, keep the details handy, and manage the people playing with you.",
    };
  }
  if (returnTo.startsWith("/events/")) {
    return {
      title: "Make this event yours.",
      description:
        "A free Duna account saves your place, keeps event details close, and connects your schedule to your team.",
    };
  }
  if (returnTo.startsWith("/players/")) {
    return {
      title: "Follow the game from here.",
      description:
        "Create a free Duna account to follow this player and keep the matches, results, and community you care about close.",
    };
  }
  if (returnTo.startsWith("/clubs/")) {
    return {
      title: "Make this purchase yours.",
      description:
        "A free Duna account keeps your club purchases, credits, bookings, and upcoming play together in one place.",
    };
  }
}

/**
 * Sign in and sign up. A white page with one headline and one dark button;
 * the photograph sits beside it under the night-court wash, with the brand
 * line on glass. The button hands off to the identity provider: Duna never
 * shows a password field.
 */
export function AuthEntry({
  mode,
  purchaseContext,
  returnTo,
  club,
}: {
  readonly mode: "sign-in" | "sign-up";
  readonly purchaseContext?: CatalogPurchaseAuthContext;
  readonly returnTo: string;
  /** A club sent the person here (its member link or Connect): its theme. */
  readonly club?: HostedClub;
}) {
  if (club)
    return <ClubAuthEntry club={club} mode={mode} returnTo={returnTo} />;
  const signingUp = mode === "sign-up";
  const checkoutContext =
    purchaseContext &&
    returnTo.startsWith("/clubs/") &&
    returnTo.includes("/products/")
      ? purchaseContext
      : undefined;
  const context = contextFor(returnTo, checkoutContext);
  const primaryHref = `/${mode}/start?returnTo=${encodeURIComponent(returnTo)}`;
  const alternateSearch = new URLSearchParams({ returnTo });
  if (checkoutContext) {
    alternateSearch.set("product", checkoutContext.productTitle);
    alternateSearch.set("organization", checkoutContext.organizationName);
  }
  const alternateHref = `${signingUp ? "/sign-in" : "/sign-up"}?${alternateSearch.toString()}`;

  return (
    <main className="auth">
      <section className="auth__panel">
        <SiteBrand className="site-brand auth__brand" />
        <div className="auth__body">
          <h1 className="auth__title">
            {context?.title ??
              (signingUp
                ? "Start with your game."
                : "Pick up where you left off.")}
          </h1>
          <p className="auth__lead">
            {context?.description ??
              (signingUp
                ? "Create one secure profile for play, bookings, ratings, and the people who make the game yours."
                : "Your bookings, profile, wallet, and match history are ready when you are.")}
          </p>
          <a className="auth__primary" href={primaryHref}>
            {checkoutContext
              ? signingUp
                ? "Create account and continue"
                : "Sign in and continue"
              : signingUp
                ? "Create my Duna account"
                : context
                  ? "Continue to your next step"
                  : "Continue to Duna"}
            <Icon name="chevron-right" size="control" />
          </a>
          {signingUp ? <SignUpTerms className="auth__terms" /> : null}
          <p className="auth__secure">
            <Icon name="key" size="inline" />
            <span>Secure authentication · Duna never sees your password</span>
          </p>
          <p className="auth__alternate">
            {signingUp ? "Already have an account?" : "New to Duna?"}{" "}
            <Link href={alternateHref}>
              {checkoutContext
                ? signingUp
                  ? "Sign in instead"
                  : "Create a free account"
                : signingUp
                  ? "Sign in"
                  : "Create one"}
            </Link>
          </p>
        </div>
      </section>

      <aside aria-hidden className="auth__photo">
        <Image
          alt=""
          fill
          priority
          sizes="(min-width: 900px) 50vw, 100vw"
          src="/media/brand/duna-home-rally-v3.webp"
        />
        <div className="auth__glass">
          <p className="auth__line">Meet you at the net.</p>
          <p className="auth__sub">
            One account for every game, club and court.
          </p>
        </div>
      </aside>
    </main>
  );
}

/** What creating an account agrees to. Marketing is asked for separately. */
function SignUpTerms({ className }: { readonly className: string }) {
  return (
    <p className={className}>
      By creating an account you agree to the{" "}
      <Link href={legalDocument("terms").path}>Terms of Service</Link> and
      confirm you have read the{" "}
      <Link href={legalDocument("privacy").path}>Privacy Policy</Link>. Under
      18, a parent or guardian agrees with you. The terms send most disputes to
      individual arbitration, and you can opt out within 30 days.
    </p>
  );
}

/**
 * Sign in or sign up for a club (CONNECT, Part 3): the club's frame, its
 * name in the headline, one button to Duna's secure sign-in and back here.
 * The identity provider's own screen that follows is Duna's, not the
 * club's; the page after it is the club's again.
 */
function ClubAuthEntry({
  club,
  mode,
  returnTo,
}: {
  readonly club: HostedClub;
  readonly mode: "sign-in" | "sign-up";
  readonly returnTo: string;
}) {
  const signingUp = mode === "sign-up";
  const name = club.view.name;
  const search = new URLSearchParams({ returnTo }).toString();
  return (
    <HostedFrame club={club}>
      <h1 className="hosted__title">
        {signingUp ? `Join ${name}` : `Sign in to ${name}`}
      </h1>
      <p className="hosted__lead">
        {signingUp
          ? `Create your account for ${name}: bookings, credits and membership in one place.`
          : `Your bookings, credits and membership at ${name} are ready when you are.`}
      </p>
      <div className="hosted__actions">
        <a className="hosted__primary" href={`/${mode}/start?${search}`}>
          {signingUp ? "Create account" : "Continue"}
          <Icon name="chevron-right" size="control" />
        </a>
      </div>
      {signingUp ? <SignUpTerms className="hosted__terms" /> : null}
      <p className="hosted__alternate">
        {signingUp ? "Already have an account? " : "New here? "}
        <Link href={`${signingUp ? "/sign-in" : "/sign-up"}?${search}`}>
          {signingUp ? "Sign in" : "Create an account"}
        </Link>
      </p>
    </HostedFrame>
  );
}
