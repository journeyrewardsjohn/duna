import type { inferRouterInputs, inferRouterOutputs } from "@trpc/server";
import { describe, expectTypeOf, it } from "vitest";
import type { AppRouter } from "./router";

type Inputs = inferRouterInputs<AppRouter>;
type Outputs = inferRouterOutputs<AppRouter>;

/*
 * Pins the input and output types of procedures from different routers, so a
 * change that only reshapes how the router's declaration is written (named
 * interfaces, annotations) cannot change what a client sees. These are
 * compile-time assertions: `pnpm typecheck` is what fails.
 */
describe("app router types", () => {
  it("pins a public output", () => {
    expectTypeOf<Inputs["public"]["health"]>().toEqualTypeOf<void>();
    expectTypeOf<Outputs["public"]["health"]>().toEqualTypeOf<{
      status: "ok";
      service: "duna-api";
      time: string;
      databaseConfigured: boolean;
      stripeConfigured: boolean;
    }>();
  });

  it("pins a player query", () => {
    expectTypeOf<Inputs["player"]["playerFollowState"]>().toEqualTypeOf<{
      playerPersonId: string;
    }>();
    expectTypeOf<Outputs["player"]["playerFollowState"]>().toEqualTypeOf<{
      following: boolean;
      notifyRegistrations: boolean;
      notifyWatch: boolean;
      notifyResults: boolean;
    }>();
  });

  it("pins a player mutation", () => {
    expectTypeOf<Inputs["player"]["cancelBooking"]>().toEqualTypeOf<{
      bookingId: string;
      idempotencyKey: string;
    }>();
    expectTypeOf<Outputs["player"]["cancelBooking"]>().toEqualTypeOf<{
      id: string;
      status: "cancelled";
      refundStatus: "not-applicable" | "submitted" | "review-required";
      message: string;
    }>();
  });

  it("pins an operator procedure in a mounted sub-router", () => {
    expectTypeOf<
      Inputs["operator"]["pay"]["taxSettings"]
    >().toEqualTypeOf<void>();
    expectTypeOf<Outputs["operator"]["pay"]["taxSettings"]>().toEqualTypeOf<{
      marketplaceTaxEnabled: boolean;
      registrationStatus:
        "pending" | "restricted" | "active" | "not-configured";
      taxIdVerified: boolean;
    }>();
    expectTypeOf<Outputs["operator"]["deactivatePromoCode"]>().toEqualTypeOf<{
      id: string;
      active: false;
    }>();
  });

  it("pins an admin list", () => {
    expectTypeOf<Inputs["admin"]["sandPlayerSearch"]>().toEqualTypeOf<{
      query: string;
    }>();
    expectTypeOf<Outputs["admin"]["sandPlayerSearch"]>().toEqualTypeOf<
      {
        id: string;
        displayName: string;
        handle: string;
        profileClaimStatus: string;
        isProfessional: boolean;
      }[]
    >();
  });

  it("pins a messaging mutation", () => {
    expectTypeOf<Inputs["messaging"]["markRead"]>().toEqualTypeOf<{
      conversationId: string;
      sequence: number;
      asPrincipal?: "organization" | "user" | undefined;
    }>();
    expectTypeOf<Outputs["messaging"]["markRead"]>().toEqualTypeOf<{
      ok: true;
      id: string;
      message: string;
    }>();
  });
});
