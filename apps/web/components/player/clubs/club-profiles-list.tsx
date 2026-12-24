import type { ClubProfileMine } from "@duna/api";
import { Chip } from "@duna/ui/tideline";
import { AppLink } from "@/components/app-shell/navigation";

export function clubProfilePath(item: {
  readonly organizationId: string;
  readonly personId: string;
  readonly isSelf: boolean;
}): string {
  const path = `/app/profile/clubs/${item.organizationId}`;
  return item.isSelf ? path : `${path}?for=${item.personId}`;
}

function state(item: ClubProfileMine[number]) {
  if (item.leftAt) return { label: "Past club", tone: "neutral" as const };
  if (item.sharing === "asked" || item.sharing === "changed") {
    return { label: "Waiting for a yes", tone: "attention" as const };
  }
  if (item.toFill > 0) {
    return { label: `${item.toFill} to fill in`, tone: "neutral" as const };
  }
  return item.sharing === "shared"
    ? { label: "On the club’s website", tone: "positive" as const }
    : undefined;
}

/** Every club's own page about me and my juniors, past clubs last. */
export function ClubProfilesList({
  items,
}: {
  readonly items: ClubProfileMine;
}) {
  return (
    <ul aria-label="Club profiles" className="pp-links">
      {items.map((item) => {
        const chip = state(item);
        return (
          <li key={`${item.organizationId}:${item.personId}`}>
            <AppLink
              className="pp-linkrow cp-linkrow"
              href={clubProfilePath(item)}
            >
              <span>
                {item.isSelf
                  ? item.organizationName
                  : `${item.displayName} at ${item.organizationName}`}
                <span className="td-meta td-num">
                  {[
                    item.jerseyNumber === undefined
                      ? undefined
                      : `#${item.jerseyNumber}`,
                    item.position,
                  ]
                    .filter(Boolean)
                    .join(" · ")}
                </span>
              </span>
              {chip ? (
                <Chip kind="status" tone={chip.tone}>
                  {chip.label}
                </Chip>
              ) : null}
            </AppLink>
          </li>
        );
      })}
    </ul>
  );
}
