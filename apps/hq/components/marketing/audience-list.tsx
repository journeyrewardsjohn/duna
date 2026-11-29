import type { MarketingAudience } from "@duna/api";
import {
  AvatarStack,
  Button,
  Chip,
  EmptyFirstUse,
  rallyStyle,
  riseClassName,
} from "@duna/ui/tideline";
import Link from "next/link";
import {
  audienceInWords,
  audienceModeWords,
  pendingFactsWords,
  peopleCount,
} from "./marketing-model";

/** Hidden, for a role that may not see club money (decided by the server). */
export const RESTRICTED_RULE_WORDS =
  "Its rule uses payment information, so it and the people in it are shown only to people who can see club money.";

/** The first few people in an audience, as faces and names. */
export function AudiencePreview({
  audience,
}: {
  readonly audience: MarketingAudience;
}) {
  if (audience.restricted || audience.members.length === 0) return null;
  const names = audience.members.map((member) => member.displayName);
  const rest = audience.estimatedSize - names.length;
  return (
    <span className="mk-preview">
      <AvatarStack
        label={`${peopleCount(audience.estimatedSize)} in ${audience.name}`}
        people={audience.members.map((member) => ({
          name: member.displayName,
          ...(member.avatarUrl ? { src: member.avatarUrl } : {}),
        }))}
        size="xs"
      />
      <span>
        {names.join(", ")}
        {rest > 0 ? ` and ${rest} more` : ""}
      </span>
    </span>
  );
}

/**
 * The club's audiences: each with its rule in words, how many people it
 * holds today and who some of them are. A rule on payment facts is hidden
 * (by the server) from people who may not see club money.
 */
export function AudienceList({
  audiences,
  canCreate,
}: {
  readonly audiences: readonly MarketingAudience[];
  readonly canCreate: boolean;
}) {
  if (audiences.length === 0)
    return (
      <EmptyFirstUse
        action={
          canCreate ? (
            <Button href="/marketing/audiences/create" variant="primary">
              New audience
            </Button>
          ) : undefined
        }
        description={
          canCreate
            ? "Save a group once (people you choose, a rule like “juniors’ parents”, or both) and use it for every campaign. Duna shows who is in it before you save."
            : "Nobody at the club has saved an audience yet."
        }
        icon="users"
        title="No audiences yet"
      />
    );
  const ordered = [...audiences].sort(
    (left, right) =>
      Number(left.status === "archived") - Number(right.status === "archived"),
  );
  return (
    <ul aria-label="Audiences" className="mk-rows">
      {ordered.map((audience, index) => (
        <li
          className={`mk-row mk-row--link ${riseClassName()}`}
          key={audience.id}
          style={rallyStyle(index)}
        >
          <Link
            className="mk-row__link"
            href={`/marketing/audiences/${audience.id}`}
          >
            <span className="mk-row__label">
              {audience.name}
              <Chip kind="taxonomy">{audienceModeWords[audience.mode]}</Chip>
              {audience.status === "archived" ? (
                <Chip tone="neutral">Archived</Chip>
              ) : null}
            </span>
            <span className="mk-row__description">
              {audience.restricted
                ? RESTRICTED_RULE_WORDS
                : audienceInWords({
                    mode: audience.mode,
                    ruleAst: audience.ruleAst,
                  })}
            </span>
            <span className="mk-row__meta">
              <span className="td-num">
                {peopleCount(audience.estimatedSize)}
              </span>
              {audience.projectionStatus === "partial" &&
              audience.unavailableFactKeys.length &&
              !audience.restricted ? (
                <span>
                  Can&apos;t check{" "}
                  {pendingFactsWords(audience.unavailableFactKeys)} yet
                </span>
              ) : null}
              <AudiencePreview audience={audience} />
            </span>
          </Link>
        </li>
      ))}
    </ul>
  );
}
