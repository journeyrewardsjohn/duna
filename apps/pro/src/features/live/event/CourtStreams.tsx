/**
 * A court's match and its streams: who added each and whether it is live,
 * ended or hidden, read from the desk's own list. The people who run the
 * event open the Streams sheet for this one match from here (add the
 * club's stream, remove one, make a camera code); everyone else reads.
 */
import { useState } from "react";
import { View } from "react-native";
import { Text, UpdatingLine, useTheme } from "@duna/ui/native";
import { useProRuntime } from "../../../../runtime";
import { peekDevParam } from "../../dev/dev-params";
import { ActionButton } from "../../session/parts";
import type { LiveDesk, LiveMatchCard } from "../types";
import { roleSlug, viewerForRole } from "./event-roles";
import { previewStreams } from "./preview-streams";
import { Label, useRead } from "./sheet-parts";
import {
  STREAM_COPY,
  streamActions,
  type StreamsAnswer,
} from "./streams-model";
import { StreamLine, StreamsSheet } from "./StreamsSheet";

export function CourtStreams({
  desk,
  match,
  onChanged,
}: {
  readonly desk: LiveDesk;
  readonly match: LiveMatchCard;
  readonly onChanged: (note: string) => void;
}) {
  const runtime = useProRuntime();
  const { client, mode } = runtime;
  const { tokens } = useTheme();
  const preview = mode === "preview";
  const [open, setOpen] = useState(false);
  const [changes, setChanges] = useState(0);
  const signedInRole = runtime.authOrganizations?.find(
    (organization) => organization.id === runtime.activeAuthOrganizationId,
  )?.role;
  const actions = streamActions(
    preview
      ? viewerForRole(roleSlug(peekDevParam("role")) ?? "director", "live")
      : { can: desk.can, ...(signedInRole ? { role: signedInRole } : {}) },
  );
  // The match card says how many streams are showing; the desk's list (with
  // hidden ones) is read only when there may be something to list.
  const worthReading = preview || Boolean(match.streams) || actions.manage;
  const read = useRead<StreamsAnswer>(
    worthReading,
    `${desk.event.id}:${desk.version}:${match.id}:${changes}`,
    async () =>
      preview || !client
        ? previewStreams(Date.now())
        : client.operator.live.streams.query({ sessionId: desk.event.id }),
    "pro.live.court.streams.load-failed",
  );
  const streams =
    read.data?.matches.find((entry) => entry.matchId === match.id)?.streams ??
    [];
  // Nothing to read and nothing this person can do: say nothing.
  if (!actions.manage && !actions.add && streams.length === 0 && !match.streams)
    return null;
  return (
    <View style={{ gap: tokens.space["2"] }} testID="court-streams">
      <Label>
        {streams.length > 1 ? `Streams · ${streams.length}` : "Streams"}
      </Label>
      {read.loading ? <UpdatingLine label="Loading the streams" /> : null}
      {read.failure && streams.length === 0 ? (
        <Text tone="text-2" variant="phone-meta">
          {read.failure.kind === "offline"
            ? "No connection. This match's streams can't be listed."
            : "This match's streams could not be listed."}
        </Text>
      ) : null}
      {read.data && streams.length === 0 ? (
        <Text tone="text-2" variant="phone-meta">
          No one is filming this match yet.
        </Text>
      ) : null}
      {streams.map((stream) => (
        <StreamLine key={stream.id} stream={stream} />
      ))}
      {actions.manage || actions.add ? (
        <>
          <ActionButton
            icon={actions.manage ? "film" : "plus"}
            label={
              actions.manage ? "Streams and camera code" : STREAM_COPY.addStream
            }
            onPress={() => setOpen(true)}
            testID="court-streams-open"
          />
          <StreamsSheet
            add={actions.add}
            desk={desk}
            focusMatchId={match.id}
            manage={actions.manage}
            onChanged={(note) => {
              setChanges((value) => value + 1);
              onChanged(note);
            }}
            onClose={() => setOpen(false)}
            visible={open}
          />
        </>
      ) : null}
    </View>
  );
}
