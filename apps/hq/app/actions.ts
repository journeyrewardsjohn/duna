"use server";

import { revalidatePath } from "next/cache";
import { getServerCaller } from "@/lib/api";

export interface OperatorActionState {
  readonly status: "idle" | "success" | "error";
  readonly message: string;
  readonly onboardingUrl?: string;
  readonly entityId?: string;
  readonly privateClaimLink?: string;
  readonly invitationUrl?: string;
  readonly deliveryStatus?: "not-configured" | "sent" | "failed";
  readonly personName?: string;
  readonly entryPaymentTreatment?: "complimentary" | "to-be-paid";
  readonly scheduleProposal?: {
    readonly summary: string;
    readonly blocks: readonly {
      readonly weekday: number;
      readonly startsAtMinute: number;
      readonly endsAtMinute: number;
      readonly mode:
        | "open"
        | "rentals-only"
        | "members-only"
        | "private-lessons-only"
        | "group-only"
        | "league-reserved"
        | "maintenance"
        | "blocked";
    }[];
    readonly assumptions: readonly string[];
  };
}

function field(formData: FormData, name: string): string {
  return String(formData.get(name) ?? "").trim();
}

function optionalField(formData: FormData, name: string): string | undefined {
  return field(formData, name) || undefined;
}

function numberField(formData: FormData, name: string): number {
  const value = Number(field(formData, name));
  if (!Number.isFinite(value)) throw new Error(`${name} must be a number.`);
  return value;
}

function result(
  status: OperatorActionState["status"],
  message: string,
  onboardingUrl?: string,
  entityId?: string,
  privateClaimLink?: string,
): OperatorActionState {
  return { status, message, onboardingUrl, entityId, privateClaimLink };
}

function friendlyErrorMessage(error: unknown): string {
  const message =
    error instanceof Error ? error.message : "The change could not be saved.";
  try {
    const issues = JSON.parse(message) as readonly {
      readonly path?: readonly (string | number)[];
      readonly message?: string;
    }[];
    if (Array.isArray(issues)) {
      const fields = new Set(
        issues.flatMap((issue) =>
          Array.isArray(issue.path) ? issue.path.map(String) : [],
        ),
      );
      if (
        ["addressLine1", "locality", "administrativeArea", "postalCode"].some(
          (fieldName) => fields.has(fieldName),
        )
      ) {
        return "Choose a complete Google address, or enter the city, state or region, and postal code manually.";
      }
      const firstIssue = issues[0];
      const path = firstIssue?.path ?? [];
      const fieldName = path[0];
      const fieldLabel =
        fieldName === "keySections"
          ? `Key section ${typeof path[1] === "number" ? path[1] + 1 : ""}${
              path[2] === "title"
                ? " title"
                : path[2] === "markdown"
                  ? " text"
                  : ""
            }`.trim()
          : fieldName === "markdown"
            ? "Full waiver text"
            : fieldName === "signatureValidityDays"
              ? "Signature validity"
              : fieldName === "playerAcknowledgementMinimumAge"
                ? "Player acknowledgement age"
                : fieldName === "title"
                  ? "Library name"
                  : undefined;
      if (fieldLabel && firstIssue?.message) {
        return `${fieldLabel}: ${firstIssue.message}`;
      }
      return "Some required information is missing or invalid. Review the form and try again.";
    }
  } catch {
    // Non-validation errors already carry a useful, user-facing message.
  }
  return message;
}

function errorState(error: unknown): OperatorActionState {
  return result("error", friendlyErrorMessage(error));
}

export async function grantOrganizationAccessAction(
  _previous: OperatorActionState,
  formData: FormData,
): Promise<OperatorActionState> {
  try {
    const role = field(formData, "role");
    if (
      role !== "director" &&
      role !== "manager" &&
      role !== "coach" &&
      role !== "front-desk" &&
      role !== "accountant"
    ) {
      throw new Error("Choose a valid organization role.");
    }
    const workerClassification = field(formData, "workerClassification");
    if (
      workerClassification !== "1099-contractor" &&
      workerClassification !== "w2-employee"
    ) {
      throw new Error("Choose 1099 contractor or W-2 employee.");
    }
    const deliveryMode = field(formData, "deliveryMode") || "link-only";
    if (deliveryMode !== "link-only" && deliveryMode !== "send") {
      throw new Error("Choose a valid invitation delivery method.");
    }
    const caller = await getServerCaller();
    const granted = await caller.admin.grantOrganizationAccess({
      organizationId: field(formData, "organizationId"),
      email: field(formData, "email"),
      displayName: optionalField(formData, "displayName"),
      role,
      workerClassification,
      deliveryMode,
      idempotencyKey: crypto.randomUUID(),
    });
    revalidatePath("/admin");
    revalidatePath(`/admin/organizations/${field(formData, "organizationId")}`);
    return result(
      "success",
      granted.status === "granted"
        ? granted.workosSync === "synced"
          ? "Access granted and WorkOS membership synchronized."
          : "Access granted in Duna. WorkOS will link when this user and organization are connected."
        : "Invitation created. Share the private claim link below.",
      undefined,
      granted.id,
      granted.privateClaimLink,
    );
  } catch (error) {
    return errorState(error);
  }
}

export async function createRefundPolicyAction(
  _previous: OperatorActionState,
  formData: FormData,
): Promise<OperatorActionState> {
  void _previous;
  try {
    const mode = field(formData, "mode");
    if (mode !== "refundable" && mode !== "non-refundable") {
      throw new Error("Choose refundable or non-refundable.");
    }
    const cutoffValue = Math.max(0, numberField(formData, "cutoffValue"));
    const cutoffUnit = field(formData, "cutoffUnit");
    if (cutoffUnit !== "hours" && cutoffUnit !== "days") {
      throw new Error("Choose hours or days for the refund cutoff.");
    }
    const caller = await getServerCaller();
    await caller.operator.createRefundPolicy({
      name: field(formData, "name"),
      mode,
      refundBeforeMinutes:
        mode === "refundable"
          ? Math.round(cutoffValue * (cutoffUnit === "days" ? 1_440 : 60))
          : undefined,
      terms: field(formData, "terms"),
      makeDefault: field(formData, "makeDefault") === "on",
      idempotencyKey: crypto.randomUUID(),
    });
    revalidatePath("/money");
    revalidatePath("/events/create");
    return result(
      "success",
      "Refund policy saved and ready for new purchases.",
    );
  } catch (error) {
    return errorState(error);
  }
}
