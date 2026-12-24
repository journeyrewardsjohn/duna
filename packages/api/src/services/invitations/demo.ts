/**
 * The invitations a preview without a database can open, so the pages can be
 * looked at and tested. Nothing in them can be accepted.
 */
import { demoOrganization } from "@duna/core/demo";
import type {
  InvitationClub,
  PlayerInvitation,
  StaffInvitation,
} from "../../contracts";
import { DEFAULT_THEME } from "../../organization-theme";

export const DEMO_STAFF_INVITE = "demo-staff-invitation-0000000000000000";
export const DEMO_STAFF_INVITE_CLAIMED =
  "demo-staff-invitation-claimed-00000000";
export const DEMO_PLAYER_INVITE = "demo-player-invitation-000000000000000";

const club: InvitationClub = {
  name: demoOrganization.name,
  slug: demoOrganization.slug,
  primaryColor: "#17617A",
  theme: {
    ...DEFAULT_THEME,
    palette: { ...DEFAULT_THEME.palette, primary: "#17617A" },
    heroMediaType: "video",
    heroMediaUrl: "/media/duna-campaign-rally.mp4",
    heroPosterUrl: "/media/duna-campaign-rally.webp",
    publishedAt: "2026-01-01T00:00:00.000Z",
  },
};

const nextWeek = (now: Date) =>
  new Date(now.getTime() + 7 * 24 * 60 * 60_000).toISOString();

export function demoStaffInvitation(
  token: string,
  now: Date,
): StaffInvitation | undefined {
  if (token !== DEMO_STAFF_INVITE && token !== DEMO_STAFF_INVITE_CLAIMED)
    return undefined;
  const claimed = token === DEMO_STAFF_INVITE_CLAIMED;
  return {
    id: "10000000-0000-4000-8000-00000000d001",
    organizationId: demoOrganization.id,
    organizationName: demoOrganization.name,
    club,
    invitedName: "Jordan Cruz",
    inviterName: "Riley Santos",
    role: "manager",
    workerClassification: "1099-contractor",
    status: claimed ? "claimed" : "pending",
    claimedByYou: claimed,
    expiresAt: nextWeek(now),
  };
}

export function demoPlayerInvitation(
  token: string,
  now: Date,
): PlayerInvitation | undefined {
  if (token !== DEMO_PLAYER_INVITE) return undefined;
  return {
    id: "10000000-0000-4000-8000-00000000d002",
    organizationName: demoOrganization.name,
    club,
    invitedName: "Sam Park",
    inviterName: "Riley Santos",
    isMinor: false,
    relationship: "player",
    status: "pending",
    claimedByYou: false,
    expiresAt: nextWeek(now),
  };
}
