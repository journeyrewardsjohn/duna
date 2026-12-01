import { Chip, Notice } from "@duna/ui/tideline";
import type { ReactNode } from "react";
import { PageSection } from "@/components/shell/page-header";

/**
 * Small parts the Duna Admin tool consoles share: the answer a form's
 * action gave, a titled section, and the way money and dates are said.
 */

export interface ToolActionState {
  readonly status: "idle" | "success" | "error";
  readonly message: string;
}

/** What an action answered: nothing before it ran, then a status or an alert. */
export function FormNotice({ state }: { readonly state: ToolActionState }) {
  if (state.status === "idle") return null;
  return (
    <Notice
      role={state.status === "error" ? "alert" : "status"}
      tone={state.status === "error" ? "danger" : "positive"}
    >
      {state.message}
    </Notice>
  );
}

/** A titled block of a console; `aside` holds a count or a link. */
export function ToolSection({
  id,
  title,
  aside,
  description,
  children,
}: {
  readonly id: string;
  readonly title: ReactNode;
  readonly aside?: ReactNode;
  readonly description?: ReactNode;
  readonly children: ReactNode;
}) {
  return (
    <PageSection aside={aside} id={id} title={title}>
      {description ? <p className="adm-quiet">{description}</p> : null}
      {children}
    </PageSection>
  );
}

export function Count({ value }: { readonly value: number | string }) {
  return (
    <Chip kind="metric" value={value}>
      Total
    </Chip>
  );
}

export function money(minor: number, currency: string): string {
  return new Intl.NumberFormat("en-US", { style: "currency", currency }).format(
    minor / 100,
  );
}

export function when(value: string): string {
  return new Intl.DateTimeFormat("en-US", {
    dateStyle: "medium",
    timeStyle: "short",
  }).format(new Date(value));
}
