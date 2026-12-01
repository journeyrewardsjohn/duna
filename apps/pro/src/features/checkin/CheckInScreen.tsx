/**
 * Check in at the court (the whole-window route under Schedule): scan a
 * Duna Membership, a registration or a spectator ticket, or type its code.
 *
 * - The camera is asked for with Duna's own reason first; the phone's
 *   question comes only after Continue. Turned off, it says so with the way
 *   to Settings; with no camera (a simulator) it says that.
 * - Typing a code is on screen in every one of those states.
 * - A result is an icon with words, in its own colour role and with its own
 *   haptic: checked in, already checked in, not for here, not valid, or
 *   waiting for signal (nobody is admitted; it can be sent again).
 * - What was typed stays in the field unless Duna took the code.
 *
 * Every scan is validated by Duna; this phone keeps a short list of its own
 * scans (`scan-model.ts`).
 */
import {
  findPassCode,
  normalizeDunaMemberId,
  parseAdmissionCredential,
} from "@duna/core";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { CameraView, useCameraPermissions } from "expo-camera";
import * as Crypto from "expo-crypto";
import * as Device from "expo-device";
import { useEffect, useRef, useState } from "react";
import {
  AccessibilityInfo,
  AppState,
  Linking,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  View,
  type ScrollViewInstance,
} from "react-native";
import {
  Icon,
  LoadingState,
  Rise,
  Text,
  useHaptics,
  useTheme,
  type GlyphName,
} from "@duna/ui/native";
import { usePane } from "@duna/ui/native/layout";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useProRuntime } from "../../../runtime";
import { WindowBand } from "../../app/Band";
import { Card, SectionHead } from "../../app/ui";
import { DunaTextInput } from "../session/duna-text";
import { errorCode } from "../session/failure";
import { ActionButton, Notice } from "../session/parts";
import {
  CHECKIN_COPY,
  DEVICE_KEY,
  LEDGER_KEY,
  LEDGER_LIMIT,
  OUTCOME_LOOK,
  cameraState,
  checkInConfirmResult,
  checkInStep,
  clearsTyped,
  failureResult,
  ledgerEntry,
  ledgerTotals,
  memberResult,
  mismatchResult,
  notLiveResult,
  outcomeOf,
  readLedger,
  registrationResult,
  ticketResult,
  type CheckInChoice,
  type CredentialKind,
  type ScanLedgerEntry,
  type ScanResult,
  type ScannerMode,
} from "./scan-model";

/** One thing the person could be checked in to (`operator.checkIn`). */
type MemberActivityCandidate = CheckInChoice;

interface MemberSelection {
  /** Where the code came from, so a typed one is cleared once it is taken. */
  readonly source: "camera" | "typed";
  readonly payload: string;
  readonly scannedAt: string;
  readonly playerName: string;
  readonly memberId?: string;
  readonly candidates: readonly MemberActivityCandidate[];
}

type Validation =
  | { readonly kind: "result"; readonly result: ScanResult }
  | { readonly kind: "choose"; readonly selection: MemberSelection };

const MODES: readonly {
  readonly value: ScannerMode;
  readonly label: string;
  readonly line: string;
  readonly icon: GlyphName;
}[] = [
  {
    value: "player-check-in",
    label: "Player check-in",
    line: "Membership, registration or Member ID",
    icon: "member-card",
  },
  {
    value: "fan-ticket",
    label: "Tickets",
    line: "A spectator's ticket",
    icon: "pass",
  },
];

const WIDE = 900;
const CONTENT_WIDTH = 720;
const PRESSED = { opacity: 0.82, transform: [{ scale: 0.98 }] } as const;

async function persistLedger(entries: readonly ScanLedgerEntry[]) {
  await AsyncStorage.setItem(
    LEDGER_KEY,
    JSON.stringify(entries.slice(0, LEDGER_LIMIT)),
  );
}

function clockTime(iso: string): string {
  return new Date(iso).toLocaleTimeString("en-US", {
    hour: "numeric",
    minute: "2-digit",
    second: "2-digit",
  });
}

/** The light for scanning in the dark, on the band. Says whether it is on. */
function LightButton({
  on,
  onPress,
}: {
  readonly on: boolean;
  readonly onPress: () => void;
}) {
  const { colors, tokens } = useTheme();
  const haptics = useHaptics();
  const ink = on ? tokens.brand["night-court"] : colors["on-sf"];
  return (
    <Pressable
      accessibilityHint="Turns this phone's light on or off for scanning"
      accessibilityLabel="Light"
      accessibilityRole="switch"
      accessibilityState={{ checked: on }}
      onPress={() => {
        haptics.selection();
        onPress();
      }}
      style={({ pressed }) => [
        styles.light,
        {
          borderRadius: tokens.radius.pill,
          backgroundColor: on ? tokens.brand.dune : colors["glass-fill"],
          borderColor: on ? tokens.brand.dune : colors["glass-edge"],
        },
        pressed ? PRESSED : null,
      ]}
      testID="scanner-light"
    >
      <Icon color={ink} name="under-lights" size="inline" />
      <Text
        maxFontSizeMultiplier={1.5}
        style={{ color: ink }}
        variant="phone-meta"
        weight={600}
      >
        {on ? "Light on" : "Light"}
      </Text>
    </Pressable>
  );
}

export function CheckInScreen({ onClose }: { readonly onClose: () => void }) {
  const { client, mode: runtimeMode, refresh } = useProRuntime();
  const { colors, tokens } = useTheme();
  const haptics = useHaptics();
  const insets = useSafeAreaInsets();
  const [permission, requestPermission, getPermission] = useCameraPermissions();
  const [mountFailed, setMountFailed] = useState(false);
  const [mode, setMode] = useState<ScannerMode>("player-check-in");
  const [deviceId, setDeviceId] = useState<string>();
  const [ledger, setLedger] = useState<readonly ScanLedgerEntry[]>([]);
  const [result, setResult] = useState<ScanLedgerEntry>();
  const [locked, setLocked] = useState(false);
  const [checking, setChecking] = useState(false);
  const [torch, setTorch] = useState(false);
  const [manualValue, setManualValue] = useState("");
  const [syncing, setSyncing] = useState(false);
  const [memberSelection, setMemberSelection] = useState<MemberSelection>();
  const pane = usePane();
  // "Type a code instead" scrolls to the field and focuses it.
  const [focusManual, setFocusManual] = useState(0);
  const manualY = useRef(0);
  const scroller = useRef<ScrollViewInstance | null>(null);
  const inFlight = useRef(false);
  const preview = runtimeMode !== "live";

  const camera = cameraState({
    available: Platform.OS !== "web" && Device.isDevice && !mountFailed,
    permission,
  });

  useEffect(() => {
    let active = true;
    void Promise.all([
      AsyncStorage.getItem(DEVICE_KEY),
      AsyncStorage.getItem(LEDGER_KEY),
    ])
      .then(async ([storedDevice, storedLedger]) => {
        const nextDevice = storedDevice || Crypto.randomUUID();
        if (!storedDevice) await AsyncStorage.setItem(DEVICE_KEY, nextDevice);
        if (!active) return;
        setDeviceId(nextDevice);
        setLedger(readLedger(storedLedger));
      })
      .catch(() => {
        // Without storage the scanner still works; it keeps no list.
        if (active) setDeviceId(Crypto.randomUUID());
      });
    return () => {
      active = false;
    };
  }, []);

  // Back from Settings: read the camera permission again.
  useEffect(() => {
    const subscription = AppState.addEventListener("change", (state) => {
      if (state === "active") void getPermission().catch(() => undefined);
    });
    return () => subscription.remove();
  }, [getPermission]);

  async function validate(
    payload: string,
    expectedMode: ScannerMode,
    scannedAt: string,
    offline: boolean,
    source: "camera" | "typed",
    selectedActivity?: MemberActivityCandidate,
  ): Promise<Validation> {
    const credential = parseAdmissionCredential(payload);
    // A Duna pass code, the earlier credential or a typed member number.
    const isMember = Boolean(
      findPassCode(payload) || normalizeDunaMemberId(payload),
    );
    if (!client || preview || !deviceId)
      return { kind: "result", result: notLiveResult(expectedMode) };
    const found: CredentialKind = isMember
      ? "member"
      : (credential?.kind ?? "unknown");
    const mismatch = mismatchResult(expectedMode, found);
    if (mismatch) return { kind: "result", result: mismatch };
    if (expectedMode === "player-check-in" && isMember) {
      // The same two calls HQ's scan station makes (docs/product/check-in.md):
      // the server decides who it is, what they can be checked in to and
      // what this coach may see.
      const confirm = async (playerName: string, choice: CheckInChoice) =>
        checkInConfirmResult(
          await client.operator.checkIn.confirm.mutate({
            personId: choice.personId,
            target: {
              kind: choice.activityType as "catalog-session",
              id: choice.activityId,
            },
            at: scannedAt,
            surface: "pro",
            method: source === "camera" ? "camera" : "typed-code",
            idempotencyKey: Crypto.randomUUID(),
          }),
          playerName,
          choice,
        );
      if (selectedActivity) {
        return {
          kind: "result",
          result: await confirm(
            memberSelection?.playerName ?? "Member",
            selectedActivity,
          ),
        };
      }
      const step = checkInStep(
        await client.operator.checkIn.resolve.mutate({
          code: payload,
          at: scannedAt,
        }),
      );
      if (step.kind === "result") return step;
      if (step.kind === "confirm") {
        return {
          kind: "result",
          result: await confirm(step.playerName, step.choice),
        };
      }
      return {
        kind: "choose",
        selection: {
          source,
          payload,
          scannedAt,
          playerName: step.playerName,
          candidates: step.choices,
        },
      };
    }
    if (expectedMode === "player-check-in") {
      const registration = await client.operator.scanPlayerRegistration.mutate({
        registrationId: credential!.token,
        deviceId,
        scannedAt,
        offline,
        idempotencyKey: Crypto.randomUUID(),
      });
      return { kind: "result", result: registrationResult(registration) };
    }
    const ticket = await client.operator.scanTicket.mutate({
      ticketToken: credential!.token,
      deviceId,
      scannedAt,
      offline,
      idempotencyKey: Crypto.randomUUID(),
    });
    return { kind: "result", result: ticketResult(ticket) };
  }

  function feel(outcome: ScanResult["outcome"]) {
    const haptic = OUTCOME_LOOK[outcome].haptic;
    if (haptic === "success") haptics.confirmed(2);
    else if (haptic === "repeat") haptics.confirmed(1);
    else if (haptic === "refused") haptics.refused();
    else haptics.selection();
  }

  async function recordPayload(
    payload: string,
    source: "camera" | "typed",
    selectedActivity?: MemberActivityCandidate,
  ) {
    const code = payload.trim();
    // The camera waits for "Scan next"; a typed code is always a new check.
    if (!code || inFlight.current) return;
    if (source === "camera" && locked && !selectedActivity) return;
    inFlight.current = true;
    const scannedAt = new Date().toISOString();
    const held = memberSelection;
    setLocked(true);
    setChecking(true);
    setResult(undefined);
    setMemberSelection(undefined);
    let outcome: ScanResult;
    try {
      const validation = await validate(
        code,
        mode,
        selectedActivity ? (held?.scannedAt ?? scannedAt) : scannedAt,
        false,
        source,
        selectedActivity,
      );
      if (validation.kind === "choose") {
        setMemberSelection(validation.selection);
        setChecking(false);
        inFlight.current = false;
        haptics.selection();
        return;
      }
      outcome = validation.result;
    } catch (reason) {
      outcome = failureResult(mode, reason, errorCode(reason));
    }
    inFlight.current = false;
    const next = ledgerEntry(outcome, {
      id: Crypto.randomUUID(),
      scannedAt,
      payload: code,
    });
    feel(outcome.outcome);
    AccessibilityInfo.announceForAccessibility(
      `${OUTCOME_LOOK[outcome.outcome].label}. ${outcome.headline}. ${outcome.detail}`,
    );
    const nextLedger = [next, ...ledger].slice(0, LEDGER_LIMIT);
    setLedger(nextLedger);
    setResult(next);
    setChecking(false);
    // A typed code that Duna did not take stays in the field.
    if (source === "typed" && clearsTyped(outcome.outcome)) setManualValue("");
    await persistLedger(nextLedger).catch(() => undefined);
    if (outcome.outcome === "accepted") await refresh().catch(() => undefined);
  }

  async function retryPending() {
    if (!ledger.some((entry) => entry.state === "pending")) return;
    setSyncing(true);
    const nextLedger: ScanLedgerEntry[] = [];
    for (const entry of ledger) {
      if (entry.state !== "pending" || !entry.payload) {
        nextLedger.push(entry);
        continue;
      }
      try {
        const validation = await validate(
          entry.payload,
          entry.mode,
          entry.scannedAt,
          true,
          "camera",
        );
        // A member with several activities is scanned again in person.
        if (validation.kind === "choose") nextLedger.push(entry);
        else
          nextLedger.push(
            ledgerEntry(validation.result, {
              id: entry.id,
              scannedAt: entry.scannedAt,
              payload: entry.payload,
            }),
          );
      } catch {
        nextLedger.push(entry);
      }
    }
    setLedger(nextLedger);
    await persistLedger(nextLedger).catch(() => undefined);
    await refresh().catch(() => undefined);
    setSyncing(false);
    haptics.selection();
  }

  const scanNext = () => {
    setResult(undefined);
    setLocked(false);
  };
  const chooseMode = (next: ScannerMode) => {
    if (next === mode) return;
    haptics.selection();
    setMode(next);
    setResult(undefined);
    setMemberSelection(undefined);
    setLocked(false);
  };
  const typeInstead = () => {
    haptics.selection();
    scroller.current?.scrollTo?.({ y: manualY.current, animated: true });
    setFocusManual((value) => value + 1);
  };

  const totals = ledgerTotals(ledger);
  // Side by side when the window is wide (iPad, the open Duo).
  const wide = pane.width >= WIDE;
  const look = result ? OUTCOME_LOOK[outcomeOf(result)] : undefined;

  const cameraPanel = (
    <View style={{ gap: tokens.space["3"] }} testID="scanner-camera">
      {camera === "checking" ? (
        <Card>
          <LoadingState label="Checking the camera" loading skeleton="card" />
        </Card>
      ) : camera === "ask" ? (
        <StatePanel
          action={CHECKIN_COPY.ask.action}
          icon="pass"
          onAction={() => void requestPermission().catch(() => undefined)}
          onType={typeInstead}
          testID="scanner-camera-ask"
          text={CHECKIN_COPY.ask.text}
          title={CHECKIN_COPY.ask.title}
        />
      ) : camera === "denied" ? (
        <StatePanel
          action={CHECKIN_COPY.denied.action}
          icon="key"
          onAction={() => void Linking.openSettings().catch(() => undefined)}
          onType={typeInstead}
          testID="scanner-camera-denied"
          text={CHECKIN_COPY.denied.text}
          title={CHECKIN_COPY.denied.title}
        />
      ) : camera === "unavailable" ? (
        <StatePanel
          icon="info"
          onType={typeInstead}
          testID="scanner-camera-unavailable"
          text={CHECKIN_COPY.unavailable.text}
          title={CHECKIN_COPY.unavailable.title}
        />
      ) : (
        <>
          <View
            style={[
              styles.cameraShell,
              {
                borderRadius: tokens.radius.xl,
                borderColor: colors.line,
                backgroundColor: colors["surface-sunken"],
              },
            ]}
          >
            <CameraView
              barcodeScannerSettings={{ barcodeTypes: ["qr"] }}
              enableTorch={torch}
              facing="back"
              onBarcodeScanned={
                locked
                  ? undefined
                  : ({ data }) => void recordPayload(data, "camera")
              }
              onMountError={() => setMountFailed(true)}
              style={StyleSheet.absoluteFill}
            />
            <View
              pointerEvents="none"
              style={[
                styles.scanFrame,
                {
                  borderRadius: tokens.radius.xl,
                  borderColor: tokens.brand.dune,
                },
              ]}
            />
          </View>
          <Text style={styles.center} tone="text-2" variant="phone-meta">
            {locked
              ? "Scanning is paused until you choose Scan next."
              : mode === "player-check-in"
                ? "Hold a Duna Membership or registration code inside the frame."
                : "Hold one spectator ticket's code inside the frame."}
          </Text>
          <Pressable
            accessibilityRole="button"
            hitSlop={8}
            onPress={typeInstead}
            style={styles.link}
            testID="scanner-type-instead"
          >
            <Text tone="action" variant="phone-meta" weight={600}>
              {CHECKIN_COPY.manual.typeInstead}
            </Text>
          </Pressable>
        </>
      )}

      {checking ? (
        <Card>
          <LoadingState label="Checking with Duna" loading skeleton="row" />
        </Card>
      ) : null}

      {result && look ? (
        <Rise>
          <View
            accessibilityLiveRegion="assertive"
            style={[
              styles.result,
              {
                backgroundColor: colors[look.wash],
                borderRadius: tokens.radius.xl,
                borderColor: colors.line,
                padding: tokens.space["4"],
                gap: tokens.space["3"],
              },
            ]}
            testID={`scanner-result-${outcomeOf(result)}`}
          >
            <View style={styles.resultTop}>
              <Icon name={look.icon} size="nav" tone={look.ink} />
              <View style={styles.flex}>
                <Text tone={look.ink} variant="phone-meta" weight={600}>
                  {look.label}
                </Text>
                <Text accessibilityRole="header" variant="phone-heading">
                  {result.headline}
                </Text>
                <Text tone="text-2" variant="phone-body">
                  {result.detail}
                </Text>
              </View>
            </View>
            <ActionButton
              icon="pass"
              kind="primary"
              label="Scan next"
              onPress={scanNext}
              testID="scanner-next"
            />
            {result.state === "pending" ? (
              <ActionButton
                busy={syncing}
                label="Send it again now"
                onPress={() => void retryPending()}
                testID="scanner-result-retry"
              />
            ) : null}
          </View>
        </Rise>
      ) : null}

      {memberSelection ? (
        <Card testID="scanner-selection">
          <Text accessibilityRole="header" variant="phone-heading">
            {`Where is ${memberSelection.playerName} checking in?`}
          </Text>
          <Text tone="text-2" variant="phone-meta">
            {memberSelection.memberId
              ? `Duna Member ${memberSelection.memberId} is expected at more than one activity today.`
              : "This member is expected at more than one activity today."}
          </Text>
          {memberSelection.candidates.map((candidate) => (
            <ActionButton
              hint={`${new Date(candidate.startsAt).toLocaleTimeString(
                "en-US",
                { hour: "numeric", minute: "2-digit" },
              )} at ${candidate.venueName}`}
              key={`${candidate.activityType}:${candidate.activityId}`}
              label={`${candidate.title} · ${new Date(
                candidate.startsAt,
              ).toLocaleTimeString("en-US", {
                hour: "numeric",
                minute: "2-digit",
              })} · ${candidate.venueName}`}
              onPress={() =>
                void recordPayload(
                  memberSelection.payload,
                  memberSelection.source,
                  candidate,
                )
              }
              testID={`scanner-selection-${candidate.activityId}`}
            />
          ))}
          <ActionButton
            label="Cancel"
            onPress={() => {
              setMemberSelection(undefined);
              setLocked(false);
            }}
            testID="scanner-selection-cancel"
          />
        </Card>
      ) : null}
    </View>
  );

  const manualPanel = (
    <View
      onLayout={(event) => {
        manualY.current = event.nativeEvent.layout.y;
      }}
    >
      <Card testID="scanner-manual">
        <Text accessibilityRole="header" variant="phone-heading">
          {CHECKIN_COPY.manual.title}
        </Text>
        <Text tone="text-2" variant="phone-meta">
          {mode === "player-check-in"
            ? CHECKIN_COPY.manual.player
            : CHECKIN_COPY.manual.ticket}
        </Text>
        <DunaTextInput
          accessibilityLabel={
            mode === "player-check-in"
              ? "Member ID or player code"
              : "Ticket code"
          }
          autoCapitalize={mode === "player-check-in" ? "characters" : "none"}
          autoCorrect={false}
          autoFocus={focusManual > 0}
          key={focusManual}
          onChangeText={setManualValue}
          onSubmitEditing={() => void recordPayload(manualValue, "typed")}
          placeholder={
            mode === "player-check-in" ? "Member ID or code" : "Ticket code"
          }
          returnKeyType="done"
          testID="scanner-manual-input"
          value={manualValue}
        />
        <ActionButton
          busy={checking}
          disabled={!manualValue.trim()}
          hint={manualValue.trim() ? undefined : "Type or paste a code first"}
          icon="check"
          label={mode === "player-check-in" ? "Check in" : "Check ticket"}
          onPress={() => void recordPayload(manualValue, "typed")}
          testID="scanner-manual-submit"
        />
      </Card>
    </View>
  );

  const ledgerPanel = (
    <View style={{ gap: tokens.space["2"] }} testID="scanner-ledger">
      <SectionHead title="Scans on this phone" />
      <View
        accessibilityLabel={`${totals.accepted} accepted. ${totals.rejected} not admitted. ${totals.pending} waiting for signal.`}
        accessible
        style={styles.totals}
      >
        <Total label="accepted" value={totals.accepted} />
        <Total label="not admitted" value={totals.rejected} />
        <Total label="waiting" value={totals.pending} />
      </View>
      {totals.pending > 0 ? (
        <Notice
          testID="scanner-pending"
          text="Nobody was admitted on these. Send them again when you have signal."
          title={
            totals.pending === 1
              ? "1 scan is waiting for signal"
              : `${totals.pending} scans are waiting for signal`
          }
          tone="warning"
        />
      ) : null}
      {totals.pending > 0 ? (
        <ActionButton
          busy={syncing}
          label={
            totals.pending === 1
              ? "Send 1 waiting scan"
              : `Send ${totals.pending} waiting scans`
          }
          onPress={() => void retryPending()}
          testID="scanner-retry"
        />
      ) : null}
      {ledger.length === 0 ? (
        <Text tone="text-2" variant="phone-meta">
          Scans checked on this phone appear here. Duna keeps the full record.
        </Text>
      ) : (
        <Card>
          {ledger.slice(0, 12).map((entry) => {
            const row = OUTCOME_LOOK[outcomeOf(entry)];
            return (
              <View
                accessibilityLabel={`${row.label}. ${entry.headline}. ${
                  entry.mode === "player-check-in" ? "Player" : "Ticket"
                }, ${clockTime(entry.scannedAt)}`}
                accessible
                key={entry.id}
                style={styles.ledgerRow}
              >
                <Icon name={row.icon} size="control" tone={row.ink} />
                <View style={styles.flex}>
                  <Text variant="phone-body" weight={600}>
                    {entry.headline}
                  </Text>
                  <Text tabular tone="text-2" variant="phone-meta">
                    {`${row.label} · ${
                      entry.mode === "player-check-in" ? "Player" : "Ticket"
                    } · ${clockTime(entry.scannedAt)}`}
                  </Text>
                </View>
              </View>
            );
          })}
        </Card>
      )}
    </View>
  );

  return (
    <View
      style={[styles.fill, { backgroundColor: colors.ground }]}
      testID="checkin-screen"
    >
      <WindowBand
        closeLabel="Close check-in"
        closeTestID="scanner-close"
        line="One scan. The right activity."
        onClose={onClose}
        testID="checkin-band"
        title="Check in"
        trailing={
          camera === "ready" ? (
            <LightButton
              on={torch}
              onPress={() => setTorch((current) => !current)}
            />
          ) : undefined
        }
      />
      <ScrollView
        contentContainerStyle={{
          paddingTop: tokens.space["4"],
          paddingBottom: insets.bottom + tokens.space["8"],
          paddingLeft: insets.left + tokens.space["4"],
          paddingRight: insets.right + tokens.space["4"],
        }}
        keyboardShouldPersistTaps="handled"
        ref={scroller}
      >
        <View
          style={[
            styles.content,
            {
              gap: tokens.space["4"],
              maxWidth: wide ? CONTENT_WIDTH * 1.5 : CONTENT_WIDTH,
            },
          ]}
        >
          {preview ? (
            <Notice
              testID="scanner-preview"
              text="Sign in to the event's organization to admit anyone. Scans here are not checked."
              title="Preview: nobody is checked in"
              tone="info"
            />
          ) : null}
          <View
            accessibilityLabel="What to check"
            accessibilityRole="radiogroup"
            style={[styles.modes, { gap: tokens.space["2"] }]}
          >
            {MODES.map((option) => {
              const selected = option.value === mode;
              return (
                <Pressable
                  accessibilityLabel={`${option.label}. ${option.line}`}
                  accessibilityRole="radio"
                  accessibilityState={{ checked: selected, selected }}
                  key={option.value}
                  onPress={() => chooseMode(option.value)}
                  style={({ pressed }) => [
                    styles.mode,
                    {
                      borderRadius: tokens.radius.lg,
                      padding: tokens.space["3"],
                      backgroundColor: selected
                        ? colors["action-soft"]
                        : colors.surface,
                      borderColor: selected ? colors.action : colors.line,
                    },
                    pressed ? PRESSED : null,
                  ]}
                  testID={`scanner-mode-${option.value}`}
                >
                  <Icon
                    name={selected ? "check" : option.icon}
                    size="control"
                    tone={selected ? "text" : "text-2"}
                  />
                  <View style={styles.flex}>
                    <Text variant="phone-body" weight={600}>
                      {option.label}
                    </Text>
                    <Text tone="text-2" variant="phone-meta">
                      {option.line}
                    </Text>
                  </View>
                </Pressable>
              );
            })}
          </View>
          {wide ? (
            <View style={[styles.columns, { gap: tokens.space["5"] }]}>
              <View style={styles.flex}>{cameraPanel}</View>
              <View style={[styles.flex, { gap: tokens.space["4"] }]}>
                {manualPanel}
                {ledgerPanel}
              </View>
            </View>
          ) : (
            <>
              {cameraPanel}
              {manualPanel}
              {ledgerPanel}
            </>
          )}
        </View>
      </ScrollView>
    </View>
  );
}

/** A camera state that is not scanning: why, one way on, and typing a code. */
function StatePanel({
  icon,
  title,
  text,
  action,
  onAction,
  onType,
  testID,
}: {
  readonly icon: GlyphName;
  readonly title: string;
  readonly text: string;
  readonly action?: string;
  readonly onAction?: () => void;
  readonly onType: () => void;
  readonly testID: string;
}) {
  return (
    <Card testID={testID}>
      <Icon name={icon} size="nav" tone="text-2" />
      <Text accessibilityRole="header" variant="phone-heading">
        {title}
      </Text>
      <Text tone="text-2" variant="phone-body">
        {text}
      </Text>
      {action && onAction ? (
        <ActionButton
          kind="primary"
          label={action}
          onPress={onAction}
          testID={`${testID}-action`}
        />
      ) : null}
      <ActionButton
        label={CHECKIN_COPY.manual.typeInstead}
        onPress={onType}
        testID={`${testID}-type`}
      />
    </Card>
  );
}

function Total({
  label,
  value,
}: {
  readonly label: string;
  readonly value: number;
}) {
  return (
    <View style={styles.total}>
      <Text tabular variant="figure-sm" weight={600}>
        {String(value)}
      </Text>
      <Text tone="text-2" variant="phone-meta">
        {label}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  flex: { flex: 1, minWidth: 0 },
  center: { textAlign: "center" },
  content: { width: "100%", alignSelf: "center" },
  columns: { flexDirection: "row", alignItems: "flex-start" },
  light: {
    minHeight: 44,
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    paddingHorizontal: 14,
    borderWidth: StyleSheet.hairlineWidth,
  },
  modes: { flexDirection: "row", flexWrap: "wrap" },
  mode: {
    flexGrow: 1,
    flexBasis: 150,
    minHeight: 56,
    flexDirection: "row",
    alignItems: "flex-start",
    gap: 10,
    borderWidth: 1,
  },
  cameraShell: {
    aspectRatio: 1,
    maxHeight: 420,
    width: "100%",
    alignSelf: "center",
    alignItems: "center",
    justifyContent: "center",
    overflow: "hidden",
    borderWidth: StyleSheet.hairlineWidth,
  },
  scanFrame: { width: "62%", aspectRatio: 1, borderWidth: 3 },
  link: { minHeight: 44, alignSelf: "center", justifyContent: "center" },
  result: { borderWidth: StyleSheet.hairlineWidth },
  resultTop: { flexDirection: "row", alignItems: "flex-start", gap: 12 },
  totals: { flexDirection: "row", flexWrap: "wrap", gap: 20 },
  total: { minWidth: 72 },
  ledgerRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    minHeight: 56,
  },
});
