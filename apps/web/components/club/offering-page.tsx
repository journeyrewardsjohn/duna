import type { PublicOrganizationStorefront } from "@duna/api";
import {
  membershipSubscriptionDisclosure,
  membershipSubscriptionPolicy,
} from "@duna/core";
import {
  Chip,
  Icon,
  MembershipCard,
  Notice,
  SectionHeadline,
} from "@duna/ui/tideline";
import Link from "@/components/site/site-link";
import type { CSSProperties } from "react";
import { LaterClubMark, LaterOfflineBanner } from "@/components/site/kit/later";
import { LinkButton } from "@/components/site/link-button";
import { SiteFab } from "@/components/site/site-fab";
import type { PageAction } from "./action-bar";
import { DetailSection } from "./cards";
import {
  allInNote,
  AVAILABILITY_WORDS,
  cancellationSentence,
  configured,
  minimumSentence,
  offeringAvailability,
  offeringDoor,
  offeringImages,
  offeringIncludes,
  offeringPrice,
  offeringPriceLine,
  priceWords,
  serviceFacts,
  subtypeWords,
  upcoming,
  type Offering,
} from "./offers";
import { addressLine, ClubWords, PlaceMap, SessionList } from "./parts";
import type { ClubThemeView } from "./theme";
import { actionHref } from "./viewer";

type Storefront = PublicOrganizationStorefront;

function paragraphs(text: string): readonly string[] {
  return text
    .split(/\n{2,}/)
    .map((part) => part.replaceAll(/[#*_>`]/g, "").trim())
    .filter(Boolean);
}

function stringList(value: unknown): readonly string[] {
  return Array.isArray(value)
    ? value.filter(
        (entry): entry is string =>
          typeof entry === "string" && Boolean(entry.trim()),
      )
    : [];
}

function faqs(item: Offering) {
  const value = item.configuration.faqs;
  if (!Array.isArray(value)) return [];
  return value.flatMap((entry) => {
    if (!entry || typeof entry !== "object") return [];
    const { question, answer } = entry as Record<string, unknown>;
    return typeof question === "string" &&
      question.trim() &&
      typeof answer === "string" &&
      answer.trim()
      ? [{ question: question.trim(), answer: answer.trim() }]
      : [];
  });
}

/**
 * An offering's public page, in the club page's language: the club's mark
 * and a line, the offering's name as the light headline, its price as the
 * server sends it and one dark button into the existing checkout; then its
 * sessions as hairline rows with the time large, what happens if the group
 * is too small, what it includes, the club's own words, and where. Goods
 * show their options; a membership shows the club's card and its terms.
 */
/** "$16.13 all-in · or 2 credits": the card price is the one that is all-in. */
function allInLine(price: Parameters<typeof offeringPriceLine>[0]): string {
  const line = offeringPriceLine(price);
  if (!price.card) return line;
  const [card, ...rest] = line.split(" · ");
  return [`${card} all-in`, ...rest].join(" · ");
}

export function OfferingPage({
  storefront,
  theme,
  item,
  viewer,
  now,
}: {
  readonly storefront: Storefront;
  readonly theme: ClubThemeView;
  readonly item: Offering;
  readonly viewer: { readonly signedIn: boolean; readonly name?: string };
  readonly now: Date;
}) {
  const name = theme.displayName ?? storefront.name;
  const slug = storefront.slug;
  const club = { name, color: theme.color, ...theme.mark };
  const door = offeringDoor(item);
  const price = offeringPrice(item);
  const availability = offeringAvailability(item, now);
  const sessions = upcoming(item, now);
  const facts = serviceFacts(item);
  const images = offeringImages(item);
  const includes = offeringIncludes(item);
  const bestFor = configured(item, "bestFor");
  const steps = stringList(item.configuration.howItWorks);
  const questions = faqs(item);
  const minimum = minimumSentence(item);
  const cancellation = cancellationSentence(item);
  const coaches = [
    ...new Map(
      sessions
        .flatMap((occurrence) => occurrence.availableCoaches)
        .map((coach) => [coach.personId, coach.displayName]),
    ).values(),
  ];
  const membership = item.type === "plan" && item.subtype === "membership";
  const waitlistOpen = sessions.some(
    (occurrence) => occurrence.participation?.waitlistCount !== undefined,
  );
  const membershipItem = storefront.catalog.find(
    (candidate) =>
      candidate.type === "plan" && candidate.subtype === "membership",
  );
  const checkout = `/clubs/${slug}/products/${item.slug}/checkout`;
  const toCheckout = (label: string): PageAction => ({
    label,
    href: actionHref({
      signedIn: viewer.signedIn,
      target: checkout,
      product: item.title,
      organization: name,
    }),
  });

  let action: PageAction;
  switch (availability.kind) {
    case "available":
      action = toCheckout(
        membership && price.card
          ? `Join for ${priceWords(price.card)}`
          : item.type === "service" || item.type === "event"
            ? "Book a place"
            : "Buy",
      );
      break;
    case "full":
      action = waitlistOpen
        ? toCheckout("Join the waitlist")
        : {
            label: "See other sessions",
            href: `/clubs/${slug}#${door === "play" ? "play" : "train"}`,
          };
      break;
    case "members-only":
      action =
        membershipItem && membershipItem.id !== item.id
          ? {
              label: "Join to book",
              href: `/clubs/${slug}/products/${membershipItem.slug}#join`,
            }
          : toCheckout("Book as a member");
      break;
    default:
      action = {
        label: "Message the club",
        href: actionHref({
          signedIn: viewer.signedIn,
          target: `/app/messages?club=${encodeURIComponent(slug)}`,
        }),
      };
  }

  const firstCard = price.card;
  const recurring = firstCard?.recurring;
  const terms =
    membership && firstCard && (recurring === "month" || recurring === "year")
      ? membershipSubscriptionDisclosure({
          organizationName: name,
          priceLabel: firstCard.label,
          billingInterval: recurring,
          policy: membershipSubscriptionPolicy(item.configuration),
        })
      : undefined;
  const siblings = storefront.catalog
    .filter(
      (candidate) =>
        candidate.id !== item.id && offeringDoor(candidate) === door,
    )
    .slice(0, 3);
  const venue = storefront.venues[0];
  const factRows = [
    bestFor ? { term: "Who it's for", value: bestFor } : undefined,
    facts.minutes
      ? { term: "How long", value: `${facts.minutes} minutes`, num: true }
      : undefined,
    facts.capacity
      ? {
          term: "Group",
          value:
            facts.capacity === 1
              ? "Private: one player or a pair"
              : `Up to ${facts.capacity} players`,
        }
      : undefined,
    item.type === "service"
      ? {
          term: "Where",
          value: facts.online
            ? "Online"
            : venue
              ? `${name}'s courts; the court is confirmed when you book`
              : "At the club; the court is confirmed when you book",
        }
      : undefined,
    coaches.length ? { term: "Coach", value: coaches.join(", ") } : undefined,
  ].filter((row): row is NonNullable<typeof row> => Boolean(row));
  const stage = membership ? "card" : images.length ? "photos" : undefined;

  return (
    <main
      className="club-page of-page"
      data-card={theme.cardStyle}
      data-themed={theme.themed ? "" : undefined}
      data-zone="editorial"
      id="main"
      style={theme.style as CSSProperties}
      tabIndex={-1}
    >
      <LaterOfflineBanner className="site-wrap club-offline" writes="refused" />

      <section
        aria-labelledby="offering-title"
        className="site-wrap of-hero"
        data-stage={stage ? "" : undefined}
      >
        <div className="of-hero__copy td-rise">
          <p className="of-byline">
            <LaterClubMark {...club} decorative size="md" />
            <span>
              {subtypeWords(item.subtype)} at{" "}
              <Link className="site-lnk" href={`/clubs/${slug}`}>
                {name}
              </Link>
            </span>
          </p>
          <SectionHeadline id="offering-title" level={1}>
            {item.title}
          </SectionHeadline>
          {item.shortSummary ? (
            <p className="site-lead">{item.shortSummary}</p>
          ) : null}
          {AVAILABILITY_WORDS[availability.kind] ? (
            <Chip
              kind="status"
              tone={availability.kind === "members-only" ? "info" : "warning"}
            >
              {AVAILABILITY_WORDS[availability.kind]}
            </Chip>
          ) : null}
          <div className="of-price">
            <span className="of-price__value club-num">{allInLine(price)}</span>
            {allInNote(price.card) ? (
              <span className="site-meta">{allInNote(price.card)}</span>
            ) : null}
          </div>
          {!storefront.paymentsReady && price.card ? (
            <Notice tone="info" title="Card payment isn't set up here yet">
              {name} hasn&apos;t finished setting up online payments. You can
              still message the club to book.
            </Notice>
          ) : null}
          <div className="site-actions" id="join">
            <LinkButton
              className="site-wide-only"
              href={action.href}
              size="lg"
              variant="primary"
            >
              {action.label}
            </LinkButton>
          </div>
          {!viewer.signedIn && availability.kind === "available" ? (
            <p className="site-meta">
              You&apos;ll sign in or create a free account, then come straight
              back to this.
            </p>
          ) : null}
        </div>
        {stage === "card" ? (
          <div className="of-hero__stage of-card td-rise">
            <MembershipCard
              art={
                theme.color
                  ? { source: "colour", color: theme.color }
                  : undefined
              }
              chip={item.variants[0]?.title}
              club={club}
              label={`${name} membership card, as it will look in your wallet`}
              member={viewer.name ?? "Your name"}
              motion="still"
              number={null}
              pass={null}
              plan={item.title}
              status="active"
            />
            <p className="site-meta">
              {viewer.name
                ? "Your card, with your name."
                : "Your card, with your name on it once you join."}
            </p>
          </div>
        ) : stage === "photos" ? (
          <div
            className="of-hero__stage of-photos td-rise"
            data-count={Math.min(images.length, 3)}
          >
            {images.slice(0, 3).map((image, index) => (
              <div className="site-photo of-photos__photo" key={image.url}>
                <img
                  alt={image.alt}
                  className="site-photo__image"
                  decoding="async"
                  fetchPriority={index === 0 ? "high" : undefined}
                  src={image.url}
                />
              </div>
            ))}
          </div>
        ) : null}
      </section>

      {factRows.length ? (
        <section aria-label="At a glance" className="site-wrap of-facts-wrap">
          <dl className="of-facts">
            {factRows.map((row) => (
              <div key={row.term}>
                <dt>{row.term}</dt>
                <dd className={"num" in row ? "club-num" : undefined}>
                  {row.value}
                </dd>
              </div>
            ))}
          </dl>
        </section>
      ) : null}

      {sessions.length ? (
        <DetailSection id="sessions" title="Next sessions">
          <SessionList
            clubName={name}
            item={item}
            limit={6}
            now={now}
            showLadder
          />
          {minimum || cancellation ? (
            <dl className="of-rules">
              {minimum ? (
                <div>
                  <dt>If the group is too small</dt>
                  <dd>{minimum}</dd>
                </div>
              ) : null}
              {cancellation ? (
                <div>
                  <dt>Cancellation</dt>
                  <dd>{cancellation}</dd>
                </div>
              ) : null}
            </dl>
          ) : null}
        </DetailSection>
      ) : item.type === "service" ? (
        <section aria-label="When" className="site-wrap site-sec">
          <p className="site-body">
            No dates are published right now. Times are offered when you book,
            from the coach&apos;s and the club&apos;s calendars.
          </p>
        </section>
      ) : null}

      {item.type === "good" && item.variants.length ? (
        <DetailSection id="options" title="Choose at checkout">
          <ul className="of-rows">
            {item.variants.map((variant) => {
              const variantPrice = offeringPrice(item, variant.id).card;
              const left = variant.availableQuantity;
              return (
                <li className="of-option" key={variant.id}>
                  <span>
                    <strong>{variant.title}</strong>
                    {Object.entries(variant.optionCoordinates).length ? (
                      <span className="site-meta">
                        {Object.entries(variant.optionCoordinates)
                          .map(([key, value]) => `${key}: ${value}`)
                          .join(" · ")}
                      </span>
                    ) : null}
                  </span>
                  {variantPrice ? (
                    <span className="club-num">{variantPrice.label}</span>
                  ) : null}
                  {typeof left === "number" ? (
                    <Chip
                      kind="status"
                      tone={left === 0 ? "warning" : "neutral"}
                    >
                      {left === 0 ? "Sold out" : `${left} left`}
                    </Chip>
                  ) : null}
                </li>
              );
            })}
          </ul>
        </DetailSection>
      ) : null}

      {includes.length || terms ? (
        <DetailSection id="includes" title="What it includes">
          {includes.length ? (
            <ul className="of-includes">
              {includes.map((line) => (
                <li key={line}>
                  <Icon name="check" size="inline" /> {line}
                </li>
              ))}
            </ul>
          ) : null}
          {terms ? (
            <div className="of-terms">
              <h3 className="site-h4">Terms</h3>
              <p className="site-body">{terms}</p>
            </div>
          ) : null}
        </DetailSection>
      ) : null}

      {item.description || steps.length ? (
        <DetailSection id="about" title={`From ${name}`}>
          {item.description ? (
            <ClubWords club={name}>
              {paragraphs(item.description).join("\n\n")}
            </ClubWords>
          ) : null}
          {steps.length ? (
            <ol className="of-steps">
              {steps.map((step) => (
                <li key={step}>{step}</li>
              ))}
            </ol>
          ) : null}
        </DetailSection>
      ) : null}

      {questions.length ? (
        <DetailSection id="faq" title="Good to know">
          <div className="of-faq">
            {questions.map((faq) => (
              <details key={faq.question}>
                <summary>{faq.question}</summary>
                <p>{faq.answer}</p>
              </details>
            ))}
          </div>
        </DetailSection>
      ) : null}

      {item.type === "service" && venue && !facts.online ? (
        <DetailSection id="where" title={`Where ${name} plays`}>
          <div className="of-map">
            <PlaceMap
              address={addressLine(venue)}
              latitude={venue.latitude}
              longitude={venue.longitude}
              name={venue.name}
            />
          </div>
        </DetailSection>
      ) : null}

      {siblings.length ? (
        <DetailSection id="more" title={`More at ${name}`}>
          <ul className="of-rows">
            {siblings.map((sibling) => (
              <li className="of-more" key={sibling.id}>
                <Link
                  className="site-link"
                  href={`/clubs/${slug}/products/${sibling.slug}`}
                >
                  {sibling.title}
                </Link>
                <span className="site-meta club-num">
                  {offeringPriceLine(offeringPrice(sibling))}
                </span>
              </li>
            ))}
          </ul>
        </DetailSection>
      ) : null}

      <SiteFab href={action.href} icon="schedule" label={action.label} />
    </main>
  );
}
