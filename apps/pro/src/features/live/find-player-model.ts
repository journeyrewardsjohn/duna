/** Words and rules for the staff player search. Pure. */
import type { StatusTone } from "@duna/ui/native";
import { clock } from "./desk-model";
import type { LiveDesk, StaffPlayer } from "./types";

/** Where a player is, in words. Pure. */
export function staffStatus(
  player: StaffPlayer,
  timezone: string,
): { readonly tone: StatusTone; readonly text: string } {
  const { status } = player;
  const court = status.court?.name;
  switch (status.kind) {
    case "live":
      return { tone: "live", text: court ?? "Playing now" };
    case "called":
      return { tone: "warn", text: court ? `Called, ${court}` : "Called" };
    case "next":
      return {
        tone: "neutral",
        text:
          [
            court,
            status.scheduledAt
              ? clock(status.scheduledAt, timezone)
              : undefined,
          ]
            .filter(Boolean)
            .join(", ") || "Up next",
      };
    case "waiting":
      return { tone: "neutral", text: "Waiting for a court" };
    case "done":
      return {
        tone: "neutral",
        text: status.place ? `Finished, place ${status.place}` : "Finished",
      };
    default:
      return { tone: "neutral", text: "No match yet" };
  }
}

/** Check-in and the court call, as one line. Pure. */
export function staffFacts(player: StaffPlayer, timezone: string): string {
  const checked = player.checkedInAt
    ? `Checked in ${clock(player.checkedInAt, timezone)}`
    : "Not checked in";
  const call = player.call
    ? player.call.openedAt
      ? `Opened the court call ${clock(player.call.openedAt, timezone)}`
      : `Called ${clock(player.call.calledAt, timezone)}, not opened yet`
    : null;
  return [checked, call].filter(Boolean).join(". ");
}

/** Whether "Call to court" is offered for this player. Pure. */
export function canCallPlayer(player: StaffPlayer, desk: LiveDesk): boolean {
  if (!desk.can.callTeams || !player.matchId) return false;
  if (!player.status.court) return false;
  return player.status.kind === "next" || player.status.kind === "called";
}
