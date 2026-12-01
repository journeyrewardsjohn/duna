"use client";

import { Button, Icon, Switch } from "@duna/ui/tideline";
import { useId, useState, useTransition } from "react";
import { updatePlayerFollowAction } from "@/app/(next)/(site)/players/actions";
import { LinkButton } from "@/components/site/link-button";

type FollowState = {
  readonly following: boolean;
  readonly notifyRegistrations: boolean;
  readonly notifyWatch: boolean;
  readonly notifyResults: boolean;
};

const ALERTS = [
  { key: "notifyRegistrations", label: "New event registrations" },
  { key: "notifyWatch", label: "Where and when to watch" },
  { key: "notifyResults", label: "New match results" },
] as const;

/**
 * Follow a player. Signed out (the server sent no follow state) it is a
 * link to sign in that returns here. Signed in, the first press follows;
 * once following, the button opens the three alerts and Unfollow. Every
 * change is saved by the follow server action; a failure is said in words
 * and the saved state stays as it was.
 */
export function FollowButton({
  handle,
  initialState,
  playerPersonId,
}: {
  readonly handle: string;
  readonly initialState?: FollowState;
  readonly playerPersonId: string;
}) {
  const [state, setState] = useState(initialState);
  const [open, setOpen] = useState(false);
  const [error, setError] = useState<string>();
  const [pending, startTransition] = useTransition();
  const panelId = useId();

  if (!state) {
    return (
      <LinkButton
        href={`/sign-in?returnTo=${encodeURIComponent(`/players/${handle}`)}`}
        icon={<Icon name="user-plus" size="control" />}
        variant="secondary"
      >
        Follow player
      </LinkButton>
    );
  }

  const save = (next: FollowState) => {
    setError(undefined);
    startTransition(async () => {
      const response = await updatePlayerFollowAction({
        handle,
        playerPersonId,
        ...next,
      });
      if (!response.ok) {
        setError(response.error);
        return;
      }
      setState(response.state);
      if (!response.state.following) setOpen(false);
    });
  };

  return (
    <div className="pub-follow">
      <Button
        aria-controls={state.following ? panelId : undefined}
        aria-expanded={state.following ? open : undefined}
        icon={
          <Icon name={state.following ? "check" : "user-plus"} size="control" />
        }
        loading={pending}
        onClick={() => {
          if (!state.following) {
            save({ ...state, following: true });
            return;
          }
          setOpen((value) => !value);
        }}
        variant="secondary"
      >
        {state.following ? "Following" : "Follow player"}
      </Button>
      {state.following && open ? (
        <div className="pub-follow__panel" id={panelId}>
          <p className="pub-follow__title">Player alerts</p>
          <p className="site-meta">Choose what Duna tells you about.</p>
          {ALERTS.map((alert) => (
            <Switch
              checked={state[alert.key]}
              disabled={pending}
              key={alert.key}
              label={alert.label}
              onCheckedChange={(checked) =>
                save({ ...state, [alert.key]: checked })
              }
            />
          ))}
          <Button
            disabled={pending}
            onClick={() => save({ ...state, following: false })}
            size="sm"
            variant="ghost"
          >
            Unfollow player
          </Button>
        </div>
      ) : null}
      {error ? (
        <p className="site-meta" role="alert">
          {error}
        </p>
      ) : null}
    </div>
  );
}
