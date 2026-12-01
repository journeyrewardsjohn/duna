/**
 * A coach's profile (M-P8), rebuilt as a sheet on the design system. A Night
 * Court head with the coach as the person they are (photo or initials,
 * large), their name, club and market, what they bring (experience, years
 * playing, online coaching) and their bio; the one primary action is the
 * first way to book them. Below, on the reading ground: every way to train
 * (opens its live availability on Duna) and every upcoming session (opens
 * it in the app, or on Duna when the app does not list it). Close is always
 * visible; a swipe down closes too.
 *
 * Opened from Coaches, Find and a club's page; it keeps the props the old
 * sheet had, so those callers are unchanged.
 */
import * as WebBrowser from "expo-web-browser";
import { useEffect, useRef } from "react";
import { Modal, Pressable, ScrollView, StyleSheet, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import {
  Icon,
  Rally,
  Rise,
  Text,
  ThemeOverride,
  Title,
  useHaptics,
  useTheme,
} from "@duna/ui/native";
import { createDeferredModalTransition } from "../../../deferred-modal-transition";
import { dunaWebUrl } from "../../../mobile-api";
import { SectionHead } from "../../app/ui";
import { PersonAvatar } from "../../shared/PersonAvatar";
import { CrestBackdrop } from "../../shared/entrance";
import { useNightTile } from "../../shared/night-tile";
import { Button, Chip, HeaderButton } from "../messages/parts";
import {
  coachExperienceLabel,
  coachServicePrice,
  coachSupportsVirtual,
  type MobileCoach,
} from "./coach-format";

type Session = MobileCoach["upcomingSessions"][number];

const PRESSED = { opacity: 0.86, transform: [{ scale: 0.98 }] } as const;

function serviceUrl(coach: MobileCoach, slug: string): string {
  return `${dunaWebUrl}/clubs/${coach.organizationSlug}/products/${slug}`;
}

function sessionWhen(session: Session): {
  day: string;
  month: string;
  time: string;
} {
  const start = new Date(session.startsAt);
  const zone = { timeZone: session.timezone };
  return {
    day: new Intl.DateTimeFormat("en-US", { day: "numeric", ...zone }).format(
      start,
    ),
    month: new Intl.DateTimeFormat("en-US", { month: "short", ...zone })
      .format(start)
      .toUpperCase(),
    time: new Intl.DateTimeFormat("en-US", {
      weekday: "short",
      hour: "numeric",
      minute: "2-digit",
      ...zone,
    }).format(start),
  };
}

function CoachHead({
  coach,
  onClose,
  onPrimary,
  primaryLabel,
}: {
  readonly coach: MobileCoach;
  readonly onClose: () => void;
  readonly onPrimary?: () => void;
  readonly primaryLabel?: string;
}) {
  const { colors, scheme, tokens } = useTheme();
  const ground =
    scheme === "dark" ? colors["surface-raised"] : tokens.brand["night-court"];
  const facts = [
    coach.playingExperience && coach.playingExperience !== "not-set"
      ? coachExperienceLabel(coach.playingExperience)
      : null,
    coach.yearsPlaying !== undefined
      ? `${coach.yearsPlaying} years playing`
      : null,
    coach.genderCategory ?? null,
    coachSupportsVirtual(coach) ? "Coaches online" : null,
  ].filter((fact): fact is string => Boolean(fact));
  return (
    <ThemeOverride theme="dark">
      <View
        style={[
          styles.head,
          {
            backgroundColor: ground,
            padding: tokens.space["4"],
            gap: tokens.space["4"],
          },
        ]}
      >
        <View style={styles.backdrop}>
          <CrestBackdrop color={tokens.brand.dune} height={220} />
        </View>
        <View style={styles.headTop}>
          <Text
            style={{ color: tokens.brand.dune }}
            variant="phone-meta"
            weight={600}
          >
            {`@${coach.handle}`}
          </Text>
          <HeaderButton
            icon="close"
            label="Close coach profile"
            onDark
            onPress={onClose}
            testID="coach-profile-close"
          />
        </View>
        <Rise>
          <View style={[styles.who, { gap: tokens.space["3"] }]}>
            <PersonAvatar
              name={coach.displayName}
              photoUrl={coach.avatarUrl}
              ring
              size={96}
            />
            <Title style={[styles.centre, { color: tokens.brand.salt }]}>
              {coach.displayName}
            </Title>
            <Text
              style={[styles.centre, { color: tokens.brand.dune }]}
              variant="phone-meta"
            >
              {[coach.organizationName, coach.homeMarket]
                .filter(Boolean)
                .join(" · ")}
            </Text>
          </View>
        </Rise>
        <View style={[styles.facts, { gap: tokens.space["2"] }]}>
          {facts.map((fact) => (
            <Chip key={fact} label={fact} tone="text" wash="surface-raised" />
          ))}
        </View>
        <Text tone="text" variant="phone-body">
          {coach.bio ??
            `${coach.displayName} coaches through ${coach.organizationName}. Their lessons and sessions are below.`}
        </Text>
        {onPrimary && primaryLabel ? (
          <Button
            label={primaryLabel}
            onPress={onPrimary}
            testID="coach-profile-primary"
          />
        ) : null}
      </View>
    </ThemeOverride>
  );
}

export function CoachProfileModal({
  coach,
  onClose,
  onOpenSession,
}: {
  readonly coach?: MobileCoach;
  readonly onClose: () => void;
  readonly onOpenSession: (session: Session) => void;
}) {
  const { colors, tokens } = useTheme();
  const nightTile = useNightTile();
  const haptics = useHaptics();
  const onOpenSessionRef = useRef(onOpenSession);
  onOpenSessionRef.current = onOpenSession;
  const transitionRef = useRef<
    ReturnType<typeof createDeferredModalTransition<Session>> | undefined
  >(undefined);
  if (!transitionRef.current) {
    transitionRef.current = createDeferredModalTransition<Session>({
      onComplete: (session) => onOpenSessionRef.current(session),
    });
  }
  const transition = transitionRef.current;
  useEffect(() => () => transition.cancel(), [transition]);

  if (!coach) return null;

  const openService = (slug: string) => {
    haptics.confirmed(0);
    void WebBrowser.openBrowserAsync(serviceUrl(coach, slug));
  };
  const openSession = (session: Session) => {
    haptics.confirmed(0);
    // The sheet closes first; the session opens once it has gone.
    transition.schedule(session);
    onClose();
  };
  const firstService = coach.services[0];
  const firstSession = coach.upcomingSessions[0];
  const primary = firstService
    ? {
        label: "See times and prices",
        onPress: () => openService(firstService.slug),
      }
    : firstSession
      ? {
          label: `Join ${firstSession.title}`,
          onPress: () => openSession(firstSession),
        }
      : null;

  return (
    <Modal
      animationType="slide"
      onDismiss={transition.complete}
      onRequestClose={onClose}
      presentationStyle="pageSheet"
      visible
    >
      <SafeAreaView
        edges={["bottom"]}
        style={[styles.fill, { backgroundColor: colors.ground }]}
        testID="coach-profile"
      >
        <ScrollView
          contentContainerStyle={{ paddingBottom: tokens.space["8"] }}
        >
          <CoachHead
            coach={coach}
            onClose={onClose}
            onPrimary={primary?.onPress}
            primaryLabel={primary?.label}
          />
          <View
            style={{
              padding: tokens.space["4"],
              gap: tokens.space["6"],
            }}
          >
            <View style={{ gap: tokens.space["3"] }}>
              <SectionHead title="Ways to train" />
              {coach.services.length ? (
                <Rally>
                  {coach.services.map((service) => {
                    const price = coachServicePrice(service);
                    return (
                      <Pressable
                        accessibilityHint="Opens live availability on Duna"
                        accessibilityLabel={`${service.title}. ${price ?? ""}`}
                        accessibilityRole="button"
                        key={service.id}
                        onPress={() => openService(service.slug)}
                        style={({ pressed }) => [
                          styles.card,
                          {
                            borderRadius: tokens.radius.xl,
                            padding: tokens.space["4"],
                            gap: tokens.space["2"],
                            marginBottom: tokens.space["2"],
                            backgroundColor: colors.surface,
                            borderColor: colors.line,
                          },
                          pressed ? PRESSED : null,
                        ]}
                      >
                        <Text tone="text-2" variant="micro" weight={600}>
                          {service.subtype.replaceAll("-", " ")}
                        </Text>
                        <Text variant="phone-body" weight={600}>
                          {service.title}
                        </Text>
                        <Text
                          numberOfLines={3}
                          tone="text-2"
                          variant="phone-meta"
                        >
                          {service.shortSummary ??
                            service.description ??
                            "See live availability and booking options."}
                        </Text>
                        <View
                          style={[styles.cardFoot, { gap: tokens.space["2"] }]}
                        >
                          {price ? (
                            <Chip
                              label={price}
                              tone="on-action-soft"
                              wash="action-soft"
                            />
                          ) : (
                            <View />
                          )}
                          <View style={[styles.cardFoot, { gap: 4 }]}>
                            <Text
                              tone="action"
                              variant="phone-meta"
                              weight={600}
                            >
                              Times and booking
                            </Text>
                            <Icon
                              name="chevron-right"
                              size="inline"
                              tone="action"
                            />
                          </View>
                        </View>
                      </Pressable>
                    );
                  })}
                </Rally>
              ) : (
                <Text tone="text-2" variant="phone-meta">
                  {`${coach.displayName} has no bookable lessons listed yet. Sessions they run appear below as they are published.`}
                </Text>
              )}
            </View>

            {coach.upcomingSessions.length ? (
              <View style={{ gap: tokens.space["3"] }}>
                <SectionHead title="Upcoming sessions" />
                <Rally>
                  {coach.upcomingSessions.map((session) => {
                    const when = sessionWhen(session);
                    return (
                      <Pressable
                        accessibilityHint="Opens the session"
                        accessibilityLabel={`${session.title}. ${when.time}${session.venueName ? `, ${session.venueName}` : ""}`}
                        accessibilityRole="button"
                        key={session.id}
                        onPress={() => openSession(session)}
                        style={({ pressed }) => [
                          styles.card,
                          styles.session,
                          {
                            borderRadius: tokens.radius.xl,
                            padding: tokens.space["3"],
                            gap: tokens.space["3"],
                            marginBottom: tokens.space["2"],
                            backgroundColor: colors.surface,
                            borderColor: colors.line,
                          },
                          pressed ? PRESSED : null,
                        ]}
                      >
                        <View
                          style={[
                            styles.tile,
                            {
                              borderRadius: tokens.radius.lg,
                              backgroundColor: nightTile,
                            },
                          ]}
                        >
                          <Text
                            maxFontSizeMultiplier={1.3}
                            style={{ color: tokens.brand.salt }}
                            variant="micro"
                            weight={600}
                          >
                            {when.month}
                          </Text>
                          <Text
                            maxFontSizeMultiplier={1.3}
                            style={{ color: tokens.brand.salt }}
                            tabular
                            variant="phone-heading"
                          >
                            {when.day}
                          </Text>
                        </View>
                        <View style={[styles.fill, { gap: 2 }]}>
                          <Text variant="phone-body" weight={600}>
                            {session.title}
                          </Text>
                          <Text tone="text-2" variant="phone-meta">
                            {[when.time, session.venueName]
                              .filter(Boolean)
                              .join(" · ")}
                          </Text>
                        </View>
                        <Icon
                          name="chevron-right"
                          size="inline"
                          tone="text-3"
                        />
                      </Pressable>
                    );
                  })}
                </Rally>
              </View>
            ) : null}
          </View>
        </ScrollView>
      </SafeAreaView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  centre: { textAlign: "center" },
  head: { overflow: "hidden" },
  backdrop: { position: "absolute", right: -40, top: 40 },
  headTop: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  who: { alignItems: "center" },
  facts: { flexDirection: "row", flexWrap: "wrap", justifyContent: "center" },
  card: { borderWidth: StyleSheet.hairlineWidth },
  cardFoot: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  session: { flexDirection: "row", alignItems: "center" },
  tile: {
    width: 54,
    minHeight: 58,
    alignItems: "center",
    justifyContent: "center",
    paddingVertical: 6,
  },
});
