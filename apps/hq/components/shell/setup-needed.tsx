"use client";

import { NotConfigured } from "@duna/ui/tideline";
import { useContext, type ReactNode } from "react";
import { ShellContext } from "./shell-context";
import { setupWords, type SetupFixer } from "./setup-words";

/**
 * A feature that is on but not set up, said to the person reading: staff
 * get one plain sentence and who at their club can fix it; the owner or an
 * admin is told what it needs and gets the setup link (`setup-words.ts`).
 * Use it in HQ instead of the kit's `NotConfigured`.
 */
export function SetupNeeded({
  feature,
  needs,
  fixer,
  setup,
  canSetUp,
  compact,
  className,
}: {
  /** The feature, as a subject: "Online payments". */
  readonly feature: string;
  /** What it needs, in product words; only the owner or an admin reads it. */
  readonly needs?: string;
  /** Who does the setting up: the club (`club`) or Duna for it (`duna`). */
  readonly fixer?: SetupFixer;
  /** The owner's setup page: a link or a Button. */
  readonly setup?: ReactNode;
  /** The screen already knows the reader may set this up (a scope check). */
  readonly canSetUp?: boolean;
  readonly compact?: boolean;
  readonly className?: string;
}) {
  // Outside the shell (the first run, Duna Admin) nobody is known to be an
  // owner, so the plain sentence shows unless the screen says otherwise.
  const session = useContext(ShellContext)?.session;
  const words = setupWords({
    feature,
    needs,
    fixer,
    canSetUp,
    roles: session?.roles ?? [],
    organization: session?.organization?.name,
  });
  return (
    <NotConfigured
      canSetUp={words.detail}
      className={className}
      compact={compact}
      feature={feature}
      message={words.body}
      setup={setup}
      title={words.title}
    />
  );
}
