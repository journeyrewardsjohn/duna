/**
 * A club's page (M-TOUR, the Duna Live look): the club's mark and name on
 * the Night court surface with its three doors on glass (book a court, play
 * an event, join), then what is coming up, the catalogue with its prices,
 * the coaches, the venues and how to reach the club, as white cards on the
 * reading ground.
 */
import { nativeMapUrl } from "@duna/core";
import { clubLogoSet, clubMarkLogo } from "@duna/tideline-core";
import { useEffect } from "react";
import { Image, Linking, Platform, StyleSheet, View } from "react-native";
import { Numerals, Rise, Text, useTheme } from "@duna/ui/native";
import { GlassDoor } from "../../../app/BrandBand";
import { Card, Row } from "../../../app/ui";
import { PersonAvatar } from "../../../shared/PersonAvatar";
import { Button, useLargeText } from "../../messages/parts";
import { SheetScroll } from "../../pickup/sheet";
import { CheckoutCard } from "./CheckoutCard";
import { bookingDoors, type NextStep } from "./club-checkout";
import { ClubMap } from "./ClubMap";
import {
  catalogPrice,
  eventDayLabel,
  joinParts,
  subtypeLabel,
  venueCountLabel,
  venueLine,
  type Coach,
  type Storefront,
} from "./club-page-model";
import { ClubBand, ClubMark, LinkCard, Section, Thumb } from "./parts";
import type { ClubPage } from "./use-club-page";

export function clubDisplayName(storefront: Storefront | undefined): string {
  return storefront?.theme.brandDisplayName ?? storefront?.name ?? "Club";
}

export function ClubHome({
  page,
  storefront,
  onClose,
  onOpenCoach,
  onOpenLesson,
  onOpenEvent,
  onOpenVenue,
  onNext,
}: {
  readonly page: ClubPage;
  readonly storefront: Storefront;
  readonly onClose: () => void;
  readonly onNext: (step: NextStep) => void;
  readonly onOpenCoach: (coach: Coach) => void;
  /** Choose the coach and time of a paid lesson. */
  readonly onOpenLesson: (orderId: string) => void;
  readonly onOpenEvent: (eventId: string, eventSlug: string) => void;
  readonly onOpenVenue: (venueId: string) => void;
}) {
  const { tokens } = useTheme();
  const large = useLargeText();
  const { coaches, events, membershipOffers } = page;
  const { contact, theme, venues } = storefront;
  const displayName = clubDisplayName(storefront);
  const hero =
    theme.heroMediaType === "image" ? theme.heroMediaUrl : theme.heroPosterUrl;
  const doors = bookingDoors(storefront);
  const bookable = doors.length > 0;
  const wallet = page.credits.packs;
  const loadCredits = page.credits.load;
  const loadLessons = page.lessons.load;
  useEffect(() => {
    void loadCredits();
    void loadLessons();
    // The balance and any lesson to schedule, once per opening.
  }, [storefront.slug]);
  const nextEvent = events[0];
  const membership = membershipOffers[0];
  const venueCount = venueCountLabel(venues.length);

  const place = joinParts([contact.locality, contact.administrativeArea]);
  const address = joinParts([
    contact.addressLine1,
    contact.addressLine2,
    contact.locality,
    contact.administrativeArea,
    contact.postalCode,
  ]);
  const { latitude, longitude } = contact;
  const openDirections =
    latitude !== undefined && longitude !== undefined
      ? () =>
          void Linking.openURL(
            nativeMapUrl({
              address:
                joinParts([
                  contact.addressLine1,
                  contact.locality,
                  contact.administrativeArea,
                ]) || displayName,
              label: displayName,
              latitude,
              longitude,
              platform:
                Platform.OS === "ios"
                  ? "ios"
                  : Platform.OS === "android"
                    ? "android"
                    : "web",
            }),
          )
      : undefined;
  const reachable = Boolean(
    address || openDirections || contact.email || contact.phone,
  );

  return (
    <SheetScroll
      band={
        <ClubBand
          closeLabel="Close club"
          line={
            theme.tagline ??
            theme.profileSummary ??
            "Train, play, and stay connected with this Duna club."
          }
          mark={
            <ClubMark
              color={theme.palette.primary}
              {...clubMarkLogo(
                clubLogoSet(theme),
                theme.palette.primary,
                "native",
              )}
              name={displayName}
            />
          }
          onClose={onClose}
          testID="club-page-band"
          title={displayName}
        >
          {bookable || nextEvent || membership ? (
            <View style={{ gap: tokens.space["2"] }}>
              {/* The club page leads with booking: a private lesson, a
                  small group, then a court, each only when offered. */}
              {doors.map((door, index) => (
                <GlassDoor
                  delay={index * 60}
                  fact={door.kind === "court" ? venueCount : undefined}
                  icon={door.kind === "court" ? "court" : "schedule"}
                  key={door.kind}
                  line={door.line}
                  onPress={() => {
                    if (door.venueId) {
                      onOpenVenue(door.venueId);
                      return;
                    }
                    const offer = storefront.catalog.find(
                      (candidate) => candidate.id === door.itemId,
                    );
                    if (offer) page.product.open(offer);
                  }}
                  stacked
                  testID={`club-book-${door.kind}`}
                  title={door.title}
                />
              ))}
              {nextEvent ? (
                <GlassDoor
                  delay={doors.length * 60}
                  fact={eventDayLabel(nextEvent.startsAt)}
                  icon="schedule"
                  line={nextEvent.title}
                  onPress={() => onOpenEvent(nextEvent.id, nextEvent.slug)}
                  stacked
                  testID="club-play-event"
                  title="Play an event"
                />
              ) : null}
              {membership ? (
                <GlassDoor
                  delay={(doors.length + 1) * 60}
                  icon="member-card"
                  line={membership.title}
                  onPress={() => page.product.open(membership)}
                  stacked
                  testID="club-join"
                  title="Join the club"
                />
              ) : null}
            </View>
          ) : null}
        </ClubBand>
      }
      testID="club-page"
    >
      {page.checkout.state.phase === "idle"
        ? page.lessons.unscheduled.map((lesson) => (
            <Card
              accessibilityHint="Choose your coach, day and time"
              accessibilityLabel={`${lesson.title} is paid. Pick a time.`}
              key={lesson.orderId}
              onPress={() => onOpenLesson(lesson.orderId)}
              testID="club-lesson-to-schedule"
            >
              <Text tone="text-2" variant="phone-meta" weight={600}>
                Paid, waiting for a time
              </Text>
              <Text variant="phone-heading">{`Pick a time for ${lesson.title}`}</Text>
            </Card>
          ))
        : null}
      {page.checkout.state.phase !== "idle" ? (
        <CheckoutCard onNext={onNext} page={page} />
      ) : wallet ? (
        <Card testID="club-credits">
          <View style={styles.creditRow}>
            <View style={styles.creditCount}>
              <Numerals family="ui" variant="figure-xl" weight={600}>
                {String(wallet.credits)}
              </Numerals>
              <Text tone="text-2" variant="phone-body">
                {`credit${wallet.credits === 1 ? "" : "s"} here`}
              </Text>
            </View>
            <Button
              label="Add credits"
              onPress={() => void page.checkout.openAddCredits()}
              testID="club-add-credits"
            />
          </View>
        </Card>
      ) : null}

      {hero ? (
        <Rise>
          <Image
            accessibilityIgnoresInvertColors
            source={{ uri: hero }}
            style={[styles.hero, { borderRadius: tokens.radius.card }]}
          />
        </Rise>
      ) : null}

      {events.length ? (
        <Section title="Coming up">
          {events.slice(0, 8).map((event) => {
            const cover = event.media?.[0];
            const imageUrl =
              (cover?.kind === "video" ? cover.posterUrl : cover?.url) ??
              event.imageUrl;
            const day = eventDayLabel(event.startsAt);
            const meta = `${event.venueName} · ${event.spotsRemaining} spots`;
            return (
              <LinkCard
                accessibilityHint="Opens the event"
                accessibilityLabel={`${event.title}. ${day}. ${meta}.`}
                detail={meta}
                key={event.id}
                meta={day}
                onPress={() => onOpenEvent(event.id, event.slug)}
                thumb={
                  <Thumb uri={imageUrl}>
                    <Numerals family="ui" variant="figure-sm" weight={600}>
                      {new Date(event.startsAt).getDate()}
                    </Numerals>
                    <Text numberOfLines={1} tone="text-2" variant="micro">
                      {new Date(event.startsAt).toLocaleDateString("en-US", {
                        month: "short",
                      })}
                    </Text>
                  </Thumb>
                }
                title={event.title}
              />
            );
          })}
        </Section>
      ) : null}

      {storefront.catalog.length ? (
        <Section delay={60} title="Memberships and more">
          {storefront.catalog.slice(0, 12).map((item) => {
            const media = item.media[0];
            const imageUrl =
              media?.kind === "video" ? media.posterUrl : media?.url;
            const kind = subtypeLabel(item.subtype);
            const price = catalogPrice(item);
            return (
              <LinkCard
                accessibilityHint="Opens the details and checkout"
                accessibilityLabel={`${item.title}. ${kind}. ${price}.`}
                detail={
                  <Numerals family="ui" variant="phone-body" weight={600}>
                    {price}
                  </Numerals>
                }
                key={item.id}
                meta={kind}
                onPress={() => page.product.open(item)}
                testID={`club-product-${item.slug}`}
                thumb={
                  <Thumb
                    icon={
                      item.subtype === "membership"
                        ? "member-card"
                        : item.subtype === "credit-pack"
                          ? "credit-pack"
                          : "pass"
                    }
                    uri={imageUrl}
                  />
                }
                title={item.title}
              />
            );
          })}
        </Section>
      ) : null}

      {coaches.length ? (
        <Section delay={120} title="Coaches">
          <Card style={styles.list}>
            {coaches.map((coach) => (
              <Row
                accessibilityHint="Opens the coach's profile"
                key={coach.personId}
                leading={
                  <PersonAvatar
                    name={coach.displayName}
                    photoUrl={coach.avatarUrl}
                    size={44}
                  />
                }
                onPress={() => onOpenCoach(coach)}
                summary={coach.homeMarket ?? "Coach"}
                title={coach.displayName}
              />
            ))}
          </Card>
        </Section>
      ) : null}

      {venues.length ? (
        <Section delay={120} title="Venues">
          <Card style={styles.list}>
            {venues.map((venue) => (
              <Row
                accessibilityHint="Opens the venue"
                key={venue.id}
                leading={<Thumb icon="venue" size={44} uri={venue.imageUrl} />}
                onPress={() => onOpenVenue(venue.id)}
                summary={venueLine(venue) || undefined}
                title={venue.name}
              />
            ))}
          </Card>
        </Section>
      ) : null}

      {reachable ? (
        <Section delay={120} title="Contact and location">
          <Card>
            {openDirections &&
            latitude !== undefined &&
            longitude !== undefined ? (
              <ClubMap
                latitude={latitude}
                longitude={longitude}
                name={place || displayName}
                onPress={openDirections}
              />
            ) : null}
            {address ? (
              <Text selectable tone="text-2" variant="phone-body">
                {address}
              </Text>
            ) : null}
            <View
              style={[
                large ? styles.actionsStacked : styles.actions,
                { gap: tokens.space["2"] },
              ]}
            >
              {openDirections ? (
                <View style={large ? null : styles.flex}>
                  <Button
                    icon="directions"
                    kind="quiet"
                    label="Directions"
                    onPress={openDirections}
                  />
                </View>
              ) : null}
              {contact.email ? (
                <View style={large ? null : styles.flex}>
                  <Button
                    icon="mail"
                    kind="quiet"
                    label="Email"
                    onPress={() =>
                      void Linking.openURL(`mailto:${contact.email}`)
                    }
                  />
                </View>
              ) : null}
              {contact.phone ? (
                <View style={large ? null : styles.flex}>
                  <Button
                    icon="phone-bubble"
                    kind="quiet"
                    label="Call"
                    onPress={() => void Linking.openURL(`tel:${contact.phone}`)}
                  />
                </View>
              ) : null}
            </View>
          </Card>
        </Section>
      ) : null}
    </SheetScroll>
  );
}

const styles = StyleSheet.create({
  creditRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 12,
  },
  creditCount: {
    flexDirection: "row",
    alignItems: "baseline",
    gap: 8,
    flex: 1,
  },
  flex: { flex: 1, minWidth: 0 },
  hero: { width: "100%", aspectRatio: 16 / 9 },
  list: { padding: 4, gap: 0 },
  actions: { flexDirection: "row" },
  actionsStacked: { flexDirection: "column" },
});
