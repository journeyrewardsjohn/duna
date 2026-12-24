import { describe, expect, it } from "vitest";
import { dependentsFrom } from "./acting-for";

const guardianId = "10000000-0000-4000-8000-000000000010";
const minor = { personId: "minor-1", displayName: "Remy Lewis" };
const household = [
  {
    person: {
      id: minor.personId,
      displayName: minor.displayName,
      avatarUrl: "/remy.jpg",
    },
    role: "dependent" as const,
    relationship: "Child",
  },
];

describe("dependentsFrom", () => {
  it("shows a linked junior's photo from the settings household", () => {
    const [remy] = dependentsFrom({
      guardianId,
      links: [{ guardian: { personId: guardianId }, minor }],
      settingsHousehold: household,
    });
    expect(remy).toMatchObject({
      displayName: "Remy Lewis",
      avatarUrl: "/remy.jpg",
    });
  });

  it("keeps the photo without a link, and leaves it out when there is none", () => {
    expect(
      dependentsFrom({ guardianId, settingsHousehold: household })[0],
    ).toHaveProperty("avatarUrl", "/remy.jpg");
    expect(
      dependentsFrom({
        guardianId,
        links: [{ guardian: { personId: guardianId }, minor }],
      })[0],
    ).not.toHaveProperty("avatarUrl");
  });
});
