/**
 * A club's page in the app (M-TOUR, the Duna Live look): a page sheet with
 * the club's own page, one product at a time with its checkout, and the
 * waiver a purchase may require. What it loads, sells and confirms is in
 * `use-club-page.ts`; this file decides which view shows.
 */
import type { DunaTheme } from "@duna/ui/tokens";
import { useEffect, useState } from "react";
import { Modal } from "react-native";
import {
  ErrorState,
  LoadingState,
  TitleRegion,
  useTheme,
} from "@duna/ui/native";
import { SheetColumn, SheetScroll } from "../../pickup/sheet";
import {
  clubPurchaseDestination,
  type FlowDestination,
} from "../../../app/finish-flow";
import { addToCalendar } from "../../booking/court/calendar-and-places";
import type { NextStep } from "./club-checkout";
import { ClubHome, clubDisplayName } from "./ClubHome";
import type { Coach } from "./club-page-model";
import { LessonTimes } from "./LessonTimes";
import { ClubBand } from "./parts";
import { ProductDetail } from "./ProductDetail";
import { useClubPage } from "./use-club-page";
import { WaiverSheet } from "./WaiverSheet";

export function OrganizationExperienceModal({
  onClose,
  onDismiss,
  onFinished,
  onOpenCoach,
  onOpenEvent,
  onOpenVenue,
  slug,
  intent,
}: {
  readonly onClose: () => void;
  readonly onDismiss?: () => void;
  /**
   * The page is closed with a purchase confirmed on it: the shell shows
   * what was bought, never the club page or the product underneath.
   */
  readonly onFinished: (destination: FlowDestination) => void;
  readonly onOpenCoach: (coach: Coach) => void;
  readonly onOpenEvent: (eventId: string, eventSlug: string) => void;
  readonly onOpenVenue: (venueId: string) => void;
  readonly slug?: string;
  /** Open straight on "Add credits" (from the wallet). */
  readonly intent?: "add-credits";
  /** Not read: the page follows the app's theme. Kept for the caller. */
  readonly theme?: DunaTheme;
}) {
  const { colors } = useTheme();
  const page = useClubPage(slug);
  const [lessonOrderId, setLessonOrderId] = useState<string>();
  useEffect(() => setLessonOrderId(undefined), [slug]);
  const { storefront } = page;
  const item = page.product.item;
  const openAddCredits = page.checkout.openAddCredits;
  const storefrontSlug = storefront?.slug;
  useEffect(() => {
    if (intent === "add-credits" && storefrontSlug === slug) {
      void openAddCredits();
    }
    // Once per opening of a club with this intent.
  }, [intent, slug, storefrontSlug]);
  /** Next steps that leave the club page. */
  const onNext = (step: NextStep) => {
    if (step.kind === "book-court") {
      onOpenVenue(step.venueId);
      return;
    }
    if (step.kind === "booking" && item) {
      const venue = storefront?.venues[0];
      void addToCalendar({
        title: item.title,
        startsAt: step.startsAt,
        endsAt: step.endsAt,
        location: venue?.name,
      });
      return;
    }
    if (step.kind === "pick-time" && step.orderId) {
      setLessonOrderId(step.orderId);
    }
  };
  // A lesson given its time on this page (a paid lesson's "Pick a time").
  const [lessonBooked, setLessonBooked] = useState<{
    readonly title: string;
    readonly startsAt: string;
  }>();
  useEffect(() => setLessonBooked(undefined), [slug]);
  const done =
    page.checkout.state.phase === "done" ? page.checkout.state : undefined;
  const finished: FlowDestination | undefined = lessonBooked
    ? { kind: "booked-session", ...lessonBooked }
    : done && storefront
      ? clubPurchaseDestination({
          item: done.attempt.item,
          organizationId: storefront.organizationId,
          occurrence:
            done.confirmation.next.kind === "booking"
              ? done.confirmation.next
              : undefined,
        })
      : undefined;
  const close = finished
    ? () => {
        // The confirmation has been left: the page opens clean next time.
        page.checkout.next({ kind: "club", label: "" });
        onFinished(finished);
      }
    : onClose;
  const ready = !page.loading && !page.error && storefront;
  return (
    <Modal
      animationType="slide"
      onDismiss={onDismiss}
      onRequestClose={item && !finished ? page.product.close : close}
      presentationStyle="pageSheet"
      statusBarTranslucent={false}
      visible={Boolean(slug)}
    >
      <TitleRegion name="club-page">
        <SheetColumn style={{ backgroundColor: colors.ground }}>
          {!ready ? (
            <SheetScroll
              band={
                <ClubBand
                  closeLabel="Close club"
                  onClose={onClose}
                  title={page.loading ? "Club" : clubDisplayName(storefront)}
                />
              }
              testID="club-page-state"
            >
              {page.loading ? (
                <LoadingState
                  count={3}
                  label="Opening the club"
                  loading
                  skeleton="card"
                />
              ) : (
                <ErrorState
                  onRetry={page.retry}
                  reference={page.errorReference}
                  text={page.error}
                  title="This club page is not ready."
                />
              )}
            </SheetScroll>
          ) : lessonOrderId ? (
            <LessonTimes
              onBack={() => {
                setLessonOrderId(undefined);
                page.product.close();
                void page.lessons.load();
              }}
              onBooked={setLessonBooked}
              onClose={close}
              orderId={lessonOrderId}
              storefront={storefront}
            />
          ) : item ? (
            <ProductDetail
              item={item}
              onClose={close}
              onNext={onNext}
              page={page}
              storefront={storefront}
            />
          ) : (
            <ClubHome
              onClose={close}
              onNext={onNext}
              onOpenLesson={setLessonOrderId}
              onOpenCoach={onOpenCoach}
              onOpenEvent={onOpenEvent}
              onOpenVenue={onOpenVenue}
              page={page}
              storefront={storefront}
            />
          )}
        </SheetColumn>
      </TitleRegion>
      <WaiverSheet waiver={page.waiver} />
    </Modal>
  );
}
