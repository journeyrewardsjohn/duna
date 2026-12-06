/**
 * Pro's small moments host: asks `operator.moments.pending` when Today
 * opens and when the app comes back to the front, and shows the newest
 * unseen staff moment ONCE as a calm note at the top of Today, with a puff
 * at most (a coached player's rating milestone is a plain note). It is
 * recorded as seen on the device first, then on the server (`markSeen`,
 * retried until it lands). The note is part of the page, never over it: it
 * blocks nothing, a tap closes it, there is no haptic and no sound.
 * Reduced motion and Low Power Mode get the still. VoiceOver hears the
 * moment's own label.
 */
// First, so the readable-type check reads this import by itself.
import {
  AccessibilityInfo,
  AppState,
  Pressable,
  StyleSheet,
  View,
} from "react-native";
import { momentsDemoStaffMoments } from "@duna/core/demo/moments";
import {
  Icon,
  MotionPreference,
  PowderBurst,
  Rise,
  Text,
  useTheme,
} from "@duna/ui/native";
import { useCallback, useEffect, useRef, useState } from "react";
import { useProRuntime, type ProRuntime } from "../../../runtime";
import {
  nextStaffMoment,
  staffNote,
  type StaffMoment,
  type StaffNote,
} from "./staff-moments-model";
import {
  hydrateStaffMoments,
  rememberStaffMoments,
  seenStaffMoments,
  settleStaffMoments,
  unsentStaffMoments,
} from "./staff-moments-store";
import { useLowPowerMode } from "./use-low-power";

const liveClient = (runtime: ProRuntime) =>
  runtime.mode === "live" ? runtime.client : undefined;

async function readPending(
  runtime: ProRuntime,
): Promise<readonly StaffMoment[]> {
  const client = liveClient(runtime);
  if (!client) {
    if (runtime.mode !== "preview") return [];
    return momentsDemoStaffMoments(new Date(), {
      ownOnly: false,
      paidState: true,
    }) as unknown as StaffMoment[];
  }
  const answer = await client.operator.moments.pending.query({
    surface: "pro",
  });
  return answer.moments;
}

export function StaffMomentNote() {
  const runtime = useProRuntime();
  const { colors, tokens } = useTheme();
  const lowPower = useLowPowerMode();
  const [note, setNote] = useState<StaffNote>();
  const runtimeRef = useRef(runtime);
  runtimeRef.current = runtime;
  const noteRef = useRef(note);
  noteRef.current = note;

  const flush = useCallback(() => {
    const client = liveClient(runtimeRef.current);
    const keys = [...unsentStaffMoments()];
    if (keys.length === 0) return;
    if (!client) {
      settleStaffMoments(keys);
      return;
    }
    void client.operator.moments.markSeen
      .mutate({ keys, surface: "pro" })
      .then(() => settleStaffMoments(keys))
      .catch(() => undefined);
  }, []);

  const check = useCallback(() => {
    void (async () => {
      // No note when the device's own record cannot be read.
      if (!(await hydrateStaffMoments())) return;
      flush();
      if (noteRef.current) return;
      let pending: readonly StaffMoment[];
      try {
        pending = await readPending(runtimeRef.current);
      } catch {
        return;
      }
      const moment = nextStaffMoment(pending, seenStaffMoments());
      const next = moment ? staffNote(moment) : null;
      if (!next || noteRef.current) return;
      // Seen from the moment it is on the page: it never comes back.
      rememberStaffMoments([next.key]);
      flush();
      noteRef.current = next;
      setNote(next);
      AccessibilityInfo.announceForAccessibility(next.accessibilityLabel);
    })();
  }, [flush]);

  const ready = runtime.mode === "preview" || Boolean(runtime.client);
  useEffect(() => {
    if (!ready) return;
    check();
    const subscription = AppState.addEventListener("change", (state) => {
      if (state === "active") check();
    });
    return () => subscription.remove();
  }, [check, ready]);

  if (!note) return null;
  return (
    <Rise>
      <Pressable
        accessibilityHint="Double tap to close"
        accessibilityLabel={note.accessibilityLabel}
        accessibilityRole="button"
        onPress={() => setNote(undefined)}
        style={[
          styles.note,
          {
            gap: tokens.space["3"],
            padding: tokens.space["4"],
            borderRadius: tokens.radius.xl,
            borderColor: colors.line,
            backgroundColor: colors.surface,
          },
        ]}
        testID="staff-moment-note"
      >
        <View style={styles.mark}>
          {note.puff ? (
            <MotionPreference reduceMotion={lowPower ? true : null}>
              <PowderBurst
                amount="puff"
                colours={note.clubColour ? [note.clubColour] : undefined}
                testID="staff-moment-puff"
                tone="golden"
              />
            </MotionPreference>
          ) : null}
          <Icon name="success" size="control" tone="text-2" />
        </View>
        <View style={styles.words}>
          <Text variant="phone-body" weight={600}>
            {note.title}
          </Text>
          <Text tone="text-2" variant="phone-meta">
            {note.detail}
          </Text>
        </View>
        <Icon name="close" size="chip" tone="text-2" />
      </Pressable>
    </Rise>
  );
}

const styles = StyleSheet.create({
  note: {
    flexDirection: "row",
    alignItems: "center",
    borderWidth: StyleSheet.hairlineWidth,
    overflow: "hidden",
  },
  mark: { width: 28, alignItems: "center", justifyContent: "center" },
  words: { flex: 1, gap: 2 },
});
