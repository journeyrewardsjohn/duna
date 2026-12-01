/**
 * One product of a club (M-TOUR, the Duna Live look): its name and summary
 * on the Night court surface, its video or photograph, the checkout card,
 * then what the club wrote about it (who it is for, what you get, how it
 * works, how to use it, customer stories, common questions) as white cards.
 */
import { VideoView, useVideoPlayer } from "expo-video";
import type { ReactNode } from "react";
import { Image, StyleSheet, View } from "react-native";
import { Icon, Numerals, Rise, Text, useTheme } from "@duna/ui/native";
import { BandGlass } from "../../../app/BrandBand";
import { Card } from "../../../app/ui";
import { SheetScroll } from "../../pickup/sheet";
import {
  configurationFaqs,
  configurationList,
  configurationString,
  configurationTestimonials,
  creditsGranted,
  productHighlights,
  ratingLabel,
  subtypeLabel,
  validityLine,
  type CatalogItem,
  type Storefront,
} from "./club-page-model";
import { ClubBand } from "./parts";
import { CheckoutCard } from "./CheckoutCard";
import type { NextStep } from "./club-checkout";
import { PurchaseCard } from "./PurchaseCard";
import type { ClubPage } from "./use-club-page";

function ProductVideo({ url }: { readonly url: string }) {
  const player = useVideoPlayer(url, (next) => {
    next.loop = true;
    next.muted = true;
  });
  return (
    <VideoView
      contentFit="cover"
      nativeControls
      player={player}
      style={StyleSheet.absoluteFill}
    />
  );
}

/** The product's video or photograph; a credit pack without one shows its credits. */
function ProductMedia({ item }: { readonly item: CatalogItem }) {
  const { colors, tokens } = useTheme();
  const media = item.media[0];
  const credits =
    item.subtype === "credit-pack" ? creditsGranted(item) : undefined;
  if (!media && !credits) return null;
  return (
    <View
      style={[
        styles.media,
        {
          borderRadius: tokens.radius.card,
          backgroundColor: colors["surface-sunken"],
        },
      ]}
    >
      {media?.kind === "video" ? (
        <ProductVideo url={media.url} />
      ) : media ? (
        <Image
          accessibilityIgnoresInvertColors
          source={{ uri: media.url }}
          style={StyleSheet.absoluteFill}
        />
      ) : (
        <View
          accessibilityLabel={`${credits} credits`}
          accessible
          style={styles.credits}
        >
          <Numerals variant="figure-xl" weight={600}>
            {credits ?? ""}
          </Numerals>
          <Text tone="text-2" variant="phone-meta">
            credits
          </Text>
        </View>
      )}
    </View>
  );
}

function DetailCard({
  title,
  children,
}: {
  readonly title: string;
  readonly children: ReactNode;
}) {
  return (
    <Card>
      <Text accessibilityRole="header" variant="phone-heading">
        {title}
      </Text>
      {children}
    </Card>
  );
}

export function ProductDetail({
  page,
  storefront,
  item,
  onClose,
  onNext,
}: {
  readonly page: ClubPage;
  readonly storefront: Storefront;
  readonly item: CatalogItem;
  readonly onClose: () => void;
  /** Next steps that leave the club page (a court, the calendar, a coach). */
  readonly onNext: (step: NextStep) => void;
}) {
  const { colors, tokens } = useTheme();
  const bestFor = configurationString(item, "bestFor");
  const highlights = productHighlights(item);
  const outcomeHeadline = configurationString(item, "outcomeHeadline");
  const outcomeBody = configurationString(item, "outcomeBody");
  const howItWorks = configurationList(item, "howItWorks");
  const redemptionNotes = configurationString(item, "redemptionNotes");
  const validity = validityLine(item);
  const testimonials = configurationTestimonials(item);
  const faqs = configurationFaqs(item);
  const row = [styles.row, { gap: tokens.space["3"] }];
  return (
    <SheetScroll
      band={
        <ClubBand
          back={{ to: "Club", onPress: page.product.close }}
          closeLabel="Close club"
          line={`${storefront.name} · ${subtypeLabel(item.subtype)}`}
          onClose={onClose}
          testID="club-product-band"
          title={item.title}
        >
          <BandGlass style={{ padding: tokens.space["4"] }}>
            <Text style={{ color: colors["on-sf"] }} variant="phone-body">
              {item.shortSummary ??
                item.description ??
                "A simple way to get more from this club."}
            </Text>
          </BandGlass>
        </ClubBand>
      }
      testID="club-product"
    >
      <Rise trigger={item.id}>
        <View style={{ gap: tokens.space["3"] }}>
          <ProductMedia item={item} />
          {page.checkout.state.phase === "idle" ? (
            <PurchaseCard
              membershipOffer={page.membershipOffers[0]}
              product={page.product}
            />
          ) : (
            <CheckoutCard onNext={onNext} page={page} />
          )}
        </View>
      </Rise>

      {bestFor ? (
        <DetailCard title="Best for">
          <Text variant="phone-body">{bestFor}</Text>
        </DetailCard>
      ) : null}

      {highlights.length ? (
        <DetailCard title="What you get">
          {highlights.map((highlight) => (
            <View key={highlight} style={row}>
              <View style={styles.bullet}>
                <Icon name="check" size="inline" tone="positive" />
              </View>
              <Text style={styles.flex} variant="phone-body">
                {highlight}
              </Text>
            </View>
          ))}
        </DetailCard>
      ) : null}

      {item.description && item.description !== item.shortSummary ? (
        <DetailCard title="The details">
          <Text tone="text-2" variant="phone-body">
            {item.description}
          </Text>
        </DetailCard>
      ) : null}

      {outcomeHeadline || outcomeBody ? (
        <DetailCard title="The outcome">
          {outcomeHeadline ? (
            <Text variant="phone-body" weight={600}>
              {outcomeHeadline}
            </Text>
          ) : null}
          {outcomeBody ? (
            <Text tone="text-2" variant="phone-body">
              {outcomeBody}
            </Text>
          ) : null}
        </DetailCard>
      ) : null}

      {howItWorks.length ? (
        <DetailCard title="How it works">
          {howItWorks.map((step, index) => (
            <View
              accessibilityLabel={`Step ${index + 1}. ${step}`}
              accessible
              key={`${index}-${step}`}
              style={row}
            >
              <View
                style={[
                  styles.step,
                  { backgroundColor: colors["surface-sunken"] },
                ]}
              >
                <Numerals family="ui" variant="phone-meta" weight={600}>
                  {index + 1}
                </Numerals>
              </View>
              <Text style={styles.flex} variant="phone-body">
                {step}
              </Text>
            </View>
          ))}
        </DetailCard>
      ) : null}

      {redemptionNotes || validity ? (
        <DetailCard title="How to use it">
          {redemptionNotes ? (
            <Text tone="text-2" variant="phone-body">
              {redemptionNotes}
            </Text>
          ) : null}
          {validity ? (
            <Text variant="phone-body" weight={600}>
              {validity}
            </Text>
          ) : null}
        </DetailCard>
      ) : null}

      {testimonials.length ? (
        <DetailCard title="Customer stories">
          {testimonials.map((testimonial, index) => {
            const rating = ratingLabel(testimonial.rating);
            const attribution = [testimonial.author, testimonial.context]
              .filter(Boolean)
              .join(" · ");
            return (
              <View
                key={`${index}-${testimonial.quote}`}
                style={[
                  styles.quote,
                  {
                    gap: tokens.space["1"],
                    padding: tokens.space["3"],
                    borderRadius: tokens.radius.lg,
                    backgroundColor: colors["surface-sunken"],
                  },
                ]}
              >
                {rating ? (
                  <Text tone="text-2" variant="phone-meta" weight={600}>
                    {rating}
                  </Text>
                ) : null}
                <Text variant="phone-body">“{testimonial.quote}”</Text>
                {attribution ? (
                  <Text tone="text-2" variant="phone-meta">
                    {attribution}
                  </Text>
                ) : null}
              </View>
            );
          })}
        </DetailCard>
      ) : null}

      {faqs.length ? (
        <DetailCard title="Common questions">
          {faqs.map((faq, index) => (
            <View key={`${index}-${faq.question}`} style={{ gap: 2 }}>
              <Text variant="phone-body" weight={600}>
                {faq.question}
              </Text>
              <Text tone="text-2" variant="phone-body">
                {faq.answer}
              </Text>
            </View>
          ))}
        </DetailCard>
      ) : null}
    </SheetScroll>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1, minWidth: 0 },
  row: { flexDirection: "row", alignItems: "flex-start" },
  media: { width: "100%", aspectRatio: 16 / 9, overflow: "hidden" },
  credits: { flex: 1, alignItems: "center", justifyContent: "center" },
  bullet: { minHeight: 22, justifyContent: "center" },
  step: {
    minWidth: 28,
    minHeight: 28,
    paddingHorizontal: 6,
    borderRadius: 14,
    alignItems: "center",
    justifyContent: "center",
  },
  quote: { alignSelf: "stretch" },
});
