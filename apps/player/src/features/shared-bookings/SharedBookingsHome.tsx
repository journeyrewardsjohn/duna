/**
 * Play, above discovery (SPLIT): the shared bookings that still need
 * something from the person, most urgent first, each as the status card;
 * under them a compact "Updates" group of shared-booking notices (the app
 * has no notifications list), marked read once shown. Nothing renders when
 * there is nothing to do.
 */
import { Linking, View } from "react-native";
import { Rally, Text, useTheme } from "@duna/ui/native";
import { useEffect, useRef } from "react";
import { useShell } from "../../app/ShellContext";
import { Row, SectionHead } from "../../app/ui";
import { Refusal } from "./parts";
import { SharedBookingCard } from "./SharedBookingCard";
import {
  byUrgency,
  orderNotices,
  unreadNoticeIds,
} from "./shared-booking-model";
import {
  useMySharedBookings,
  useSharedBookingsApi,
  useSharedNotices,
} from "./use-shared-bookings";

const NOTICES_SHOWN = 4;

export function SharedBookingsHome() {
  const { tokens } = useTheme();
  const shell = useShell();
  const api = useSharedBookingsApi();
  const mine = useMySharedBookings();
  const notices = useSharedNotices();
  const bookings = byUrgency(mine.data ?? []);
  const updates = orderNotices(notices.data ?? []).slice(0, NOTICES_SHOWN);

  // Shown is read: once per notice, without re-reading the list.
  const marked = useRef(new Set<string>());
  const unread = unreadNoticeIds(updates)
    .filter((id) => !marked.current.has(id))
    .join(",");
  useEffect(() => {
    if (!api || !unread) return;
    const ids = unread.split(",");
    for (const id of ids) marked.current.add(id);
    void api.markNoticesRead(ids).catch(() => undefined);
  }, [api, unread]);

  if (bookings.length === 0 && updates.length === 0 && !mine.error) return null;
  return (
    <View style={{ gap: tokens.space["3"] }} testID="home-shared-bookings">
      {bookings.length > 0 ? (
        <>
          <SectionHead title="Shared bookings" />
          <Rally>
            {bookings.map((booking) => (
              <View
                key={booking.bookingId}
                style={{ marginBottom: tokens.space["3"] }}
              >
                <SharedBookingCard
                  booking={booking}
                  onOpenBooking={shell.openBooking}
                  onOpenMatch={(pickupSessionId) =>
                    void Linking.openURL(
                      `duna://match/pickup-${pickupSessionId}`,
                    )
                  }
                />
              </View>
            ))}
          </Rally>
        </>
      ) : mine.error && !mine.data ? (
        <Refusal
          action={{ label: "Try again", onPress: mine.reload }}
          message={mine.error}
          reference={mine.reference}
        />
      ) : null}
      {updates.length > 0 ? (
        <View testID="home-shared-updates">
          <SectionHead title="Updates" />
          {updates.map((notice) => (
            <Row
              accessibilityHint="Opens what this is about"
              icon="message"
              key={notice.id}
              onPress={() => void Linking.openURL(notice.deepLink)}
              summary={notice.body}
              title={notice.title}
              trailing={
                notice.read ? undefined : (
                  <Text tone="text-2" variant="phone-meta" weight={600}>
                    New
                  </Text>
                )
              }
            />
          ))}
        </View>
      ) : null}
    </View>
  );
}
