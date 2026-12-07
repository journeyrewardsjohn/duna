import { describe, expect, it, vi } from "vitest";

vi.mock("@/app/workspace-actions", () => ({ switchWorkspaceAction: vi.fn() }));
vi.mock("@/app/demo-actions", () => ({ openDemoClubAction: vi.fn() }));

import { createOrganizationHref, orgSwitcherEntries } from "./org-switcher";

const organization = {
  id: "org-current",
  name: "Sunset Beach Club",
  plan: "club" as const,
  timezone: "America/Los_Angeles",
  stripeStatus: "connected" as const,
};

describe("organisation switcher", () => {
  it("lists the person's organisations with the current one first", () => {
    expect(
      orgSwitcherEntries({
        organization,
        currentWorkspaceId: "org-b",
        workspaces: [
          { id: "org-c", name: "Zuma Juniors" },
          { id: "org-b", name: "Ocean Park" },
          { id: "org-a", name: "Avalon Beach" },
        ],
      }),
    ).toEqual([
      { id: "org-b", name: "Ocean Park", current: true },
      { id: "org-a", name: "Avalon Beach", current: false },
      { id: "org-c", name: "Zuma Juniors", current: false },
    ]);
  });

  it("shows the current organisation when sign-in offers no list (demo)", () => {
    expect(orgSwitcherEntries({ organization, workspaces: [] })).toEqual([
      { id: "org-current", name: "Sunset Beach Club", current: true },
    ]);
  });

  it("lists the demo club, marked, and makes it current while it is open", () => {
    expect(
      orgSwitcherEntries({
        organization: { ...organization, id: "demo-id", name: "Harbor Sands" },
        workspaces: [{ id: "org-b", name: "Ocean Park" }],
        demoClub: {
          id: "demo-id",
          name: "Harbor Sands",
          state: "ready",
          current: true,
        },
      }),
    ).toEqual([
      { id: "demo-id", name: "Harbor Sands", current: true, demo: true },
      { id: "org-b", name: "Ocean Park", current: false },
    ]);
  });

  it("has nothing to switch to without an organisation", () => {
    expect(orgSwitcherEntries({ workspaces: [] })).toEqual([]);
  });

  it("creates a new organisation in Club setup's first run", () => {
    expect(createOrganizationHref).toBe("/setup/start?mode=create");
  });
});
