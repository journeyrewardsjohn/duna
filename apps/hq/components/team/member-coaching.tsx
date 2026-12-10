"use client";

import { Switch, useOptimisticAction } from "@duna/ui/tideline";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { setCoachingAction } from "@/app/(next)/(hq)/team/actions";
import { unwrap } from "../money/money-action-result";
import { firstName, type StaffRole } from "./team-model";

/**
 * "Activate for coaching": a Director or Manager who also coaches. On, they
 * are one of the club's coaches everywhere a coach is counted. It applies as
 * soon as it is flipped and goes back, with a message, if the save fails. A
 * Coach always coaches, so theirs is on and locked.
 */
export function MemberCoaching({
  personId,
  displayName,
  role,
  coachingActive,
  canChange,
}: {
  readonly personId: string;
  readonly displayName: string;
  readonly role: StaffRole;
  readonly coachingActive: boolean;
  readonly canChange: boolean;
}) {
  const router = useRouter();
  const [on, setOn] = useState(coachingActive);
  const first = firstName(displayName);
  const toggle = useOptimisticAction<[boolean]>({
    apply: (next) => {
      const before = on;
      setOn(next);
      return () => setOn(before);
    },
    commit: async (next) => {
      unwrap(
        await setCoachingAction({
          personId,
          coachingActive: next,
          idempotencyKey: crypto.randomUUID(),
        }),
      );
      router.refresh();
    },
    messages: {
      error: (next) =>
        `Coaching wasn't turned ${next ? "on" : "off"} for ${first}. Nothing was changed.`,
    },
  });
  if (role === "coach") {
    return (
      <Switch
        checked
        description={`${first} is a coach, so this is always on.`}
        disabled
        label="Activate for coaching"
      />
    );
  }
  return (
    <Switch
      checked={on}
      description={
        canChange
          ? "Counts as a coach for lessons, sessions and the public coach list."
          : `Counts as a coach for lessons, sessions and the public coach list. Only the owner or a manager of ${first}'s access can change it.`
      }
      disabled={!canChange}
      label="Activate for coaching"
      onCheckedChange={(next) => {
        void toggle.run(next);
      }}
      pending={toggle.pending > 0}
    />
  );
}
