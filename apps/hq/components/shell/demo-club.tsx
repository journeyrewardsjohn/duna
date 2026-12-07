"use client";

import { hqHref } from "@duna/core/hq-routes";
import { Icon, type IconName } from "@duna/ui/icons";
import {
  Button,
  Dialog,
  DialogActions,
  DialogClose,
  DialogContent,
  DialogTrigger,
  Notice,
} from "@duna/ui/tideline";
import { useRouter } from "next/navigation";
import { useEffect } from "react";
import { useFormStatus } from "react-dom";
import {
  leaveDemoClubAction,
  openDemoClubAction,
  resetDemoClubAction,
} from "@/app/demo-actions";

export const DEMO_BANNER_COPY =
  "Demo club. Sample people; nothing is sent or charged.";

function SubmitButton({
  icon,
  label,
  variant = "secondary",
  block = false,
}: {
  readonly icon: IconName;
  readonly label: string;
  readonly variant?: "primary" | "secondary" | "ghost";
  readonly block?: boolean;
}) {
  const { pending } = useFormStatus();
  return (
    <Button
      block={block}
      icon={<Icon name={icon} size="inline" />}
      loading={pending}
      size="sm"
      type="submit"
      variant={variant}
    >
      {label}
    </Button>
  );
}

/** "Open a demo club": creates (or reopens) the person's own demo club. */
export function OpenDemoClubButton({
  existing,
  block = false,
}: {
  readonly existing: boolean;
  readonly block?: boolean;
}) {
  return (
    <form action={openDemoClubAction}>
      <SubmitButton
        block={block}
        icon="court"
        label={existing ? "Open your demo club" : "Open a demo club"}
      />
    </form>
  );
}

export function LeaveDemoClubButton({
  block = false,
}: {
  readonly block?: boolean;
}) {
  return (
    <form action={leaveDemoClubAction}>
      <SubmitButton block={block} icon="close" label="Leave demo" />
    </form>
  );
}

/** Reset asks first: it throws away everything changed in the demo club. */
function ResetDemoClub() {
  return (
    <Dialog>
      <DialogTrigger size="sm" variant="ghost">
        <Icon name="undo" size="inline" />
        Reset demo
      </DialogTrigger>
      <DialogContent
        description="Everything you changed in the demo club is thrown away and the sample club is built again. It takes about a minute. Your real clubs are not touched."
        title="Reset the demo club?"
      >
        <DialogActions>
          <DialogClose>Keep it</DialogClose>
          <form action={resetDemoClubAction}>
            <SubmitButton icon="undo" label="Reset demo" variant="primary" />
          </form>
        </DialogActions>
      </DialogContent>
    </Dialog>
  );
}

/** Across every HQ page while the demo club is open. */
export function DemoBanner() {
  return (
    <Notice
      action={
        <div className="hqs-demo__actions">
          <Button
            href={hqHref("demoViewAs")}
            icon={<Icon name="eye" size="inline" />}
            size="sm"
            variant="secondary"
          >
            View as a member
          </Button>
          <ResetDemoClub />
          <LeaveDemoClubButton />
        </div>
      }
      banner
      className="hqs-demo"
      role="status"
    >
      {DEMO_BANNER_COPY}
    </Notice>
  );
}

/**
 * While the demo club is built (or rebuilt): what is happening, and the page
 * looks again every few seconds until it is ready.
 */
export function DemoBuilding({ failed }: { readonly failed: boolean }) {
  const router = useRouter();
  useEffect(() => {
    if (failed) return;
    const timer = window.setInterval(() => router.refresh(), 5_000);
    return () => window.clearInterval(timer);
  }, [failed, router]);
  return (
    <div className="hqs-state" role="status">
      <Notice
        banner
        className="hqs-demo"
        title={
          failed
            ? "Your demo club could not be built"
            : "Building your demo club"
        }
      >
        {failed
          ? "Something stopped it part way. Try again, or leave the demo."
          : "Sample members, families, products, lessons, court bookings, tournaments and leagues are being set up. This takes about a minute; this page updates by itself."}
      </Notice>
      <div className="hqs-demo__actions">
        {failed ? <OpenDemoClubButton existing /> : null}
        <LeaveDemoClubButton />
      </div>
    </div>
  );
}
