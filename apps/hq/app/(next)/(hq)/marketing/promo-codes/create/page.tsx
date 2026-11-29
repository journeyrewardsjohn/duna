import { Button } from "@duna/ui/tideline";
import type { Metadata } from "next";
import { AccessDeniedState } from "@/lib/access-state";
import {
  loadPromoCodes,
  marketingContext,
} from "@/components/marketing/marketing-data";
import { draftFromPromo } from "@/components/marketing/marketing-model";
import { MarketingScreen } from "@/components/marketing/marketing-screen";
import { MarketingBlockState } from "@/components/marketing/marketing-states";
import { PromoEditor } from "@/components/marketing/promo-editor";

export const metadata: Metadata = { title: "New promo code" };

/**
 * Marketing › Promo codes › New (H-MARKETING): a new code, or a new version
 * of one (`?revise=<id>` starts from its rules). Turning it on is confirmed.
 */
export default async function NewPromoCodePage({
  searchParams,
}: {
  readonly searchParams: Promise<{ revise?: string }>;
}) {
  const [{ revise }, context] = await Promise.all([
    searchParams,
    marketingContext(),
  ]);
  const allowed =
    context.session.access === "operator" &&
    context.canWritePromoCodes &&
    context.capabilities.promoCodes;
  const loaded = allowed ? await loadPromoCodes() : undefined;
  const original =
    loaded?.state === "ok" && revise
      ? loaded.data.promoCodes.find((promo) => promo.id === revise)
      : undefined;
  return (
    <MarketingScreen
      askLabel={
        original ? `A new version of ${original.code}` : "New promo code"
      }
      askStarters={["What limits make sense for a one-week offer?"]}
      back={{ href: "/marketing/promo-codes", label: "Promo codes" }}
      crumb={original ? "New version" : "New promo code"}
      description={
        original
          ? `${original.code} stays on until the new version is ready, then turns off`
          : "Say what it takes off, on what, when and for whom"
      }
      showTabs={false}
      tab="promo-codes"
      title={original ? "New code version" : "New promo code"}
    >
      {!allowed ? (
        <div className="hqs-state">
          <AccessDeniedState
            action={
              <Button href="/marketing/promo-codes" variant="secondary">
                Back to promo codes
              </Button>
            }
            area="Creating promo codes"
            grantedBy={`an owner or director of ${context.organization}`}
          />
        </div>
      ) : loaded && loaded.state !== "ok" ? (
        <MarketingBlockState
          loaded={loaded}
          organization={context.organization}
          retryHref="/marketing/promo-codes/create"
          what="your promo codes"
        />
      ) : revise && !original ? (
        <div className="hqs-state">
          <p className="mk-quiet">
            That promo code isn&apos;t in the list any more.{" "}
            <a className="mk-link" href="/marketing/promo-codes/create">
              Make a new one
            </a>{" "}
            instead.
          </p>
        </div>
      ) : loaded?.state === "ok" ? (
        <div className="hqs-section mk-pad">
          <PromoEditor
            revise={
              original
                ? {
                    id: original.id,
                    code: original.code,
                    draft: draftFromPromo(original),
                  }
                : undefined
            }
            workspace={loaded.data}
          />
        </div>
      ) : null}
    </MarketingScreen>
  );
}
