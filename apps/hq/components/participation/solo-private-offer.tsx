"use client";

import { MAX_PARTICIPATION_CREDITS_PER_PLAYER } from "@duna/core";
import { NumberInput, Select, Switch } from "@duna/ui/tideline";
import {
  lockPhrase,
  SOLO_PRIVATE_OPENS_CHOICES,
  type RuleDraft,
} from "./rule-model";

/**
 * "If only one player has booked, offer them a private lesson": instead of
 * the call-off, the one booked player may choose to run the session as a
 * private lesson for a price the club types here, in credits. The session
 * keeps its time and length; the coach is told. Validation is the shared
 * core's, shown with the editor's other issues.
 */
export function SoloPrivateOffer({
  draft,
  onChange,
  disabled,
  creditsAllowed,
}: {
  readonly draft: RuleDraft;
  readonly onChange: (draft: RuleDraft) => void;
  readonly disabled?: boolean;
  /** The offer is paid in credits: the offering must accept them. */
  readonly creditsAllowed: boolean;
}) {
  const applies =
    (draft.minParticipants ?? 1) >= 2 && draft.policy === "cancel";
  const set = (patch: Partial<RuleDraft>) => onChange({ ...draft, ...patch });
  const opensOptions = [
    ...SOLO_PRIVATE_OPENS_CHOICES.map((minutes) => ({
      value: String(minutes),
      label: lockPhrase(minutes),
    })),
    ...(SOLO_PRIVATE_OPENS_CHOICES.includes(draft.privateOpensMinutes)
      ? []
      : [
          {
            value: String(draft.privateOpensMinutes),
            label: lockPhrase(draft.privateOpensMinutes),
          },
        ]),
  ];
  return (
    <div className="pt-ladder">
      <Switch
        checked={draft.soloPrivate}
        description={
          !applies
            ? "Works when a session needs at least 2 players and is cancelled if fewer book."
            : creditsAllowed
              ? "Instead of cancelling, the one player who booked can choose to run it as a private lesson at the same time. They pay the difference from their credits; the coach is told."
              : "A private lesson is paid in credits. Turn on credit payment in Price first."
        }
        disabled={
          disabled || (!draft.soloPrivate && (!applies || !creditsAllowed))
        }
        label="If only one player has booked, offer them a private lesson"
        onCheckedChange={(checked) => set({ soloPrivate: checked })}
      />
      {draft.soloPrivate ? (
        <div className="pt-sentence" data-disabled={disabled || undefined}>
          <div className="pt-sentence__line">
            <span>A private lesson costs</span>
            <NumberInput
              aria-label="Credits a private lesson costs"
              className="pt-sentence__number"
              disabled={disabled}
              max={MAX_PARTICIPATION_CREDITS_PER_PLAYER}
              min={1}
              onValueChange={(value) =>
                set({
                  privateCredits: value === null ? null : Math.trunc(value),
                })
              }
              value={draft.privateCredits}
            />
            <span>credits in total.</span>
          </div>
          <div className="pt-sentence__line">
            <span>We ask them</span>
            <Select
              aria-label="When the private-lesson offer opens"
              className="pt-sentence__select"
              disabled={disabled}
              onValueChange={(value) => {
                if (value !== null) {
                  set({ privateOpensMinutes: Number(value) });
                }
              }}
              options={opensOptions}
              value={String(draft.privateOpensMinutes)}
            />
            <span>before we decide.</span>
          </div>
          <p className="pt-sentence__note">
            If they say no, don&apos;t answer, or someone else books, nothing
            changes: it&apos;s cancelled with credits returned, or it runs as a
            group.
          </p>
        </div>
      ) : null}
    </div>
  );
}
