"use server";

import type { VenueLayoutAsset, VenueLayoutGeometry } from "@duna/api";
import { COURT_SURFACE_IDS, type CourtSurface } from "@duna/core";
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
  readonly venueAssignmentPlan?: {
    readonly sessionId: string;
    readonly generatedAt: string;
    readonly assignments: readonly {
      readonly matchId: string;
      readonly divisionName: string;
      readonly courtName: string;
      readonly scheduledAt: string;
      readonly estimatedMinutes: number;
      readonly reason: string;
    }[];
    readonly unassignedMatchIds: readonly string[];
    readonly assumptions: readonly string[];
  };
}

function field(formData: FormData, name: string): string {
  return String(formData.get(name) ?? "").trim();
}

function optionalField(formData: FormData, name: string): string | undefined {
  return field(formData, name) || undefined;
}

function courtSurfaceField(formData: FormData): CourtSurface {
  const value = field(formData, "surface");
  if (!COURT_SURFACE_IDS.includes(value as CourtSurface)) {
    throw new Error("Choose a valid court surface.");
  }
  return value as CourtSurface;
}

function numberField(formData: FormData, name: string): number {
  const value = Number(field(formData, name));
  if (!Number.isFinite(value)) throw new Error(`${name} must be a number.`);
  return value;
}

function optionalNumberField(
  formData: FormData,
  name: string,
): number | undefined {
  const value = field(formData, name);
  if (!value) return undefined;
  const parsed = Number(value);
  if (!Number.isFinite(parsed)) throw new Error(`${name} must be a number.`);
  return parsed;
}

function optionalMoneyMinor(
  formData: FormData,
  name: string,
): number | undefined {
  const value = field(formData, name);
  if (!value) return undefined;
  const parsed = Number(value);
  if (!Number.isFinite(parsed) || parsed < 0) {
    throw new Error(`${name} must be a non-negative amount.`);
  }
  return Math.round(parsed * 100);
}

function moneyMinor(formData: FormData, name: string): number {
  const value = optionalMoneyMinor(formData, name);
  if (value === undefined) throw new Error(`${name} is required.`);
  return value;
}

function confirmed(formData: FormData, name = "confirmed"): true {
  if (field(formData, name) !== "true") {
    throw new Error("Review and confirm this change before continuing.");
  }
  return true;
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

function revalidateOperator() {
  revalidatePath("/");
  revalidatePath("/schedule");
  revalidatePath("/programs");
  revalidatePath("/offerings");
  revalidatePath("/events");
  revalidatePath("/money");
  revalidatePath("/inbox");
  revalidatePath("/team");
  revalidatePath("/people");
  revalidatePath("/settings");
  revalidatePath("/setup/places");
  revalidatePath("/setup/places", "layout");
}

export async function updateCommerceSettingsAction(
  _previous: OperatorActionState,
  formData: FormData,
): Promise<OperatorActionState> {
  try {
    const addressLine1 = field(formData, "addressLine1");
    const locality = field(formData, "locality");
    const administrativeArea = field(formData, "administrativeArea");
    const postalCode = field(formData, "postalCode");
    if (!addressLine1 || !locality || !administrativeArea || !postalCode) {
      throw new Error(
        "Choose a complete Google address, or enter the city, state or region, and postal code manually.",
      );
    }
    const caller = await getServerCaller();
    await caller.operator.updateCommerceSettings({
      legalName: optionalField(formData, "legalName"),
      addressLine1,
      addressLine2: optionalField(formData, "addressLine2"),
      locality,
      administrativeArea,
      postalCode,
      countryCode: field(formData, "countryCode") || "US",
      googlePlaceId: optionalField(formData, "googlePlaceId"),
      latitude: optionalNumberField(formData, "latitude"),
      longitude: optionalNumberField(formData, "longitude"),
      stripeTaxEnabled: field(formData, "stripeTaxEnabled") === "true",
      confirmed: confirmed(formData),
      idempotencyKey: crypto.randomUUID(),
    });
    revalidateOperator();
    return result(
      "success",
      "Business address and automatic-tax preference saved.",
    );
  } catch (error) {
    return errorState(error);
  }
}

export async function addCalendarParticipantAction(
  _previous: OperatorActionState,
  formData: FormData,
): Promise<OperatorActionState> {
  try {
    const caller = await getServerCaller();
    await caller.operator.addCalendarParticipant({
      sessionId: field(formData, "sessionId"),
      personId: field(formData, "personId"),
      reason: field(formData, "reason") || "Added by an organization operator.",
      idempotencyKey: crypto.randomUUID(),
    });
    revalidateOperator();
    return result(
      "success",
      "Player added. Their in-app and push updates are queued.",
    );
  } catch (error) {
    return errorState(error);
  }
}

export async function launchDivisionTournamentAction(
  _previous: OperatorActionState,
  formData: FormData,
): Promise<OperatorActionState> {
  try {
    const caller = await getServerCaller();
    await caller.operator.launchDivisionTournament({
      divisionId: field(formData, "divisionId"),
      reason:
        field(formData, "reason") || "Director launched tournament operations.",
      confirmed: confirmed(formData),
      idempotencyKey: crypto.randomUUID(),
    });
    revalidateOperator();
    return result(
      "success",
      "Tournament is live. Courts can start scoring and players can follow the official draw.",
    );
  } catch (error) {
    return errorState(error);
  }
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

export async function createVenueLayoutAction(
  _previous: OperatorActionState,
  formData: FormData,
): Promise<OperatorActionState> {
  try {
    const sourceType = field(formData, "sourceType");
    if (sourceType !== "satellite" && sourceType !== "floorplan") {
      throw new Error("Choose satellite or floorplan mode.");
    }
    const caller = await getServerCaller();
    const created = await caller.operator.createVenueLayout({
      venueId: field(formData, "venueId"),
      name: field(formData, "name"),
      sourceType,
      eventSessionId: optionalField(formData, "eventSessionId"),
      duplicateFromLayoutId: optionalField(formData, "duplicateFromLayoutId"),
      floorplanImageUrl: optionalField(formData, "floorplanImageUrl"),
      mapCenterLatitude: optionalNumberField(formData, "mapCenterLatitude"),
      mapCenterLongitude: optionalNumberField(formData, "mapCenterLongitude"),
      mapZoom: optionalNumberField(formData, "mapZoom"),
      idempotencyKey: crypto.randomUUID(),
    });
    revalidateOperator();
    return result(
      "success",
      "A new editable layout version is ready.",
      undefined,
      created.id,
    );
  } catch (error) {
    return errorState(error);
  }
}

export async function saveVenueLayoutAction(
  _previous: OperatorActionState,
  formData: FormData,
): Promise<OperatorActionState> {
  try {
    const payload = JSON.parse(field(formData, "layout")) as {
      readonly layoutId: string;
      readonly name: string;
      readonly floorplanImageUrl?: string;
      readonly floorplanAnalysis?: Record<string, unknown>;
      readonly mapCenterLatitude?: number;
      readonly mapCenterLongitude?: number;
      readonly mapZoom: number;
      readonly mapBearing: number;
      readonly mapPitch: number;
      readonly assets: readonly Omit<VenueLayoutAsset, "layoutId">[];
    };
    const caller = await getServerCaller();
    await caller.operator.saveVenueLayout({
      ...payload,
      assets: [...payload.assets],
      idempotencyKey: crypto.randomUUID(),
    });
    revalidateOperator();
    return result("success", "Layout geometry and linked resources saved.");
  } catch (error) {
    return errorState(error);
  }
}

export async function createCourtFromVenueLayoutAction(
  _previous: OperatorActionState,
  formData: FormData,
): Promise<OperatorActionState> {
  try {
    const bookingPolicy = field(formData, "bookingPolicy");
    if (
      bookingPolicy !== "public" &&
      bookingPolicy !== "members" &&
      bookingPolicy !== "tiers" &&
      bookingPolicy !== "staff" &&
      bookingPolicy !== "none"
    ) {
      throw new Error("Choose who can book this court.");
    }
    const geometry = JSON.parse(
      field(formData, "geometry"),
    ) as VenueLayoutGeometry;
    const caller = await getServerCaller();
    await caller.operator.createCourtFromVenueLayout({
      layoutId: field(formData, "layoutId"),
      assetId: field(formData, "assetId"),
      name: field(formData, "name"),
      identifierCode: optionalField(formData, "identifierCode"),
      surface: courtSurfaceField(formData),
      capacity: numberField(formData, "capacity"),
      bookingPolicy,
      templateKey: field(formData, "templateKey"),
      geometry,
      idempotencyKey: crypto.randomUUID(),
    });
    revalidateOperator();
    return result(
      "success",
      "Court created and linked to this layout. Its full settings are ready in Courts.",
    );
  } catch (error) {
    return errorState(error);
  }
}

export async function publishVenueLayoutAction(
  _previous: OperatorActionState,
  formData: FormData,
): Promise<OperatorActionState> {
  try {
    const caller = await getServerCaller();
    await caller.operator.publishVenueLayout({
      layoutId: field(formData, "layoutId"),
      makePrimary: field(formData, "makePrimary") === "true",
      idempotencyKey: crypto.randomUUID(),
    });
    revalidateOperator();
    return result(
      "success",
      field(formData, "makePrimary") === "true"
        ? "Layout published and set as the player-facing default."
        : "Layout version published.",
    );
  } catch (error) {
    return errorState(error);
  }
}

export async function deleteVenueLayoutDraftAction(
  _previous: OperatorActionState,
  formData: FormData,
): Promise<OperatorActionState> {
  try {
    const caller = await getServerCaller();
    await caller.operator.deleteVenueLayoutDraft({
      layoutId: field(formData, "layoutId"),
      idempotencyKey: crypto.randomUUID(),
    });
    revalidateOperator();
    return result(
      "success",
      "Draft layout deleted.",
      undefined,
      field(formData, "layoutId"),
    );
  } catch (error) {
    return errorState(error);
  }
}

export async function unpublishVenueLayoutAction(
  _previous: OperatorActionState,
  formData: FormData,
): Promise<OperatorActionState> {
  try {
    const caller = await getServerCaller();
    await caller.operator.unpublishVenueLayout({
      layoutId: field(formData, "layoutId"),
      idempotencyKey: crypto.randomUUID(),
    });
    revalidateOperator();
    return result(
      "success",
      "Layout moved back to draft. The newest other published layout became the default when one was available.",
      undefined,
      field(formData, "layoutId"),
    );
  } catch (error) {
    return errorState(error);
  }
}

export async function saveVenueLayoutEventSettingsAction(
  _previous: OperatorActionState,
  formData: FormData,
): Promise<OperatorActionState> {
  try {
    const caller = await getServerCaller();
    await caller.operator.saveVenueLayoutEventSettings({
      sessionId: field(formData, "sessionId"),
      layoutId: field(formData, "layoutId"),
      aiCourtAssignmentEnabled:
        field(formData, "aiCourtAssignmentEnabled") === "true",
      averageMatchMinutes: numberField(formData, "averageMatchMinutes"),
      releaseCourtWhenFree: field(formData, "releaseCourtWhenFree") === "true",
      idempotencyKey: crypto.randomUUID(),
    });
    revalidateOperator();
    return result("success", "Tournament court assignment settings saved.");
  } catch (error) {
    return errorState(error);
  }
}

export async function previewVenueLayoutCourtAssignmentsAction(
  _previous: OperatorActionState,
  formData: FormData,
): Promise<OperatorActionState> {
  try {
    const caller = await getServerCaller();
    const plan = await caller.operator.venueLayoutCourtAssignmentPlan({
      sessionId: field(formData, "sessionId"),
    });
    return {
      status: "success",
      message: `${plan.assignments.length} court assignment${plan.assignments.length === 1 ? "" : "s"} planned.`,
      venueAssignmentPlan: plan,
    };
  } catch (error) {
    return errorState(error);
  }
}

export async function applyVenueLayoutCourtAssignmentsAction(
  _previous: OperatorActionState,
  formData: FormData,
): Promise<OperatorActionState> {
  try {
    const caller = await getServerCaller();
    await caller.operator.applyVenueLayoutCourtAssignments({
      sessionId: field(formData, "sessionId"),
      confirmed: confirmed(formData),
      idempotencyKey: crypto.randomUUID(),
    });
    revalidateOperator();
    return result("success", "AI court assignments applied to the tournament.");
  } catch (error) {
    return errorState(error);
  }
}

export async function updateMoneySettingsAction(
  _previous: OperatorActionState,
  formData: FormData,
): Promise<OperatorActionState> {
  void _previous;
  try {
    const payoutInterval = field(formData, "payoutInterval");
    const weeklyPayoutDay = field(formData, "weeklyPayoutDay");
    if (!["manual", "daily", "weekly", "monthly"].includes(payoutInterval)) {
      throw new Error("Choose a valid payout frequency.");
    }
    if (
      !["monday", "tuesday", "wednesday", "thursday", "friday"].includes(
        weeklyPayoutDay,
      )
    ) {
      throw new Error("Choose a valid weekly payout day.");
    }
    const caller = await getServerCaller();
    await caller.operator.updateMoneySettings({
      payoutInterval: payoutInterval as
        "manual" | "daily" | "weekly" | "monthly",
      weeklyPayoutDay: weeklyPayoutDay as
        "monday" | "tuesday" | "wednesday" | "thursday" | "friday",
      monthlyPayoutDay: numberField(formData, "monthlyPayoutDay"),
      minimumPayoutMinor: optionalMoneyMinor(formData, "minimumPayout") ?? 0,
      statementDescriptor: optionalField(formData, "statementDescriptor"),
      payoutStatementDescriptor: optionalField(
        formData,
        "payoutStatementDescriptor",
      ),
      idempotencyKey: crypto.randomUUID(),
    });
    revalidatePath("/money");
    revalidatePath("/money/setup");
    return result(
      "success",
      "Money settings saved. Stripe remains on manual rail payouts so Duna can enforce every refund hold before following your selected schedule.",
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

export async function createManualPayoutAction(
  _previous: OperatorActionState,
  formData: FormData,
): Promise<OperatorActionState> {
  void _previous;
  try {
    const caller = await getServerCaller();
    await caller.operator.createManualPayout({
      confirmed: confirmed(formData),
      idempotencyKey: crypto.randomUUID(),
    });
    revalidatePath("/money");
    return result(
      "success",
      "Payout submitted to the organization’s connected bank. Refund-held funds were excluded.",
    );
  } catch (error) {
    return errorState(error);
  }
}
