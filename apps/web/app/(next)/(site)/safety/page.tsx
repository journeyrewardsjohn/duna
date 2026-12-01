import "../pages.css";

import type { Metadata } from "next";
import Link from "@/components/site/site-link";
import { EditorialPage } from "@/components/site/editorial";
import { siteOgImage } from "@/components/site/og";

const title = "Safety on Duna";
const description =
  "How Duna protects players: minors private by default with verified guardians, coach trust in distinct layers, and human review where context matters.";
const ogImage = siteOgImage({
  title: "Protected by structure.",
  eyebrow: "Trust and safety",
  concept: "club",
});

export const metadata: Metadata = {
  title: "Safety",
  description,
  alternates: {
    canonical: "/safety",
    types: { "text/markdown": "/safety.md" },
  },
  openGraph: {
    title,
    description,
    url: "/safety",
    siteName: "Duna",
    type: "website",
    images: [{ url: ogImage, width: 1200, height: 630, alt: title }],
  },
  twitter: {
    card: "summary_large_image",
    title,
    description,
    images: [ogImage],
  },
};

/** Safety (`/safety`): how the product protects people, in the site's language. */
export default function SafetyPage() {
  return (
    <EditorialPage
      id="safety-title"
      lead="Safety is server-enforced product behavior, not a policy page people have to remember."
      title="Protected by structure."
    >
      <h2>Minors are private by default.</h2>
      <p>
        Guardianship is a verified relationship. Guardians sign, pay, see the
        right activity, and receive a copy of every coach-to-minor message.
        Under-13 profiles are never public.
      </p>
      <h2>Coaches earn trust in layers.</h2>
      <p>
        Identity, annual background checks, certification status, verified
        playing history, and attended-session reviews all stay distinct so a
        badge means exactly what it says.
      </p>
      <h2>Human review where context matters.</h2>
      <p>
        Rating integrity, content reports, match disputes, and money-movement
        risk produce evidence-rich queues. Duna never turns a model signal into
        automatic punishment.
      </p>
      <p>
        The rules that go with this are in the{" "}
        <Link className="site-lnk" href="/legal">
          Legal center
        </Link>
        .
      </p>
    </EditorialPage>
  );
}
