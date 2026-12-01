import "../../../pages.css";
import "../features.css";

import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { FeaturePage } from "@/components/site/features/feature-page";
import { clubFeatures, findClubFeature } from "@/lib/club-features";
import { absolutePublicUrl, serializeJsonLd } from "@/lib/pro-seo";

interface ClubFeatureRouteProps {
  readonly params: Promise<{ readonly slug: string[] }>;
}

export const dynamicParams = false;

export function generateStaticParams() {
  return clubFeatures.map((feature) => ({ slug: feature.key.split("/") }));
}

export async function generateMetadata({
  params,
}: ClubFeatureRouteProps): Promise<Metadata> {
  const { slug } = await params;
  const feature = findClubFeature(slug);
  if (!feature) return {};
  return {
    title: `${feature.navLabel} for volleyball clubs`,
    description: feature.summary,
    alternates: {
      canonical: feature.href,
      types: { "text/markdown": `${feature.href}.md` },
    },
    openGraph: {
      title: feature.title,
      description: feature.summary,
      images: [feature.image],
      type: "website",
      url: feature.href,
      siteName: "Duna",
    },
  };
}

/** `/run-your-club/features/...`: one club feature, from `lib/club-features`. */
export default async function ClubFeatureRoute({
  params,
}: ClubFeatureRouteProps) {
  const { slug } = await params;
  const feature = findClubFeature(slug);
  if (!feature) notFound();

  const structuredData = {
    "@context": "https://schema.org",
    "@type": "WebPage",
    name: feature.title,
    description: feature.summary,
    url: absolutePublicUrl(feature.href),
    isPartOf: {
      "@type": "WebPage",
      name: "Duna HQ features",
      url: absolutePublicUrl("/run-your-club"),
    },
    about: feature.capabilities.map((capability) => ({
      "@type": "Thing",
      name: capability.title,
      description: capability.description,
    })),
  };

  return (
    <main className="site-page-main" id="main" tabIndex={-1}>
      <script
        dangerouslySetInnerHTML={{ __html: serializeJsonLd(structuredData) }}
        type="application/ld+json"
      />
      <FeaturePage feature={feature} />
    </main>
  );
}
