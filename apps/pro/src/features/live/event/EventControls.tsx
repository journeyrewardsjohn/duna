/**
 * The club's event controls on Courts: one row per action this person may
 * take, each opening its own sheet. Which rows show is decided from the
 * server's answers (`event-roles.ts`), and the server refuses anything a
 * row should not have offered. Nothing renders for a person with no
 * controls and no prize awards to read.
 */
import { useEffect, useState } from "react";
import { View } from "react-native";
import { Rise, Text, useTheme, type GlyphName } from "@duna/ui/native";
import { useProRuntime } from "../../../../runtime";
import { peekDevParam } from "../../dev/dev-params";
import type { LiveDesk } from "../types";
import { CorrectSheet } from "./CorrectSheet";
import { CorrectionsSheet } from "./CorrectionsSheet";
import { COPY } from "./event-model";
import {
  eventActions,
  roleSlug,
  viewerForRole,
  type EventActions,
  type EventViewer,
} from "./event-roles";
import type { EventPhase } from "./event-types";
import { ConfirmResultsSheet, FinishSheet, ReopenSheet } from "./FinishSheets";
import { NonMemberSheet } from "./NonMemberSheet";
import { previewEventFor } from "./preview-event";
import { PrizesSheet } from "./PrizesSheet";
import { PUBLISH_COPY } from "./publish-model";
import {
  PublishScheduleSheet,
  SpectatorCourtsSwitch,
  UnpublishSheet,
} from "./PublishSheets";
import { PressRow } from "./sheet-parts";
import { STREAM_COPY, streamActions } from "./streams-model";
import { StreamsSheet } from "./StreamsSheet";

type Panel =
  | "correct"
  | "corrections"
  | "finish"
  | "confirm"
  | "reopen"
  | "publish"
  | "unpublish"
  | "prizes"
  | "non-member"
  | "streams";

const ROWS: readonly {
  readonly panel: Panel;
  readonly allowed: keyof EventActions;
  readonly icon: GlyphName;
  readonly copy: { readonly title: string; readonly text: string };
}[] = [
  {
    panel: "publish",
    allowed: "publishSchedule",
    icon: "calendar",
    copy: PUBLISH_COPY.rows.publish,
  },
  {
    panel: "correct",
    allowed: "correctResult",
    icon: "score",
    copy: COPY.rows.correct,
  },
  {
    panel: "corrections",
    allowed: "corrections",
    icon: "clock",
    copy: COPY.rows.corrections,
  },
  {
    panel: "finish",
    allowed: "finishEvent",
    icon: "whistle",
    copy: COPY.rows.finish,
  },
  {
    panel: "confirm",
    allowed: "confirmResults",
    icon: "podium",
    copy: COPY.rows.confirm,
  },
  {
    panel: "reopen",
    allowed: "reopenResults",
    icon: "undo",
    copy: COPY.rows.reopen,
  },
  {
    panel: "unpublish",
    allowed: "unpublishEvent",
    icon: "undo",
    copy: PUBLISH_COPY.rows.unpublish,
  },
  {
    panel: "prizes",
    allowed: "prizeAwards",
    icon: "trophy",
    copy: COPY.rows.prizes,
  },
  {
    panel: "non-member",
    allowed: "addNonMember",
    icon: "user-plus",
    copy: COPY.rows.nonMember,
  },
];

const PHASES: readonly EventPhase[] = [
  "upcoming",
  "live",
  "finished",
  "confirmed",
];

/** Preview builds: the viewer and phase a dev link asks for. */
function previewSetup(): {
  readonly viewerRole: NonNullable<ReturnType<typeof roleSlug>>;
  readonly phase: EventPhase;
  readonly panel: Panel | null;
  readonly choice: boolean;
} {
  const phase = PHASES.find((value) => value === peekDevParam("phase"));
  const asked = peekDevParam("panel");
  const panel = ROWS.find((row) => row.panel === asked)?.panel;
  return {
    viewerRole: roleSlug(peekDevParam("role")) ?? "director",
    phase: phase ?? "live",
    panel:
      asked === "correct-choice"
        ? "correct"
        : asked === "streams"
          ? "streams"
          : (panel ?? null),
    choice: asked === "correct-choice",
  };
}

export function EventControls({
  desk,
  onChanged,
}: {
  readonly desk: LiveDesk;
  /** After any successful write: what it did, in a sentence. */
  readonly onChanged: (note: string) => void;
}) {
  const runtime = useProRuntime();
  const { client, mode } = runtime;
  const { tokens } = useTheme();
  const preview = mode === "preview";
  const [setup] = useState(() => (preview ? previewSetup() : null));
  const [open, setOpen] = useState<Panel | null>(null);
  const [awardsReturned, setAwardsReturned] = useState(false);
  const [changes, setChanges] = useState(0);

  const signedInRole = runtime.authOrganizations?.find(
    (organization) => organization.id === runtime.activeAuthOrganizationId,
  )?.role;
  const role = roleSlug(signedInRole);
  const sessionId = desk.event.id;
  // Whether the server sends this person the awards (payments:read). A coach
  // or a scorekeeper is never asked on their behalf.
  const mayAsk =
    !preview &&
    Boolean(client) &&
    desk.scope === "all" &&
    role !== "coach" &&
    role !== "scorekeeper";
  useEffect(() => {
    if (!mayAsk || !client) {
      setAwardsReturned(false);
      return;
    }
    let active = true;
    client.operator.live.prizes
      .query({ sessionId })
      .then(
        (answer) => active && setAwardsReturned(answer.awards !== undefined),
      )
      .catch(() => active && setAwardsReturned(false));
    return () => {
      active = false;
    };
  }, [mayAsk, client, sessionId, changes]);

  const viewer: EventViewer = setup
    ? viewerForRole(setup.viewerRole, setup.phase)
    : {
        can: desk.can,
        scope: desk.scope,
        phase: desk.event.phase,
        awardsReturned,
        ...(signedInRole ? { role: signedInRole } : {}),
      };
  const actions = eventActions(viewer);
  // Everyone with a desk reads the streams; who changes them is decided here.
  const streams = streamActions(viewer);
  const phase = viewer.phase;
  const previewEvent = previewEventFor(phase);

  // Preview builds: a dev link opens one sheet for a screenshot, if this
  // viewer is offered it.
  useEffect(() => {
    const row = ROWS.find((entry) => entry.panel === setup?.panel);
    if (row && actions[row.allowed]) setOpen(row.panel);
    else if (setup?.panel === "streams" && streams.view) setOpen("streams");
    // Once, on mount.
  }, []);

  if (!actions.any && !streams.view) return null;
  const close = () => setOpen(null);
  const changed = (note: string) => {
    setChanges((value) => value + 1);
    onChanged(note);
  };
  const rows = ROWS.filter((row) => actions[row.allowed]);
  return (
    <Rise>
      <View style={{ gap: tokens.space["2"] }} testID="event-controls">
        <Text accessibilityRole="header" variant="phone-heading">
          {COPY.section}
        </Text>
        {rows.map((row) => (
          <PressRow
            icon={row.icon}
            key={row.panel}
            onPress={() => setOpen(row.panel)}
            testID={`event-control-${row.panel}`}
            text={row.copy.text}
            title={row.copy.title}
          />
        ))}
        {actions.spectatorCourts ? (
          <SpectatorCourtsSwitch desk={desk} onChanged={changed} />
        ) : null}
        {streams.view ? (
          <PressRow
            icon="film"
            onPress={() => setOpen("streams")}
            testID="event-control-streams"
            text={
              streams.manage
                ? STREAM_COPY.row.manage
                : streams.add
                  ? STREAM_COPY.row.add
                  : STREAM_COPY.row.read
            }
            title={STREAM_COPY.row.title}
          />
        ) : null}
      </View>
      {streams.view ? (
        <StreamsSheet
          add={streams.add}
          desk={desk}
          manage={streams.manage}
          onChanged={changed}
          onClose={close}
          visible={open === "streams"}
        />
      ) : null}
      {actions.correctResult ? (
        <CorrectSheet
          desk={desk}
          onChanged={changed}
          onClose={close}
          previewEvent={previewEvent}
          resultsConfirmed={phase === "confirmed"}
          startOnChoice={setup?.choice ?? false}
          visible={open === "correct"}
        />
      ) : null}
      {actions.corrections ? (
        <CorrectionsSheet
          desk={desk}
          onClose={close}
          previewEvent={previewEvent}
          visible={open === "corrections"}
        />
      ) : null}
      {actions.finishEvent ? (
        <FinishSheet
          desk={desk}
          onChanged={changed}
          onClose={close}
          phase={phase}
          visible={open === "finish"}
        />
      ) : null}
      {actions.confirmResults ? (
        <ConfirmResultsSheet
          desk={desk}
          onChanged={changed}
          onClose={close}
          phase={phase}
          visible={open === "confirm"}
        />
      ) : null}
      {actions.publishSchedule ? (
        <PublishScheduleSheet
          desk={desk}
          onChanged={changed}
          onClose={close}
          phase={phase}
          visible={open === "publish"}
        />
      ) : null}
      {actions.unpublishEvent ? (
        <UnpublishSheet
          desk={desk}
          onChanged={changed}
          onClose={close}
          visible={open === "unpublish"}
        />
      ) : null}
      {actions.reopenResults ? (
        <ReopenSheet
          desk={desk}
          onChanged={changed}
          onClose={close}
          visible={open === "reopen"}
        />
      ) : null}
      {actions.prizeAwards ? (
        <PrizesSheet
          canMarkPaid={actions.markPaid}
          desk={desk}
          onChanged={changed}
          onClose={close}
          phase={phase}
          previewEvent={previewEvent}
          previewMoney={viewer.awardsReturned}
          visible={open === "prizes"}
        />
      ) : null}
      {actions.addNonMember ? (
        <NonMemberSheet
          desk={desk}
          onChanged={changed}
          onClose={close}
          previewEvent={previewEvent}
          visible={open === "non-member"}
        />
      ) : null}
    </Rise>
  );
}
