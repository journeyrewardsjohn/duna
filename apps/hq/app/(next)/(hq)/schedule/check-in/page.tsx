import type { CheckInSettings, CheckInToday } from "@duna/api";
import { AccessDeniedState } from "@/lib/access-state";
import type { Metadata } from "next";
import { mayCheckIn } from "@/components/check-in/check-in-model";
import { ScanStation } from "@/components/check-in/scan-station";
import { getHqSession, hasScope } from "@/components/shell/hq-session";
import { PageHeader } from "@/components/shell/page-header";
import { ShellPage } from "@/components/shell/shell-context";
import { getServerCaller } from "@/lib/api";

export const metadata: Metadata = { title: "Check-in" };

/** The defaults in docs/product/check-in.md, when the settings cannot be read. */
const DEFAULTS: CheckInSettings = {
  opensMinutesBefore: 60,
  closesMinutesAfterEnd: 0,
  autoConfirm: false,
  autoConfirmSeconds: 3,
  selfCheckIn: false,
  arrivalCheckIn: true,
  arrivalRadiusMeters: 150,
};

/**
 * The scan station (CHECKIN): the front desk keeps this open on a tablet or
 * a laptop. One scan of a member's pass checks them in to the right thing.
 * docs/product/check-in.md.
 */
export default async function CheckInPage() {
  const session = await getHqSession();
  if (session.access !== "operator") return null; // the shell says why
  const clubName = session.organization?.name ?? "your club";
  const timeZone = session.organization?.timezone ?? "UTC";
  const ask = (
    <ShellPage
      askLabel="Check-in"
      askStarters={[
        "Who has checked in today?",
        "Who is booked this afternoon and has not arrived?",
      ]}
    />
  );
  if (!mayCheckIn(session.scopes)) {
    return (
      <div className="ci">
        {ask}
        <PageHeader title="Check-in" />
        <AccessDeniedState
          area="Check-in"
          grantedBy={`an owner of ${clubName}`}
        />
      </div>
    );
  }
  const caller = await getServerCaller();
  const now = new Date();
  // The page still opens when these cannot be read: scanning is the point.
  const [settings, today, places] = await Promise.all([
    caller.operator.checkIn.settings().catch(() => DEFAULTS),
    caller.operator.checkIn
      .today({ at: now.toISOString(), limit: 60 })
      .catch((): CheckInToday => ({ localDate: "", entries: [] })),
    // The club's places, for a desk at one of several.
    caller.operator
      .workspace()
      .then((workspace) =>
        workspace.venues.map((venue) => ({ id: venue.id, name: venue.name })),
      )
      .catch(() => []),
  ]);
  return (
    <>
      {ask}
      <ScanStation
        canManage={hasScope(session, "sessions:write")}
        canSearch={
          hasScope(session, "sessions:write") &&
          hasScope(session, "members:read")
        }
        clubName={clubName}
        dateLabel={new Intl.DateTimeFormat("en-US", {
          weekday: "long",
          month: "long",
          day: "numeric",
          timeZone,
        }).format(now)}
        initialSettings={settings}
        initialToday={today.entries}
        places={places}
        timeZone={timeZone}
      />
    </>
  );
}
