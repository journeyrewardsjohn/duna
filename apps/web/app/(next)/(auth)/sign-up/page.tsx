import { hostedClubForReturnTo } from "@/components/connect/club-context";
import { AuthEntry } from "@/components/site/auth-entry";
import { catalogPurchaseAuthContext } from "@/lib/catalog-auth";
import { safeReturnTo } from "@/lib/safe-return-to";

export default async function SignUpPage({
  searchParams,
}: {
  readonly searchParams: Promise<{
    readonly returnTo?: string | readonly string[];
    readonly product?: string | readonly string[];
    readonly organization?: string | readonly string[];
  }>;
}) {
  const { returnTo, product, organization } = await searchParams;
  const safe = safeReturnTo(returnTo);
  // A club's member link or a Connect request: the club's own theme.
  const club = await hostedClubForReturnTo(safe);
  return (
    <AuthEntry
      club={club}
      mode="sign-up"
      purchaseContext={catalogPurchaseAuthContext({ product, organization })}
      returnTo={safe}
    />
  );
}
