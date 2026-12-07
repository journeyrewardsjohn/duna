import { Chip } from "@duna/ui/tideline";

/**
 * A demo club's confirmation: the payment was simulated (an order paid with
 * method `demo`) and nothing was charged. Shown when a checkout result
 * carries `demoPaymentSimulated`.
 */
export function DemoPaymentNote() {
  return (
    <p className="ck-fact" data-testid="demo-payment-simulated">
      <Chip kind="status">Demo: payment simulated</Chip>
      <span>Nothing was charged.</span>
    </p>
  );
}
