import {
  Button,
  ErrorState,
  NotConfigured,
  Skeleton,
  SkeletonListRow,
} from "@duna/ui/tideline";
import { AccessDeniedState } from "@/lib/access-state";
import type { Loaded } from "./marketing-data";

/**
 * The honest states a Marketing block can be in: you need access, not set
 * up yet, not found, or failed with its reference. A block in one of these
 * shows no value.
 */
export function MarketingBlockState({
  loaded,
  what,
  organization,
  retryHref,
  backHref,
  needs = "Duna Database",
}: {
  readonly loaded: Exclude<Loaded<unknown>, { state: "ok" }>;
  /** "your campaigns" */
  readonly what: string;
  readonly organization: string;
  readonly retryHref?: string;
  readonly backHref?: string;
  readonly needs?: string;
}) {
  switch (loaded.state) {
    case "denied":
      return (
        <AccessDeniedState
          area={what.replace(/^\w/, (c) => c.toUpperCase())}
          compact
          grantedBy={`an owner of ${organization}`}
        />
      );
    case "not-configured":
      return (
        <NotConfigured
          compact
          feature={what.replace(/^\w/, (c) => c.toUpperCase())}
          needs={needs}
          owner="Duna support"
        />
      );
    case "not-found":
      return (
        <ErrorState
          action={
            backHref ? (
              <Button href={backHref} size="sm" variant="secondary">
                Back to the list
              </Button>
            ) : undefined
          }
          compact
          message="It may have been removed, or it belongs to another club."
          title={`We couldn't find ${what}`}
        />
      );
    case "error":
      return (
        <ErrorState
          action={
            retryHref ? (
              <Button href={retryHref} size="sm" variant="secondary">
                Reload
              </Button>
            ) : undefined
          }
          compact
          message="Something went wrong on our side. Reload to try again; the rest of Marketing still works."
          reference={loaded.reference}
          title={`Could not load ${what}`}
        />
      );
  }
}

/** Marketing while a screen loads: the title, the tabs, its rows. */
export function MarketingLoading({
  label = "Loading marketing",
}: {
  readonly label?: string;
}) {
  return (
    <div aria-busy="true" className="mk">
      <div className="hqs-page-head">
        <div className="hqs-page-head__row">
          <div className="hqs-page-head__text">
            <Skeleton kind="lines" label={label} lines={2} />
          </div>
        </div>
      </div>
      <div className="hqs-section mk-skeleton">
        {Array.from({ length: 5 }, (_, index) => (
          <SkeletonListRow key={index} lines={2} />
        ))}
      </div>
    </div>
  );
}
