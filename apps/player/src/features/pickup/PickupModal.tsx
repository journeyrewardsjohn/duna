/**
 * Hosting a pickup match (M-TOUR, AGENTS.md "Player experience contract"):
 * a guided host workflow in explicit steps (the match, when and where, the
 * players, access, review) with a live player preview on glass at the top,
 * future-time validation, location confidence (a reserved Duna court, or a
 * place confirmed on the map that Duna does not reserve), and the
 * participant lock rule on the review. A Duna venue hands off to its court
 * reservation; the flow ends on a receipt the host invites from.
 *
 * The sheet's top is the Night court surface with the step's title; the
 * steps are white cards on the page; the one dark button is the footer's.
 * The draft, its rules and the publish call are in `use-pickup-host`.
 */
import { Modal, StyleSheet, View } from "react-native";
import { Rise, StatusChip, Text, TitleRegion, useTheme } from "@duna/ui/native";
import { MatchHostView } from "../../../match-host-panel";
import { PlayerPickerModal } from "../../../player-social";
import { BandGlass } from "../../app/BrandBand";
import type { CourtBookingRequest } from "../courts/court-types";
import { Button } from "../messages/parts";
import { ErrorNote } from "./parts";
import {
  SheetBand,
  SheetColumn,
  SheetFooter,
  SheetScroll,
  useLegacyPalette,
} from "./sheet";
import {
  formatLabel,
  LAST_STEP,
  matchTypeLabel,
  PICKUP_STEPS,
  placesOpen,
  placesTaken,
  previewSentence,
  whenText,
  type HostedMatchSeed,
} from "./pickup-model";
import { PickupGuestEditor } from "./PickupGuestEditor";
import { PlayersStep } from "./PickupPlayersStep";
import { PickupPublished } from "./PickupPublished";
import {
  AccessStep,
  MatchStep,
  ReviewStep,
  WhenWhereStep,
} from "./PickupSteps";
import { usePickupHost, type PickupHost } from "./use-pickup-host";

/** The match as players will see it, live as the host fills it in. */
function PlayerPreview({ host }: { readonly host: PickupHost }) {
  const { colors, tokens } = useTheme();
  const when = whenText(host.start);
  const taken = placesTaken(
    host.selectedPlayers.length,
    host.guestPlayers.length,
  );
  const open = placesOpen(
    host.capacity,
    host.selectedPlayers.length,
    host.guestPlayers.length,
  );
  const named = host.title.trim().length > 0;
  const placed = host.venueName.trim().length > 0;
  return (
    <BandGlass testID="pickup-preview">
      <View
        accessibilityLabel={previewSentence({
          title: host.title,
          when,
          venueName: host.venueName,
          format: host.format,
          matchType: host.matchType,
          taken,
          open,
        })}
        accessible
        style={{ gap: tokens.space["2"] }}
      >
        <Text style={{ color: colors["on-sf-muted"] }} variant="phone-meta">
          Player preview
        </Text>
        <Text
          numberOfLines={2}
          style={{ color: named ? colors["on-sf"] : colors["on-sf-muted"] }}
          variant="phone-heading"
        >
          {named ? host.title.trim() : "Your match name"}
        </Text>
        <Text
          numberOfLines={3}
          style={{ color: colors["on-sf-muted"] }}
          tabular
          variant="phone-meta"
        >
          {[when, placed ? host.venueName.trim() : "Place not chosen yet"]
            .filter(Boolean)
            .join(" · ")}
        </Text>
        <View style={[styles.chips, { gap: tokens.space["2"] }]}>
          <StatusChip>{`${matchTypeLabel(host.matchType)} ${formatLabel(host.format)}`}</StatusChip>
          <StatusChip>{`${taken} in, ${Math.max(0, open)} open`}</StatusChip>
          <StatusChip>Free in Duna</StatusChip>
        </View>
      </View>
    </BandGlass>
  );
}

/** How far through the steps the host is, as a line on the band. */
function StepProgress({ step }: { readonly step: number }) {
  const { colors } = useTheme();
  const total = PICKUP_STEPS.length;
  return (
    <View
      accessibilityLabel={`Step ${step + 1} of ${total}`}
      accessibilityRole="progressbar"
      accessibilityValue={{ min: 0, max: total, now: step + 1 }}
      style={[styles.track, { backgroundColor: colors["glass-fill"] }]}
    >
      <View
        style={[
          styles.trackFill,
          {
            backgroundColor: colors["on-sf"],
            width: `${((step + 1) / total) * 100}%`,
          },
        ]}
      />
    </View>
  );
}

function HostSteps({ host }: { readonly host: PickupHost }) {
  const { colors } = useTheme();
  const { step, busy, mode } = host;
  const last = step === LAST_STEP;
  const preview = mode === "preview";
  return (
    <View
      style={[styles.fill, { backgroundColor: colors.ground }]}
      testID="pickup-host"
    >
      <SheetScroll
        band={
          <SheetBand
            back={
              step > 0
                ? { to: PICKUP_STEPS[step - 1]!, onPress: host.previousStep }
                : undefined
            }
            closeLabel="Close create match"
            line={`Step ${step + 1} of ${PICKUP_STEPS.length}`}
            onClose={host.close}
            title={PICKUP_STEPS[step]!}
          >
            <StepProgress step={step} />
            <PlayerPreview host={host} />
          </SheetBand>
        }
      >
        <Rise trigger={step}>
          <View style={styles.step}>
            {step === 0 ? <MatchStep host={host} /> : null}
            {step === 1 ? <WhenWhereStep host={host} /> : null}
            {step === 2 ? <PlayersStep host={host} /> : null}
            {step === 3 ? <AccessStep host={host} /> : null}
            {step === 4 ? <ReviewStep host={host} /> : null}
          </View>
        </Rise>
      </SheetScroll>
      <SheetFooter>
        {host.error ? (
          <ErrorNote message={host.error} reference={host.errorReference} />
        ) : null}
        <Button
          busy={busy}
          disabled={last && preview}
          label={
            !last
              ? "Continue"
              : preview
                ? "Sign in to publish"
                : busy
                  ? "Publishing…"
                  : "Create match"
          }
          onPress={() => (last ? void host.publish() : host.nextStep())}
          testID="pickup-continue"
        />
      </SheetFooter>
    </View>
  );
}

export function PickupModal(props: {
  readonly visible: boolean;
  readonly onClose: () => void;
  readonly onFinished?: (pickupSessionId: string) => void;
  readonly onCreated?: (title: string) => void;
  readonly initialCourtBooking?: HostedMatchSeed;
  readonly onReserveCourtVenue?: (request: CourtBookingRequest) => void;
}) {
  const host = usePickupHost(props);
  const palette = useLegacyPalette();
  const { published } = host;
  return (
    <Modal
      animationType="slide"
      onRequestClose={host.close}
      presentationStyle="pageSheet"
      visible={props.visible}
    >
      <TitleRegion name="pickup-host">
        <SheetColumn>
          {published ? (
            host.hostSheetOpen ? (
              <MatchHostView
                client={host.client}
                matchTitle={published.title}
                onClose={() => host.setHostSheetOpen(false)}
                onRosterChanged={() => void host.refresh()}
                palette={palette}
                pickupSessionId={published.pickupSessionId}
              />
            ) : (
              <PickupPublished
                onDone={host.close}
                onOpenHost={() => host.setHostSheetOpen(true)}
                published={published}
              />
            )
          ) : host.showPlayerPicker ? (
            <PlayerPickerModal
              embedded
              excludedPersonIds={[host.host.id]}
              maxSelected={Math.max(
                1,
                host.capacity - host.guestPlayers.length - 1,
              )}
              onAddProvisional={host.openGuestEditor}
              onChange={host.setSelectedPlayers}
              onClose={() => host.setShowPlayerPicker(false)}
              palette={palette}
              selected={host.selectedPlayers}
              title="Add players"
              visible
            />
          ) : host.showGuestEditor ? (
            <PickupGuestEditor host={host} />
          ) : (
            <HostSteps host={host} />
          )}
        </SheetColumn>
      </TitleRegion>
    </Modal>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  step: { gap: 12 },
  chips: { flexDirection: "row", flexWrap: "wrap" },
  track: { height: 4, borderRadius: 2, overflow: "hidden" },
  trackFill: { height: 4, borderRadius: 2 },
});
