"use client";

import type { StaffPlayerLink } from "@duna/api";
import {
  Avatar,
  Button,
  Chip,
  Dialog,
  DialogActions,
  DialogClose,
  DialogContent,
  Icon,
  Input,
  useAction,
  useConfirm,
} from "@duna/ui/tideline";
import { useRouter } from "next/navigation";
import { useState } from "react";
import {
  startPlayerLinkAction,
  unlinkPlayerAction,
} from "@/app/(next)/(hq)/team/actions";
import { unwrap } from "../money/money-action-result";
import { firstName } from "./team-model";
import { reportFailure } from "./team-report";

const dateWords = (iso: string) =>
  new Intl.DateTimeFormat("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
  }).format(new Date(iso));

/**
 * The member's Duna player profile, beside their coaching profile. Only the
 * member connects it: the same account links at once; another account gets
 * a one-time link it must confirm while signed in. A manager sees the state
 * and may unlink, but can never attach anyone's player account.
 */
export function ProfilePlayerLink({
  personId,
  name,
  link,
  isSelf,
  canUnlink,
  isMinor,
  selfHasPlayerProfile,
}: {
  readonly personId: string;
  readonly name: string;
  readonly link: StaffPlayerLink;
  readonly isSelf: boolean;
  readonly canUnlink: boolean;
  readonly isMinor: boolean;
  readonly selfHasPlayerProfile: boolean;
}) {
  const router = useRouter();
  const confirm = useConfirm();
  const [issued, setIssued] = useState<{ url: string; expiresAt: string }>();
  const [copied, setCopied] = useState(false);
  const first = firstName(name);

  const other = useAction(
    async () =>
      unwrap(await startPlayerLinkAction({ personId, account: "other" })),
    {
      messages: { error: "No link was made. Try again." },
      report: reportFailure("hq.team.player_link_failed"),
      onSuccess: (result) => {
        if (result.state === "pending") {
          setCopied(false);
          setIssued({ url: result.confirmUrl, expiresAt: result.expiresAt });
        }
        router.refresh();
      },
    },
  );

  const same = () =>
    void confirm
      .run({
        tier: "confirm",
        title: "Show your player profile here?",
        description:
          "Your Duna Rating and player name appear on your staff profile for the team. If your player profile is public, your coach page shows it too.",
        affected: "You can unlink it at any time.",
        verb: "Show my player profile",
        cancelLabel: "Not now",
        agentConfirm: `Shows ${name}'s own player profile on their staff profile`,
        perform: async () =>
          unwrap(await startPlayerLinkAction({ personId, account: "same" })),
        success: "Player profile connected",
      })
      .then((outcome) => {
        if (outcome.status === "done") router.refresh();
      });

  const unlink = (pending: boolean) =>
    void confirm
      .run({
        tier: "confirm",
        destructive: !pending,
        title: pending
          ? "Cancel the waiting link?"
          : `Unlink ${isSelf ? "your" : `${first}'s`} player profile?`,
        description: pending
          ? "The link Duna made stops working."
          : `The player card leaves ${isSelf ? "your" : `${first}'s`} staff profile and coach page. Nothing changes on the player profile itself.`,
        affected: isSelf
          ? undefined
          : `Only ${first} can connect it again, from their own sign-in.`,
        verb: pending ? "Cancel link" : "Unlink player profile",
        cancelLabel: pending ? "Keep waiting" : "Keep it",
        agentConfirm: `Unlinks the player profile from ${name}'s staff profile`,
        perform: async () => unwrap(await unlinkPlayerAction({ personId })),
        success: pending ? "Link cancelled" : "Player profile unlinked",
      })
      .then((outcome) => {
        if (outcome.status === "done") router.refresh();
      });

  const copy = async () => {
    if (!issued) return;
    try {
      await navigator.clipboard.writeText(issued.url);
      setCopied(true);
    } catch {
      setCopied(false);
    }
  };

  let body;
  if (isMinor) {
    body = (
      <p className="team-body">
        Player profiles of juniors aren&apos;t shown on a staff profile.
      </p>
    );
  } else if (link.state === "linked") {
    const { player } = link;
    body = (
      <div className="team-player">
        <div className="team-player__who">
          <Avatar
            name={player.displayName}
            size="lg"
            src={player.avatarUrl ?? undefined}
          />
          <div className="team-player__name">
            <strong>{player.displayName}</strong>
            <span className="team-quiet">@{player.handle}</span>
          </div>
        </div>
        <div className="team-chips">
          {player.rating ? (
            <Chip kind="metric" value={player.rating.display.toFixed(2)}>
              Duna Rating
            </Chip>
          ) : (
            <Chip>No rated matches yet</Chip>
          )}
          {player.rating ? (
            <Chip kind="metric" value={player.rating.ratedMatches}>
              Rated matches
            </Chip>
          ) : null}
          <Chip tone="positive">
            <Icon name="verified" size="chip" />{" "}
            {link.method === "same-person"
              ? "Same Duna account"
              : "Confirmed by the player"}
          </Chip>
        </div>
        <p className="team-quiet">Linked {dateWords(link.linkedAt)}</p>
        <div className="team-player__actions">
          {player.profileUrl ? (
            <Button
              href={player.profileUrl}
              iconEnd={<Icon name="chevron-right" />}
              rel="noreferrer"
              size="sm"
              target="_blank"
              variant="secondary"
            >
              Player page
            </Button>
          ) : (
            <span className="team-quiet">The player page is private.</span>
          )}
          {canUnlink ? (
            <Button onClick={() => unlink(false)} size="sm" variant="ghost">
              Unlink
            </Button>
          ) : null}
        </div>
      </div>
    );
  } else if (link.state === "pending") {
    body = (
      <div className="team-player">
        <p className="team-body">
          {isSelf
            ? "Waiting for your other Duna account to confirm. Open the link while signed in to it."
            : `Waiting for ${first} to confirm from their player account.`}
        </p>
        <p className="team-quiet">
          The link works until {dateWords(link.expiresAt)}.
        </p>
        <div className="team-player__actions">
          {isSelf ? (
            <Button
              loading={other.showPending}
              onClick={() => void other.run()}
              size="sm"
              variant="secondary"
            >
              Make a new link
            </Button>
          ) : null}
          {canUnlink ? (
            <Button onClick={() => unlink(true)} size="sm" variant="ghost">
              Cancel link
            </Button>
          ) : null}
        </div>
      </div>
    );
  } else if (isSelf) {
    body = (
      <div className="team-player">
        <p className="team-body">
          Show your Duna Rating and player page beside your coaching. Players
          like to see their coach play.
        </p>
        <div className="team-player__actions">
          {selfHasPlayerProfile ? (
            <>
              <Button
                icon={<Icon name="player" />}
                onClick={same}
                size="sm"
                variant="primary"
              >
                Show my player profile
              </Button>
              <Button
                loading={other.showPending}
                onClick={() => void other.run()}
                size="sm"
                variant="ghost"
              >
                I play on another Duna account
              </Button>
            </>
          ) : (
            <>
              <Button
                icon={<Icon name="connect" />}
                loading={other.showPending}
                onClick={() => void other.run()}
                size="sm"
                variant="primary"
              >
                Connect my player account
              </Button>
              <Button onClick={same} size="sm" variant="ghost">
                Use this account
              </Button>
            </>
          )}
        </div>
      </div>
    );
  } else {
    body = (
      <p className="team-body">
        {first} hasn&apos;t connected a Duna player profile. Only {first} can
        connect it, from their own sign-in.
      </p>
    );
  }

  return (
    <div className="team-player-link">
      {body}
      <Dialog
        holdsInput={false}
        onOpenChange={(open) => {
          if (!open) setIssued(undefined);
        }}
        open={Boolean(issued)}
      >
        <DialogContent
          description="Open this link on the phone or browser where you're signed in to your player account, then confirm. Only that account can use it, once."
          title="Confirm from your player account"
        >
          {issued ? (
            <div className="team-form">
              <Input
                aria-label="Your one-time link"
                onFocus={(event) => event.currentTarget.select()}
                readOnly
                value={issued.url}
              />
              <p className="team-quiet" aria-live="polite">
                {copied
                  ? "Copied. It works until " +
                    dateWords(issued.expiresAt) +
                    "."
                  : `It works until ${dateWords(issued.expiresAt)}. Duna doesn't show it again.`}
              </p>
            </div>
          ) : null}
          <DialogActions>
            <DialogClose variant="ghost">Done</DialogClose>
            <Button onClick={() => void copy()} variant="primary">
              {copied ? "Copied" : "Copy link"}
            </Button>
          </DialogActions>
        </DialogContent>
      </Dialog>
      {confirm.dialog}
    </div>
  );
}
