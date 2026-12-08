import "@/components/player/player.css";

import type { Metadata } from "next";
import { AppLink } from "@/components/app-shell/navigation";
import { ProIdentityCheck } from "@/components/player/identity/pro-identity-check";

export const metadata: Metadata = { title: "Verify it’s you" };

/**
 * `/app/identity-check?claim=…`: the ID check on one professional profile
 * claim. Stripe's hosted check returns here (through
 * `/identity-check/return`), and a Super Admin's "Request ID check" message
 * links here.
 */
export default async function IdentityCheckPage({
  searchParams,
}: {
  readonly searchParams: Promise<{ readonly claim?: string }>;
}) {
  const { claim } = await searchParams;
  const claimId =
    claim && /^[0-9a-f-]{36}$/i.test(claim) ? claim.toLowerCase() : undefined;
  return (
    <div className="pp pp--narrow">
      {claimId ? (
        <ProIdentityCheck claimId={claimId} />
      ) : (
        <p>
          This link is missing its claim. Open it again from your Duna message,
          or go to{" "}
          <AppLink href="/app/onboarding">your Duna Rating setup</AppLink>.
        </p>
      )}
    </div>
  );
}
