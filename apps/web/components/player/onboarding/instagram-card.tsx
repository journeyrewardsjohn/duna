/**
 * The onboarding's Instagram profile card: avatar, name, @handle and the
 * posts / followers / following counts. One component for the example the
 * step opens with, the card while a lookup runs, and the profile a lookup
 * finds, so what a player is shown first is what they get. A count the
 * lookup didn't return reads "–", never 0.
 */
import { Avatar, Chip, Skeleton } from "@duna/ui/tideline";
import type { ReactNode } from "react";

export interface InstagramCardProfile {
  readonly handle: string;
  readonly name: string | null;
  readonly avatarUrl: string | null;
  readonly posts?: number | null;
  readonly followers: number | null;
  readonly following: number | null;
}

/**
 * The example: a fictional player with invented numbers, never a real
 * handle or photo.
 */
export const EXAMPLE_INSTAGRAM: InstagramCardProfile = {
  handle: "sandy.setter",
  name: "Sandy Setter",
  avatarUrl: null,
  posts: 128,
  followers: 1240,
  following: 310,
};

export function compactCount(value: number | null | undefined): string {
  if (value === null || value === undefined) return "–";
  return new Intl.NumberFormat("en-US", {
    notation: value >= 1_000 ? "compact" : "standard",
    maximumFractionDigits: 1,
  }).format(value);
}

export function InstagramCard({
  profile,
  example = false,
  loading = false,
  confirmed = false,
  children,
}: {
  readonly profile?: InstagramCardProfile;
  /** The fictional example the step opens with: quiet and labelled. */
  readonly example?: boolean;
  /** A lookup is running: the card's shape, no content. */
  readonly loading?: boolean;
  readonly confirmed?: boolean;
  /** The card's actions ("That's me", "Not me"). */
  readonly children?: ReactNode;
}) {
  const shown = loading ? undefined : profile;
  const counts = [
    ["posts", shown?.posts],
    ["followers", shown?.followers],
    ["following", shown?.following],
  ] as const;
  return (
    <article
      aria-busy={loading || undefined}
      aria-label={
        example
          ? "Example profile"
          : shown
            ? `Instagram profile @${shown.handle}`
            : "Looking up the profile"
      }
      className="ro-insta-card"
      data-confirmed={confirmed ? "" : undefined}
      data-example={example ? "" : undefined}
    >
      <div className="ro-insta-card__who">
        {shown ? (
          <Avatar
            decorative
            name={shown.name ?? shown.handle}
            size="lg"
            {...(shown.avatarUrl ? { src: shown.avatarUrl } : {})}
          />
        ) : (
          <Skeleton kind="avatar" />
        )}
        <p className="ro-insta-card__names">
          {shown ? (
            <>
              <span className="ro-insta-card__name">
                {shown.name ?? `@${shown.handle}`}
              </span>
              <span className="ro-insta-card__handle">@{shown.handle}</span>
            </>
          ) : (
            <>
              <Skeleton height="16px" kind="block" width="9rem" />
              <Skeleton height="12px" kind="block" width="6rem" />
            </>
          )}
        </p>
        {example ? <Chip kind="status">Example</Chip> : null}
        {confirmed ? (
          <Chip kind="status" tone="positive">
            That’s you
          </Chip>
        ) : null}
      </div>
      <dl className="ro-insta-card__counts">
        {counts.map(([label, value]) => (
          <div key={label}>
            <dd>
              {shown ? (
                compactCount(value)
              ) : (
                <Skeleton height="20px" kind="block" width="2.5rem" />
              )}
            </dd>
            <dt>{label}</dt>
          </div>
        ))}
      </dl>
      {children ? (
        <div className="ro-insta-card__actions">{children}</div>
      ) : null}
    </article>
  );
}
