import { SetupNeeded } from "@/components/shell/setup-needed";
import {
  Button,
  ErrorState,
  Skeleton,
  SkeletonListRow,
} from "@duna/ui/tideline";
import { AccessDeniedState } from "@/lib/access-state";
import type { Loaded } from "./settings-data";

/**
 * The honest states a Settings block can be in: you need access, not set up
 * yet, or failed with its reference. A block in one of these shows no value.
 */
export function SettingsBlockState({
  loaded,
  what,
  organization,
  retryHref,
  needs = "Duna Database",
}: {
  readonly loaded: Exclude<Loaded<unknown>, { state: "ok" }>;
  /** "your club's plan" */
  readonly what: string;
  readonly organization: string;
  readonly retryHref?: string;
  readonly needs?: string;
}) {
  switch (loaded.state) {
    case "denied":
      return (
        <AccessDeniedState
          area={what}
          compact
          grantedBy={`an owner of ${organization}`}
        />
      );
    case "not-configured":
      return (
        <SetupNeeded
          compact
          feature={what.replace(/^\w/, (c) => c.toUpperCase())}
          needs={needs}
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
          message="Something went wrong on our side. Reload to try again; the rest of Settings still works."
          reference={loaded.reference}
          title={`Could not load ${what}`}
        />
      );
  }
}

/** Settings while a section loads: the title, the sections beside, its rows. */
export function SettingsLoading({
  label = "Loading settings",
  nav = true,
}: {
  readonly label?: string;
  /** Settings' sections beside the body (not on Your account). */
  readonly nav?: boolean;
}) {
  return (
    <div aria-busy="true" className="st">
      <div className="hqs-page-head">
        <div className="hqs-page-head__row">
          <div className="hqs-page-head__text">
            <Skeleton kind="lines" label={label} lines={2} />
          </div>
        </div>
      </div>
      <div className={nav ? "st-frame" : "st-single"}>
        {nav ? (
          <div className="st-frame__nav st-skeleton">
            {Array.from({ length: 4 }, (_, index) => (
              <Skeleton key={index} kind="lines" lines={2} />
            ))}
          </div>
        ) : null}
        <div className="st-frame__body">
          <div className="hqs-section st-skeleton">
            {Array.from({ length: 4 }, (_, index) => (
              <SkeletonListRow avatar={false} key={index} lines={2} />
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}
