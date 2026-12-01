import { describe, expect, it } from "vitest";
import {
  payButton,
  requirementRowHint,
  requirementRowLabel,
  type CheckoutRequirement,
} from "./requirements";

const terms = (satisfied: boolean): CheckoutRequirement => ({
  id: "membership-terms",
  name: "the membership terms",
  kind: "agreement",
  satisfied,
});
const weather = (read: boolean, satisfied: boolean): CheckoutRequirement => ({
  id: "policy:weather",
  name: "the weather policy",
  kind: "agreement",
  mustRead: true,
  read,
  satisfied,
});
const session = (satisfied: boolean): CheckoutRequirement => ({
  id: "session",
  name: "a session",
  kind: "choice",
  prompt: "Choose a session to continue",
  satisfied,
});
const button = (requirements: readonly CheckoutRequirement[]) =>
  payButton({ requirements, readyLabel: "Pay $75.00" });

describe("the pay button is never silently off", () => {
  it("reads the action and total once everything is satisfied", () => {
    expect(button([terms(true), weather(true, true), session(true)])).toEqual({
      label: "Pay $75.00",
      ready: true,
      openTarget: false,
    });
    expect(button([])).toMatchObject({ label: "Pay $75.00", ready: true });
  });

  it("names an agreement that is missing and points at it", () => {
    expect(button([terms(false)])).toEqual({
      label: "Agree to the membership terms to continue",
      ready: false,
      target: "membership-terms",
      openTarget: false,
      remaining: "1 of 1 agreement left",
    });
  });

  it("asks to read a policy that must be opened first, and opens it", () => {
    expect(button([terms(true), weather(false, false)])).toEqual({
      label: "Read the weather policy to continue",
      ready: false,
      target: "policy:weather",
      openTarget: true,
      remaining: "1 of 2 agreements left",
    });
  });

  it("asks to agree once the policy was read", () => {
    expect(button([weather(true, false)])).toMatchObject({
      label: "Agree to the weather policy to continue",
      target: "policy:weather",
      openTarget: false,
    });
  });

  it("takes the first missing requirement in order, choices included", () => {
    expect(
      button([session(false), terms(false), weather(false, false)]),
    ).toEqual({
      label: "Choose a session to continue",
      ready: false,
      target: "session",
      openTarget: false,
      remaining: "2 of 2 agreements left",
    });
  });

  it("labels each required row with its state", () => {
    expect(requirementRowLabel(weather(false, false))).toBe(
      "Required · to read",
    );
    expect(requirementRowHint(weather(false, false))).toBe(
      "Open to read, then agree",
    );
    expect(requirementRowLabel(weather(true, false))).toBe("Required · read");
    expect(requirementRowHint(weather(true, false))).toBeUndefined();
    expect(requirementRowLabel(weather(true, true))).toBe("Required · agreed");
    expect(requirementRowLabel(terms(false))).toBe("Required · to agree");
    expect(requirementRowLabel(terms(true))).toBe("Required · agreed");
  });
});
