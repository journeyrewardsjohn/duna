"use client";

/**
 * Talk instead of typing: a private voice room (Duna's playing-history
 * guide) that writes what the player says into their story. Nothing is kept
 * as audio. Used on the onboarding summary.
 */
import { report } from "@duna/observability";
import { Button, Card } from "@duna/ui/tideline";
import {
  Room,
  RoomEvent,
  Track,
  type RemoteTrack,
  type TranscriptionSegment,
} from "livekit-client";
import { useEffect, useRef, useState } from "react";

/** Talk instead of typing: a private voice room that writes down what you say. */
export function VoiceStory({
  subjectPersonId,
  configured,
  onStory,
}: {
  readonly subjectPersonId: string;
  readonly configured: boolean;
  readonly onStory: (text: string) => void;
}) {
  const [state, setState] = useState<
    "ready" | "connecting" | "listening" | "done"
  >("ready");
  const [error, setError] = useState<string>();
  const room = useRef<Room | undefined>(undefined);
  const audio = useRef<HTMLMediaElement[]>([]);
  const segments = useRef(new Map<string, string>());
  useEffect(
    () => () => {
      room.current?.disconnect();
      for (const element of audio.current) element.remove();
    },
    [],
  );
  if (!configured) return null;
  const begin = async () => {
    setState("connecting");
    setError(undefined);
    try {
      const response = await fetch("/api/livekit/token", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ subjectPersonId }),
      });
      const payload = (await response.json()) as {
        participantToken?: string;
        serverUrl?: string;
        error?: string;
      };
      if (!response.ok || !payload.participantToken || !payload.serverUrl) {
        throw new Error(
          payload.error ?? "Talking it through isn’t available just now.",
        );
      }
      const next = new Room({ adaptiveStream: true, dynacast: true });
      room.current = next;
      next.on(RoomEvent.TrackSubscribed, (track: RemoteTrack) => {
        if (track.kind !== Track.Kind.Audio) return;
        const element = track.attach();
        document.body.append(element);
        audio.current.push(element);
      });
      next.on(
        RoomEvent.TranscriptionReceived,
        (parts: TranscriptionSegment[], who) => {
          if (who?.identity !== next.localParticipant.identity) return;
          for (const part of parts) {
            if (part.final) segments.current.set(part.id, part.text.trim());
          }
          const text = [...segments.current.values()].filter(Boolean).join(" ");
          if (text) onStory(text);
        },
      );
      await next.connect(payload.serverUrl, payload.participantToken);
      await next.localParticipant.setMicrophoneEnabled(true);
      setState("listening");
    } catch (caught) {
      room.current?.disconnect();
      room.current = undefined;
      setState("ready");
      setError(
        caught instanceof Error
          ? caught.message
          : "Talking it through didn’t start.",
      );
      report(caught, { event: "web.onboarding.voice_failed" });
    }
  };
  const finish = async () => {
    await room.current?.localParticipant.setMicrophoneEnabled(false);
    await room.current?.disconnect();
    room.current = undefined;
    setState("done");
  };
  return (
    <Card className="pp-stack" variant="flat">
      <p className="pp-label">Or talk it through</p>
      <p className="td-meta">
        {state === "listening"
          ? "Take your time. Duna is listening and writing it down below."
          : "A short private conversation. What you say is written into the story; nothing is kept as audio."}
      </p>
      {error ? (
        <p className="pp-error" role="alert">
          {error}
        </p>
      ) : null}
      <div>
        {state === "listening" ? (
          <Button onClick={() => void finish()} variant="secondary">
            I’m done talking
          </Button>
        ) : (
          <Button
            loading={state === "connecting"}
            onClick={() => void begin()}
            variant="secondary"
          >
            {state === "done" ? "Talk again" : "Start talking"}
          </Button>
        )}
      </div>
    </Card>
  );
}
