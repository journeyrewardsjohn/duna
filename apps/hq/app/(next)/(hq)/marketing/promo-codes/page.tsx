import { Button, Chip } from "@duna/ui/tideline";
import type { Metadata } from "next";
import {
  loadPromoCodes,
  marketingContext,
} from "@/components/marketing/marketing-data";
import { promoState } from "@/components/marketing/marketing-model";
import { MarketingScreen } from "@/components/marketing/marketing-screen";
import { MarketingBlockState } from "@/components/marketing/marketing-states";
import { PromoList } from "@/components/marketing/promo-list";
import { PageSection } from "@/components/shell/page-header";

export const metadata: Metadata = { title: "Promo codes" };

/**
 * Marketing › Promo codes (H-MARKETING): every code with its state, how
 * often it was used out of its limit, and its sales and discounts. Only for
 * people who may see club money (decided on the server, before any read).
 */
export default async function PromoCodesPage() {
  const context = await marketingContext();
  const loaded =
    context.session.access === "operator" && context.canSeeMoney
      ? await loadPromoCodes()
      : undefined;
  const workspace = loaded?.state === "ok" ? loaded.data : undefined;
  const canChange =
    context.canWritePromoCodes && context.capabilities.promoCodes;
  const active = workspace?.promoCodes.filter(
    (promo) => promoState(promo) === "active",
  ).length;
  return (
    <MarketingScreen
      actions={
        canChange && workspace?.promoCodes.length ? (
          <Button href="/marketing/promo-codes/create" variant="primary">
            New promo code
          </Button>
        ) : undefined
      }
      askLabel="Promo codes"
      askStarters={[
        "Which promo code was used most this month?",
        "Make a code for 20% off clinics this week",
      ]}
      description="Codes people type at checkout for money off"
      meta={
        workspace && workspace.promoCodes.length ? (
          <Chip kind="metric" value={String(active ?? 0)}>
            Active
          </Chip>
        ) : undefined
      }
      tab="promo-codes"
      title="Marketing"
    >
      <PageSection flush id="codes" title="Promo codes">
        {!loaded ? null : loaded.state !== "ok" ? (
          <MarketingBlockState
            loaded={loaded}
            organization={context.organization}
            retryHref="/marketing/promo-codes"
            what="your promo codes"
          />
        ) : (
          <PromoList canChange={canChange} codes={loaded.data.promoCodes} />
        )}
      </PageSection>
    </MarketingScreen>
  );
}
