"use client";

import type { RecruitingPlayerCard } from "@duna/api";
import {
  COLLEGE_INTEREST,
  collegeInterestLabel,
  type CollegeInterest,
} from "@duna/core/recruiting";
import {
  Icon,
  Menu,
  MenuContent,
  MenuItem,
  MenuSeparator,
  MenuTrigger,
  useAction,
} from "@duna/ui/tideline";
import { useState } from "react";
import { markPlayerAction } from "@/app/(next)/(hq)/recruiting/actions";
import { reportFailure, unwrap } from "../people/people-result";

/** Marks a player, or changes how strongly. Saves at once and can be undone here. */
export function MarkMenu({
  player,
  size = "sm",
}: {
  readonly player: Pick<RecruitingPlayerCard, "person" | "favorite">;
  readonly size?: "sm" | "md";
}) {
  const [mark, setMark] = useState<CollegeInterest | undefined>(
    player.favorite?.interest,
  );
  const [seen, setSeen] = useState(player.favorite?.interest);
  // The server's answer wins once it changes (another coach marked them).
  if (seen !== player.favorite?.interest) {
    setSeen(player.favorite?.interest);
    setMark(player.favorite?.interest);
  }
  const first = player.person.displayName.split(" ")[0];
  const save = useAction(
    async (
      { idempotencyKey }: { idempotencyKey: string },
      interest: CollegeInterest | null,
    ) =>
      unwrap(
        await markPlayerAction({
          personId: player.person.personId,
          interest,
          shared: player.favorite?.shared ?? true,
          idempotencyKey,
        }),
      ),
    {
      optimistic: {
        apply: (interest) => {
          const before = mark;
          setMark(interest ?? undefined);
          return () => setMark(before);
        },
      },
      messages: {
        success: (_result, interest) =>
          interest
            ? `${first}: ${collegeInterestLabel(interest)}`
            : `${first} is no longer a favorite`,
        error: "Could not save that. Nothing changed.",
      },
      report: reportFailure("hq.recruiting.mark_failed"),
    },
  );
  return (
    <Menu>
      <MenuTrigger
        aria-label={
          mark
            ? `${collegeInterestLabel(mark)}: ${player.person.displayName}. Change`
            : `Favorite ${player.person.displayName}`
        }
        className="recruit-mark"
        data-marked={mark ? "" : undefined}
        size={size}
        variant="secondary"
      >
        <Icon name={mark ? "check" : "plus"} size="sm" />
        <span className="recruit-mark__label">
          {mark ? collegeInterestLabel(mark) : "Favorite"}
        </span>
      </MenuTrigger>
      <MenuContent align="end">
        {COLLEGE_INTEREST.map((item) => (
          <MenuItem key={item.value} onClick={() => void save.run(item.value)}>
            <span className="recruit-mark__tick">
              {mark === item.value ? <Icon name="check" size="sm" /> : null}
            </span>
            {item.label}
          </MenuItem>
        ))}
        {mark ? (
          <>
            <MenuSeparator />
            <MenuItem onClick={() => void save.run(null)}>
              <span className="recruit-mark__tick" />
              Remove from favorites
            </MenuItem>
          </>
        ) : null}
      </MenuContent>
    </Menu>
  );
}
