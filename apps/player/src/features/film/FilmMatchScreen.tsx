/**
 * "Film this match": where a second phone lands after scanning the code on
 * the phone already filming. It names the match, says plainly what happens
 * to the video, and one button opens the camera with the match and its court
 * settings already filled in. The video is saved under the signed-in
 * person's own account and linked to the match.
 */
import { useCallback, useContext, useEffect, useState } from "react";
import { ScrollView, View } from "react-native";
import {
  EmptyState,
  ErrorState,
  Icon,
  LoadingState,
  Rise,
  Surface,
  Text,
  Title,
  useTheme,
} from "@duna/ui/native";
import { usePlayerRuntime } from "../../../runtime";
import { RouteEntryContext, useShell } from "../../app/ShellContext";
import { Card, usePaneEdges } from "../../app/ui";
import { SurfaceTopRow } from "../event-day/parts";
import { Button } from "../messages/parts";
import { useReadableInset } from "../score/parts";
import { cameraInvitationFor, requestFilmMatch } from "./camera-join";

type MatchToFilm = {
  readonly id: string;
  readonly title: string;
  readonly subtitle: string;
};

type Load =
  | { readonly kind: "loading" }
  | {
      readonly kind: "ready";
      readonly match: MatchToFilm;
      readonly raw: unknown;
    }
  | { readonly kind: "missing" }
  | { readonly kind: "signed-out" }
  | { readonly kind: "failed" };

export function FilmMatchScreen() {
  const entry = useContext(RouteEntryContext);
  const runtime = usePlayerRuntime();
  const shell = useShell();
  const edges = usePaneEdges();
  const inset = useReadableInset();
  const { colors, tokens } = useTheme();
  const slug = entry?.targetId ?? "";
  const matchId = entry?.subject ?? "";
  const client = runtime.client;
  const [load, setLoad] = useState<Load>({ kind: "loading" });
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    if (!client) {
      setLoad({ kind: "signed-out" });
      return;
    }
    if (!matchId) {
      setLoad({ kind: "missing" });
      return;
    }
    let current = true;
    setLoad({ kind: "loading" });
    client.player.videoAssociations
      .query({ matchId })
      .then((found) => {
        if (!current) return;
        const match = found.find((item) => item.id === matchId);
        setLoad(
          match
            ? {
                kind: "ready",
                match: {
                  id: match.id,
                  title: match.title,
                  subtitle: match.subtitle,
                },
                raw: match,
              }
            : { kind: "missing" },
        );
      })
      .catch(() => {
        if (current) setLoad({ kind: "failed" });
      });
    return () => {
      current = false;
    };
  }, [attempt, client, matchId]);

  const start = useCallback(() => {
    if (load.kind !== "ready") return;
    requestFilmMatch({
      slug,
      matchId,
      joinToken: cameraInvitationFor(matchId),
      association: load.raw,
    });
    shell.open("video");
  }, [load, matchId, shell, slug]);

  const side = {
    paddingLeft: edges.left + inset,
    paddingRight: edges.right + inset,
  };

  return (
    <ScrollView
      contentContainerStyle={{
        paddingBottom: edges.bottom + tokens.space["8"],
      }}
      style={{ backgroundColor: colors.ground }}
      testID="film-match"
    >
      <Surface
        radius="none"
        style={{
          paddingTop: edges.top + tokens.space["2"],
          paddingBottom: tokens.space["5"],
          gap: tokens.space["3"],
          ...side,
        }}
        variant="night-court"
      >
        <SurfaceTopRow />
        <Title size={28} style={{ color: colors["on-sf"] }}>
          Film this match
        </Title>
        <Text style={{ color: colors["on-sf-muted"] }} variant="phone-body">
          {load.kind === "ready"
            ? `${load.match.title} · ${load.match.subtitle}`
            : "Add your phone as another camera."}
        </Text>
      </Surface>
      <View
        style={{
          paddingTop: tokens.space["4"],
          gap: tokens.space["4"],
          ...side,
        }}
      >
        {load.kind === "loading" ? (
          <LoadingState count={2} label="Finding the match" loading />
        ) : load.kind === "failed" ? (
          <ErrorState
            onRetry={() => setAttempt((count) => count + 1)}
            text="The match could not load. Check your connection and try again."
            title="Something went wrong"
          />
        ) : load.kind === "missing" ? (
          <EmptyState
            text="This link does not lead to a match any more. Ask for a new code from the phone that is filming."
            title="Match not found"
          />
        ) : load.kind === "signed-out" ? (
          <EmptyState
            text="Sign in to Duna, then scan the code again. Your video is saved under your own account."
            title="Sign in to film"
          />
        ) : (
          <Rise>
            <Card testID="film-match-card">
              <View
                style={{
                  flexDirection: "row",
                  alignItems: "center",
                  gap: tokens.space["3"],
                }}
              >
                <Icon name="record" size="control" />
                <Text style={{ flex: 1, minWidth: 0 }} variant="phone-heading">
                  You are another camera on this match
                </Text>
              </View>
              <Text tone="text-2" variant="phone-body">
                Stand somewhere the first camera is not: behind the other end,
                or to one side. Your recording is saved to your Film and linked
                to this match, so both angles sit together afterwards.
              </Text>
              <Text tone="text-2" variant="phone-meta">
                The court size and net height are already set for this match.
                Scoring stays with the phone that started it.
              </Text>
              <Button
                icon="record"
                label="Start filming"
                onPress={start}
                testID="film-match-start"
              />
            </Card>
          </Rise>
        )}
      </View>
    </ScrollView>
  );
}
