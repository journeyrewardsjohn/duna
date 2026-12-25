import { describe, expect, it } from "vitest";
import { fromAddressNamed } from "../../resend";
import { mailImage } from "./club-email";
import { playerInvitationEmail, staffInvitationEmail } from "./emails";

const link = "https://duna.coach/join/team/token";
const staff = (name: string, role: "coach" | "front-desk" = "coach") =>
  staffInvitationEmail({
    club: { name },
    invitedName: "Ana Reef",
    inviterName: "Riley",
    role,
    workerClassification: "w2-employee",
    link,
  });

describe("invitation emails", () => {
  it("says who, which club, as what, and where to accept", () => {
    const email = staff("Reef Club", "front-desk");
    expect(email.text).toContain("Hi Ana.");
    expect(email.text).toContain("join Reef Club as front desk");
    expect(email.text).toContain(link);
    expect(email.html).toContain(link);
  });

  it("escapes what a club typed", () => {
    expect(staff("<b>Reef</b>").html).not.toContain("<b>Reef</b>");
  });

  it("speaks to a guardian about their player", () => {
    const email = playerInvitationEmail({
      club: { name: "Reef Club" },
      invitedName: "Sam Park",
      guardian: { name: "Pat Park" },
      inviterName: "Riley",
      link,
    });
    expect(email.subject).toBe("Reef Club invited you and Sam to Duna");
    expect(email.text).toContain("Hi Pat.");
  });

  it("shows only pictures a mail app can load", () => {
    expect(mailImage("https://example.com/logo.png")).toBeTruthy();
    expect(mailImage("https://example.com/logo.svg")).toBeUndefined();
    expect(mailImage("http://example.com/logo.png")).toBeUndefined();
  });

  it("names the club as the sender without letting it change the address", () => {
    expect(fromAddressNamed("Duna <hello@example.com>", "Reef on Duna")).toBe(
      '"Reef on Duna" <hello@example.com>',
    );
    expect(
      fromAddressNamed("hello@example.com", 'Bad" <x@evil.test>\n'),
    ).toMatch(/^"[^"<>\n]*" <hello@example\.com>$/);
  });
});
