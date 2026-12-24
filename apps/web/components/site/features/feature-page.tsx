import { ORGANIZATION_PLANS } from "@duna/core";
import { Icon, PhotoWash, SectionHeadline, Surface } from "@duna/ui/tideline";
import Image from "next/image";
import { ArrowLink, LinkButton } from "@/components/site/link-button";
import { clubSignupHref, siteLinks } from "@/components/site/links";
import { PageHero, SectionHead } from "@/components/site/page-parts";
import {
  dollars,
  organizationFeeLine,
} from "@/components/site/pricing/pricing-data";
import { Reveal } from "@/components/site/reveal";
import { SiteFab } from "@/components/site/site-fab";
import Link from "@/components/site/site-link";
import {
  type ClubFeaturePageData,
  relatedClubFeatures,
} from "@/lib/club-features";

const free = ORGANIZATION_PLANS.coach;

/**
 * One club feature (`/run-your-club/features/...`) in the For clubs page's
 * language: the feature's name as the page's headline with its lead and one
 * dark button, the photograph beside it; then the problem with its signs as
 * hairline rows, the answer on First light, the capabilities three across,
 * the steps by number, the features it connects to and the close on Golden
 * hour. Every word comes from `lib/club-features.ts`; nothing is a mock
 * screen.
 */
export function FeaturePage({
  feature,
}: {
  readonly feature: ClubFeaturePageData;
}) {
  const startFree = clubSignupHref("coach", "month", "club-features");
  const related = relatedClubFeatures(feature);
  return (
    <>
      <PageHero
        actions={
          <>
            <LinkButton
              className="site-wide-only"
              href={startFree}
              variant="primary"
            >
              Start free
            </LinkButton>
            <LinkButton href={siteLinks.pricing} variant="secondary">
              See pricing
            </LinkButton>
          </>
        }
        id="feature-title"
        lead={feature.summary}
        note={
          <>
            {free.name} plan:{" "}
            <span className="td-num">{dollars(free.monthlyPriceMinor)}</span> a
            month,{" "}
            {organizationFeeLine(free.defaultCommissionBps).toLowerCase()}, plus
            card processing.
          </>
        }
        stage={
          <PhotoWash
            className="ft-photo"
            image={
              <Image
                alt={feature.imageAlt}
                fetchPriority="high"
                fill
                loading="eager"
                sizes="(max-width: 900px) 100vw, 40vw"
                src={feature.image}
                style={{
                  objectFit: "cover",
                  objectPosition: feature.imageFocal,
                }}
              />
            }
            radius="panel"
            wash="none"
          />
        }
        title={feature.navLabel}
      />

      <section
        aria-labelledby="problem-title"
        className="site-wrap site-section"
        id="problem"
      >
        <SectionHead
          id="problem-title"
          lead={feature.problem}
          title={feature.problemTitle}
        />
        <Reveal as="ul" className="ft-signs" rally>
          {feature.problemSignals.map((signal) => (
            <li key={signal}>{signal}</li>
          ))}
        </Reveal>
      </section>

      <section
        aria-labelledby="solution-title"
        className="site-wrap site-section"
        id="solution"
      >
        <Surface className="ft-answer" variant="first-light">
          <Reveal className="ft-answer__copy">
            <SectionHeadline id="solution-title">
              {feature.solutionTitle}
            </SectionHeadline>
            <p className="site-lead">{feature.solution}</p>
          </Reveal>
        </Surface>
      </section>

      <section
        aria-labelledby="capabilities-title"
        className="site-wrap site-section"
        id="capabilities"
      >
        <SectionHead id="capabilities-title" title={feature.title} />
        <Reveal as="ul" className="ft-caps" rally>
          {feature.capabilities.map((capability) => (
            <li key={capability.title}>
              <h3 className="site-h4">{capability.title}</h3>
              <p className="site-meta">{capability.description}</p>
            </li>
          ))}
        </Reveal>
      </section>

      <section
        aria-labelledby="steps-title"
        className="site-wrap site-section"
        id="how"
      >
        <SectionHead id="steps-title" title="How it works" />
        <Reveal as="ol" className="site-steps" rally>
          {feature.journey.map((step) => (
            <li key={step.title}>
              <h3 className="site-h3">{step.title}</h3>
              <p>{step.description}</p>
            </li>
          ))}
        </Reveal>
        {feature.statusNote ? (
          <Reveal className="ft-note">
            <p className="site-meta">{feature.statusNote}</p>
            <ArrowLink href={siteLinks.appleWatch}>
              Duna on Apple Watch
            </ArrowLink>
          </Reveal>
        ) : null}
      </section>

      {related.length > 0 ? (
        <section
          aria-labelledby="related-title"
          className="site-wrap site-section"
          id="related"
        >
          <SectionHead
            id="related-title"
            title="It works with the rest of the club."
          />
          <Reveal as="ul" className="ft-related">
            {related.map((item) => (
              <li key={item.key}>
                <Link className="ft-related__link" href={item.href}>
                  <span>
                    <b className="site-h4">{item.navLabel}</b>
                    <span className="site-meta">{item.navDescription}</span>
                  </span>
                  <Icon name="chevron-right" size="inline" />
                </Link>
              </li>
            ))}
          </Reveal>
          <ArrowLink
            className="ft-back"
            href={`${siteLinks.forClubs}#features`}
          >
            Everything Duna runs for a club
          </ArrowLink>
        </section>
      ) : null}

      <section
        aria-labelledby="close-title"
        className="site-wrap site-section"
        id="start"
      >
        <Surface className="site-closer" variant="golden-hour">
          <SectionHeadline id="close-title">
            Start with one thing. Grow from there.
          </SectionHeadline>
          <p>
            One coach, one venue, one product or one event. The same people,
            places and history stay with you as the club grows.
          </p>
          <LinkButton href={startFree} variant="light">
            Start free
          </LinkButton>
        </Surface>
      </section>
      <SiteFab href={startFree} label="Start free" />
    </>
  );
}
