/**
 * A puff for an everyday confirmation (checked in, booked, credits added, a
 * team complete, a first film): one small throw of powder behind the thing
 * that just confirmed, once per person per event. It is drawn where the
 * confirmation already is, so it works inside a sheet; the once-only record
 * is the host's (`claimEveryday`), keyed like the server's moment
 * (`<kind>:<id>`). Decorative: nothing is announced beyond what the
 * confirmation already says, and there is no haptic of its own.
 *
 * Put it inside the view it celebrates (it centres itself) and render it
 * only when the confirmation has just happened, never for a refund, a
 * cancellation or a failure.
 */
import { MotionPreference, PowderBurst } from "@duna/ui/native";
import { useEffect, useState } from "react";
import type { StyleProp, ViewStyle } from "react-native";
import { useMoments } from "./MomentsHost";
import type { EverydayKind } from "./moments-model";

export function EverydayPuff({
  kind,
  id,
  clubColour,
  style,
}: {
  readonly kind: EverydayKind;
  /** What confirmed: the booking, the session, the purchase. */
  readonly id: string | undefined;
  readonly clubColour?: string;
  readonly style?: StyleProp<ViewStyle>;
}) {
  const moments = useMoments();
  const [play, setPlay] = useState(false);
  useEffect(() => {
    // Claimed in an effect: once, however often the confirmation re-renders.
    if (id && moments.claimEveryday(kind, id)) setPlay(true);
  }, [id, kind]);
  if (!play) return null;
  return (
    <MotionPreference reduceMotion={moments.still ? true : null}>
      <PowderBurst
        amount="puff"
        colours={clubColour ? [clubColour] : undefined}
        style={style}
        testID={`puff-${kind}`}
        tone="golden"
      />
    </MotionPreference>
  );
}
