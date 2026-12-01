import { describe, expect, it } from "vitest";
import { seesSetupDetail, setupSentence, setupWords } from "./setup-words";

const technical =
  /duna team|duna support|environment|database|key|configured|provider/i;

describe("setup wording by role", () => {
  it.each([
    "coach",
    "front-desk",
    "scorekeeper",
    "manager",
    "accountant",
  ] as const)(
    "tells a %s one plain sentence and who at the club can fix it",
    (role) => {
      const words = setupWords({
        feature: "The inbox",
        needs: "Duna Database",
        roles: [role],
        organization: "Salt Creek Volleyball",
      });
      expect(words.detail).toBe(false);
      expect(words.title).toBe("The inbox isn't available yet");
      expect(words.body).toBe(
        "An owner or admin of Salt Creek Volleyball can get it set up.",
      );
      expect(`${words.title} ${words.body}`).not.toMatch(technical);
    },
  );

  it.each(["owner", "admin", "super-admin"] as const)(
    "tells an %s what to set up",
    (role) => {
      expect(seesSetupDetail([role])).toBe(true);
      expect(
        setupWords({
          feature: "The inbox",
          needs: "Duna Database",
          roles: [role],
        }).body,
      ).toBe(
        "It needs Duna Database. Duna support sets this up for your club.",
      );
    },
  );

  it("sends the owner to the club's own setup when the club does it", () => {
    expect(
      setupWords({
        feature: "Online payments",
        needs: "Duna Pay",
        fixer: "club",
        roles: ["owner"],
      }).body,
    ).toBe("It needs Duna Pay. Nothing is sent or charged until it is set up.");
    expect(
      setupWords({
        feature: "Online payments",
        fixer: "club",
        roles: ["coach"],
      }).body,
    ).toBe("An owner or admin of your club can set it up.");
  });

  it("makes one line for a toast, with what did not happen", () => {
    expect(
      setupSentence(
        { feature: "This", roles: ["front-desk"] },
        "Nothing was changed.",
      ),
    ).toBe(
      "This isn't available yet. An owner or admin of your club can get it set up. Nothing was changed.",
    );
  });
});
