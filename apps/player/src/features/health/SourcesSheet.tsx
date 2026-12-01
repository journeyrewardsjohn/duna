/**
 * Sources (M-HEALTH): one sheet for where the numbers come from. The Apple
 * Health connection, what Duna reads, Sync now, how far the history import
 * has got, the way to iPhone Settings, and Disconnect (which deletes what
 * Duna imported, after a confirmation). Choosing categories is a step of the
 * same sheet; Apple's own permission sheet follows it.
 */
import type { HealthCategory } from "@duna/api";
import { useEffect, useState } from "react";
import { Alert, Linking, StyleSheet, View } from "react-native";
import {
  ErrorState,
  Icon,
  Rise,
  StatusChip,
  Text,
  UpdatingLine,
  useHaptics,
  useTheme,
} from "@duna/ui/native";
import { Button } from "../messages/parts";
import {
  CATEGORY_COPY,
  categoriesAllowed,
  historyLine,
  IMPORT_PROGRESS,
  IMPORT_STEPS,
  importCopy,
  importStep,
  syncPill,
  type ImportStatus,
} from "./health-model";
import { CheckRow, HealthSheet } from "./parts";
import type { Failure, HealthState } from "./use-health";

/** The running import: what is happening, how far, and the three steps. */
export function ImportProgress({
  status,
  onDark = false,
}: {
  readonly status: ImportStatus;
  readonly onDark?: boolean;
}) {
  const { colors, tokens } = useTheme();
  const copy = importCopy(status);
  const reached = importStep(status.phase);
  const ink = onDark ? colors["on-sf"] : colors.text;
  const muted = onDark ? colors["on-sf-muted"] : colors["text-2"];
  const percent = Math.round(IMPORT_PROGRESS[status.phase] * 100);
  return (
    <View style={{ gap: tokens.space["3"] }} testID="health-import">
      <View style={{ gap: tokens.space["1"] }}>
        <Text style={{ color: ink }} variant="phone-heading">
          {copy.title}
        </Text>
        <Text style={{ color: muted }} variant="phone-body">
          {copy.body}
        </Text>
      </View>
      <View
        accessibilityLabel={`Import ${percent} percent. ${copy.count}`}
        accessibilityRole="progressbar"
        accessibilityValue={{ min: 0, max: 100, now: percent }}
        accessible
        style={[
          styles.track,
          { backgroundColor: onDark ? colors["glass-fill"] : colors.line },
        ]}
      >
        <Rise from="left" mode="grow" trigger={status.phase}>
          <View
            style={[
              styles.fill,
              { width: `${percent}%`, backgroundColor: ink },
            ]}
          />
        </Rise>
      </View>
      <View style={styles.steps}>
        {IMPORT_STEPS.map((step, index) => {
          const done = index < reached;
          return (
            <View key={step} style={styles.step}>
              <Icon
                color={done ? ink : muted}
                name={done ? "check" : "minus"}
                size="chip"
              />
              <Text
                style={{ color: done ? ink : muted }}
                variant="micro"
                weight={600}
              >
                {step}
              </Text>
            </View>
          );
        })}
      </View>
      <Text style={{ color: muted }} tabular variant="phone-meta">
        {`${copy.count}. You can keep using Duna.`}
      </Text>
    </View>
  );
}

export function SourcesSheet({
  health,
  visible,
  onClose,
  start = "overview",
}: {
  readonly health: HealthState;
  readonly visible: boolean;
  readonly onClose: () => void;
  /** `choose` opens on the category step (Connect Apple Health). */
  readonly start?: "overview" | "choose";
}) {
  const { colors, tokens } = useTheme();
  const haptics = useHaptics();
  const connection = health.dashboard?.connection;
  const connected = connection?.status === "active";
  const allowed = categoriesAllowed(health.eligibility?.allowedCategories);
  const [step, setStep] = useState<"overview" | "choose">(start);
  const [chosen, setChosen] = useState<readonly HealthCategory[]>(allowed);
  const [failure, setFailure] = useState<Failure>();
  const [working, setWorking] = useState(false);
  const enabledKey = connection?.enabledCategories.join(",") ?? "";
  const allowedKey = allowed.join(",");
  useEffect(() => {
    if (!visible) return;
    setStep(start);
    setFailure(undefined);
    setChosen(
      connection?.enabledCategories.length
        ? allowed.filter((item) => connection.enabledCategories.includes(item))
        : allowed,
    );
  }, [visible, start, enabledKey, allowedKey]);

  const pill = syncPill({
    preview: false,
    connected,
    syncing: health.syncing,
    paused: Boolean(health.paused),
    lastSyncedAt: connection?.lastSyncedAt,
    now: health.now,
    timeZone: health.timeZone,
  });
  const syncRefusal = health.eligibility?.actions.sync;
  const blocked = syncRefusal && !syncRefusal.allowed;
  const under18 = allowed.length < 4;

  const connect = async () => {
    if (chosen.length === 0 || working) return;
    setWorking(true);
    setFailure(undefined);
    // The import shows on the screen behind; the sheet steps aside for
    // Apple's own permission sheet.
    onClose();
    const outcome = await health.connect(chosen);
    setWorking(false);
    if (outcome.ok) haptics.confirmed(2);
    else {
      haptics.refused();
      Alert.alert(outcome.failure.title, outcome.failure.text);
    }
  };

  const disconnect = () =>
    Alert.alert(
      "Disconnect Apple Health?",
      "Duna deletes every Health record it imported and ends all sharing. What Apple Health lets Duna read is managed separately, in Settings.",
      [
        { text: "Cancel", style: "cancel" },
        {
          text: "Delete imported data",
          style: "destructive",
          onPress: () => {
            setWorking(true);
            setFailure(undefined);
            void health.disconnect().then((outcome) => {
              setWorking(false);
              if (outcome.ok) {
                haptics.confirmed(2);
                onClose();
              } else {
                haptics.refused();
                setFailure(outcome.failure);
              }
            });
          },
        },
      ],
    );

  if (step === "choose")
    return (
      <HealthSheet
        eyebrow="Apple Health"
        footer={
          <>
            <Button
              busy={working}
              disabled={chosen.length === 0 || !health.available || blocked}
              label="Continue to Apple's permission sheet"
              onPress={() => void connect()}
              testID="health-connect-continue"
            />
            {connected ? (
              <Button
                kind="quiet"
                label="Back to Sources"
                onPress={() => setStep("overview")}
              />
            ) : null}
          </>
        }
        onClose={onClose}
        testID="health-connect-sheet"
        title="Choose what Duna reads"
        visible={visible}
      >
        <Text tone="text-2" variant="phone-body">
          Pick only what you want read. Apple shows its own permission sheet
          next, and never tells Duna what you turned off there.
        </Text>
        {under18 ? (
          <Text tone="text-2" variant="phone-body">
            For players under 18, Duna reads only heart rate, workouts, active
            energy and exercise minutes.
          </Text>
        ) : null}
        {blocked ? (
          <Text variant="phone-body">
            {syncRefusal.message ?? "Duna Health is not available."}
          </Text>
        ) : null}
        {!health.available ? (
          <Text variant="phone-body">
            Apple Health is not on this device. Open Duna on your iPhone to
            connect it.
          </Text>
        ) : null}
        <View style={{ gap: tokens.space["2"] }}>
          {allowed.map((category) => (
            <CheckRow
              checked={chosen.includes(category)}
              detail={CATEGORY_COPY[category].reads}
              key={category}
              onPress={() =>
                setChosen((current) =>
                  current.includes(category)
                    ? current.filter((item) => item !== category)
                    : [...current, category],
                )
              }
              testID={`health-connect-${category}`}
              title={CATEGORY_COPY[category].label}
            />
          ))}
        </View>
        <View
          style={{
            gap: tokens.space["1"],
            padding: tokens.space["3"],
            borderRadius: tokens.radius.field,
            backgroundColor: colors["surface-sunken"],
          }}
        >
          <Text variant="phone-body" weight={600}>
            What Duna does with it
          </Text>
          <Text tone="text-2" variant="phone-meta">
            No ads and no sale. Nothing is written to Apple Health. Every value
            is encrypted before it is stored, and raw Health data is never sent
            to an AI provider. Readiness is training guidance, not medical
            advice.
          </Text>
        </View>
      </HealthSheet>
    );

  const history =
    health.historyComplete === undefined && health.records === 0
      ? null
      : historyLine({
          complete: health.historyComplete ?? false,
          records: health.records,
          stored: connection?.importedSampleCount !== undefined,
          remaining: health.remainingMetrics,
          earliest: connection?.earliestSampleAt
            ? new Intl.DateTimeFormat("en-US", {
                month: "short",
                year: "numeric",
              }).format(new Date(connection.earliestSampleAt))
            : undefined,
        });

  return (
    <HealthSheet
      eyebrow="Sources"
      onClose={onClose}
      testID="health-sources-sheet"
      title="Where this comes from"
      visible={visible}
    >
      <View
        style={[
          styles.source,
          {
            gap: tokens.space["3"],
            padding: tokens.space["3"],
            borderRadius: tokens.radius.field,
            borderColor: colors.line,
          },
        ]}
      >
        <View
          style={[styles.mark, { backgroundColor: colors["surface-sunken"] }]}
        >
          <Icon name="heart-rate" size="control" />
        </View>
        <View style={[styles.flex, { gap: 2 }]}>
          <Text variant="phone-body" weight={600}>
            Apple Health
          </Text>
          <Text tone="text-2" variant="phone-meta">
            {connected
              ? pill.text
              : health.available
                ? "Not connected"
                : "Not on this device"}
          </Text>
        </View>
        <StatusChip
          tone={connected ? (health.paused ? "warn" : "ok") : "neutral"}
        >
          {connected ? (health.paused ? "Paused" : "Connected") : "Off"}
        </StatusChip>
      </View>
      <UpdatingLine active={health.syncing} label="Syncing with Apple Health" />

      {health.importStatus ? (
        <ImportProgress status={health.importStatus} />
      ) : null}

      {health.paused ? (
        <ErrorState
          compact
          onRetry={() => void health.sync()}
          reference={health.pausedReference}
          text={health.paused}
          title="Health sync paused"
        />
      ) : null}

      {connected ? (
        <>
          <View style={{ gap: tokens.space["2"] }}>
            <Text accessibilityRole="header" variant="phone-heading">
              What Duna reads
            </Text>
            {categoriesAllowed(connection?.enabledCategories).map(
              (category) => (
                <View key={category} style={{ gap: 2 }}>
                  <Text variant="phone-body" weight={600}>
                    {CATEGORY_COPY[category].label}
                  </Text>
                  <Text tone="text-2" variant="phone-meta">
                    {CATEGORY_COPY[category].reads}
                  </Text>
                </View>
              ),
            )}
            <Text tone="text-2" variant="phone-meta">
              Duna only reads. It never writes to Apple Health. Readings written
              by Apple Watch, WHOOP and other connected apps keep their source.
            </Text>
          </View>

          {history ? (
            <View style={{ gap: tokens.space["1"] }} testID="health-history">
              <Text accessibilityRole="header" variant="phone-heading">
                History
              </Text>
              <Text variant="phone-body" weight={600}>
                {history.title}
              </Text>
              <Text tone="text-2" variant="phone-meta">
                {history.body}
              </Text>
            </View>
          ) : null}

          <View style={{ gap: tokens.space["2"] }}>
            <Button
              busy={health.syncing}
              icon="watch"
              label={
                health.syncing
                  ? "Syncing…"
                  : health.historyComplete === false
                    ? "Continue the import"
                    : "Sync now"
              }
              onPress={() => void health.sync()}
              testID="health-sync-now"
            />
            <Button
              kind="quiet"
              label="Change what Duna reads"
              onPress={() => setStep("choose")}
              testID="health-sources-change"
            />
            <Button
              kind="quiet"
              label="Open iPhone Settings"
              onPress={() => void Linking.openSettings()}
            />
          </View>

          {failure ? (
            <ErrorState
              compact
              reference={failure.reference || undefined}
              text={failure.text}
              title={failure.title}
            />
          ) : null}
          <Button
            busy={working}
            kind="danger"
            label="Disconnect and delete imported data"
            onPress={disconnect}
            testID="health-disconnect"
          />
        </>
      ) : (
        <>
          <Text tone="text-2" variant="phone-body">
            Connect Apple Health and Duna reads the categories you choose (never
            writes), compares them with your own history, and answers "How ready
            am I today?" each morning.
          </Text>
          <Button
            label="Connect Apple Health"
            onPress={() => setStep("choose")}
            testID="health-sources-connect"
          />
          {health.eligibility?.hasConnection ? (
            <Button
              busy={working}
              kind="danger"
              label="Delete imported Health data"
              onPress={disconnect}
            />
          ) : null}
        </>
      )}
    </HealthSheet>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  track: { height: 6, borderRadius: 3, overflow: "hidden" },
  fill: { height: 6, borderRadius: 3 },
  steps: { flexDirection: "row", gap: 16 },
  step: { flexDirection: "row", alignItems: "center", gap: 4 },
  source: {
    flexDirection: "row",
    alignItems: "center",
    borderWidth: StyleSheet.hairlineWidth,
  },
  mark: {
    width: 40,
    height: 40,
    borderRadius: 12,
    alignItems: "center",
    justifyContent: "center",
  },
});
