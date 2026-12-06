/**
 * An in-memory payment processor for checkout tests, installed at the
 * `stripe` module seam. It never talks to the network. It keeps just enough
 * behaviour to prove Duna's rules: one tax engine shared by the hosted page,
 * the tax calculation API and subscription invoices (so "same inputs, same
 * tax" is a real comparison), idempotency keys, manual capture, and the
 * states a payment, subscription and hosted page move through.
 */

type Json = Record<string, unknown>;

export interface FakeAddress {
  readonly country?: string;
  readonly postal_code?: string;
}

interface FakeIntent {
  id: string;
  amount: number;
  amount_received: number;
  currency: string;
  status: string;
  client_secret: string;
  customer?: string;
  capture_method: "automatic" | "manual";
  metadata: Record<string, string>;
  application_fee_amount?: number;
  transfer_data?: Json;
  on_behalf_of?: string;
  last_payment_error?: Json | null;
  latest_charge?: string | null;
}

interface FakeLine {
  readonly amount: number;
  readonly taxCode?: string;
  readonly inclusive?: boolean;
}

/** 8.25% in postal code 78701, nothing elsewhere, never on non-taxable. */
export function fakeTax(lines: readonly FakeLine[], address?: FakeAddress) {
  const rate = address?.postal_code === "78701" ? 0.0825 : 0;
  let exclusive = 0;
  for (const line of lines) {
    if (line.taxCode === "txcd_00000000" || line.inclusive) continue;
    exclusive += Math.round(line.amount * rate);
  }
  const subtotal = lines.reduce((total, line) => total + line.amount, 0);
  return { taxExclusive: exclusive, total: subtotal + exclusive };
}

export function createFakeStripe() {
  let sequence = 0;
  const next = (prefix: string) => `${prefix}_${(sequence += 1)}`;
  const idempotent = new Map<string, unknown>();
  const once = async <T>(
    key: string | undefined,
    make: () => T,
  ): Promise<T> => {
    if (key && idempotent.has(key)) return idempotent.get(key) as T;
    const value = make();
    if (key) idempotent.set(key, value);
    return value;
  };
  const state = {
    customers: new Map<string, { id: string; address?: FakeAddress }>(),
    intents: new Map<string, FakeIntent>(),
    subscriptions: new Map<string, Json>(),
    sessions: new Map<string, Json>(),
    calculations: new Map<string, Json>(),
    prices: new Map<
      string,
      { unit_amount: number; product: string; tax_behavior?: string }
    >(),
    products: new Map<
      string,
      { id: string; tax_code?: string; metadata: Json }
    >(),
    coupons: new Map<string, { amount_off: number }>(),
    taxTransactions: [] as Json[],
    taxReversals: [] as Json[],
    transferReversals: [] as Json[],
    calls: [] as { readonly method: string; readonly params: Json }[],
    /** The address a buyer would type on the hosted page. */
    hostedBillingAddress: undefined as FakeAddress | undefined,
    /** What a refund request answers with. */
    refundStatus: "succeeded" as string,
    refunds: [] as Json[],
    /**
     * Cards saved on a customer and how an off-session charge of each
     * answers: "ok", "declined" or "requires_action".
     */
    savedCards: new Map<
      string,
      { id: string; outcome: "ok" | "declined" | "requires_action" }[]
    >(),
  };
  const record = (method: string, params: unknown) =>
    state.calls.push({ method, params: (params ?? {}) as Json });
  const providerError = (code: string, message: string) =>
    Object.assign(new Error(message), { code });

  const priceLine = (priceId: string, quantity = 1): FakeLine => {
    const price = state.prices.get(priceId);
    if (!price) throw new Error(`Unknown fake price ${priceId}`);
    return {
      amount: price.unit_amount * quantity,
      taxCode: state.products.get(price.product)?.tax_code,
      inclusive: price.tax_behavior === "inclusive",
    };
  };
  const dataLine = (item: Json): FakeLine => {
    const data = item.price_data as Json;
    const productData = data.product_data as Json | undefined;
    const product =
      typeof data.product === "string"
        ? state.products.get(data.product)
        : undefined;
    return {
      amount: Number(data.unit_amount) * Number(item.quantity ?? 1),
      taxCode:
        (productData?.tax_code as string | undefined) ?? product?.tax_code,
      inclusive: data.tax_behavior === "inclusive",
    };
  };
  const itemLine = (item: Json): FakeLine =>
    typeof item.price === "string"
      ? priceLine(item.price, Number(item.quantity ?? 1))
      : dataLine(item);
  const discounted = (lines: FakeLine[], discounts: unknown): FakeLine[] => {
    const coupon = (discounts as { coupon?: string }[] | undefined)?.[0]
      ?.coupon;
    const amountOff = coupon ? (state.coupons.get(coupon)?.amount_off ?? 0) : 0;
    if (!amountOff || !lines[0]) return lines;
    return [
      { ...lines[0], amount: lines[0].amount - amountOff },
      ...lines.slice(1),
    ];
  };

  const newIntent = (params: Json): FakeIntent => {
    const id = next("pi");
    const intent: FakeIntent = {
      id,
      amount: Number(params.amount),
      amount_received: 0,
      currency: String(params.currency),
      status: "requires_payment_method",
      client_secret: `${id}_secret_test`,
      customer: params.customer as string | undefined,
      capture_method:
        params.capture_method === "manual" ? "manual" : "automatic",
      metadata: (params.metadata as Record<string, string>) ?? {},
      application_fee_amount: params.application_fee_amount as
        number | undefined,
      transfer_data: params.transfer_data as Json | undefined,
      on_behalf_of: params.on_behalf_of as string | undefined,
      latest_charge: null,
    };
    state.intents.set(id, intent);
    if (params.setup_future_usage) {
      intent.metadata = {
        ...intent.metadata,
        fakeSetupFutureUsage: String(params.setup_future_usage),
      };
    }
    if (params.confirm && params.off_session) {
      // A charge of a saved card with nobody present.
      const card = (state.savedCards.get(String(params.customer)) ?? []).find(
        (candidate) => candidate.id === params.payment_method,
      );
      (intent as FakeIntent & { payment_method?: string }).payment_method =
        String(params.payment_method);
      if (!card || card.outcome === "declined") {
        intent.last_payment_error = { code: "card_declined" };
        throw Object.assign(new Error("Your card was declined."), {
          code: "card_declined",
          type: "StripeCardError",
          payment_intent: { id: intent.id, status: intent.status },
        });
      }
      if (card.outcome === "requires_action") {
        intent.status = "requires_action";
        throw Object.assign(new Error("Authentication is required."), {
          code: "authentication_required",
          type: "StripeCardError",
          payment_intent: { id: intent.id, status: intent.status },
        });
      }
      intent.status = "succeeded";
      intent.amount_received = intent.amount;
      intent.latest_charge = `ch_${intent.id}`;
    }
    return intent;
  };
  const chargeFor = (intent: FakeIntent) => ({
    id: `ch_${intent.id}`,
    status: "succeeded",
    amount: intent.amount_received,
    currency: intent.currency,
    livemode: false,
    application_fee: null,
    application_fee_amount: intent.application_fee_amount ?? 0,
    transfer: `tr_${intent.id}`,
    balance_transaction: {
      id: `txn_${intent.id}`,
      fee: 0,
      net: intent.amount_received,
      available_on: 1_800_000_000,
    },
  });

  const client = {
    accounts: {
      retrieve: async () => ({
        charges_enabled: true,
        capabilities: { card_payments: "active", transfers: "active" },
      }),
    },
    customers: {
      search: async () => ({ data: [] }),
      create: async (params: Json, options?: { idempotencyKey?: string }) =>
        once(options?.idempotencyKey, () => {
          const customer = { id: next("cus") };
          state.customers.set(customer.id, customer);
          record("customers.create", params);
          return customer;
        }),
      retrieve: async (id: string) =>
        state.customers.get(id) ?? { id, deleted: true },
      update: async (id: string, params: Json) => {
        record("customers.update", params);
        const address = params.address as FakeAddress | undefined;
        if (address?.postal_code === "00000") {
          throw providerError(
            "customer_tax_location_invalid",
            "The customer location is not valid.",
          );
        }
        const customer = state.customers.get(id) ?? { id };
        const updated = { ...customer, address };
        state.customers.set(id, updated);
        return updated;
      },
    },
    customerSessions: {
      create: async () => ({ client_secret: "cuss_secret_test" }),
    },
    prices: {
      retrieve: async (id: string) => {
        const price = state.prices.get(id);
        if (!price) throw new Error(`Unknown fake price ${id}`);
        return {
          id,
          unit_amount: price.unit_amount,
          tax_behavior: price.tax_behavior ?? "unspecified",
          product: state.products.get(price.product),
        };
      },
    },
    products: {
      retrieve: async (id: string) => state.products.get(id),
      update: async (id: string, params: Json) => {
        const product = state.products.get(id)!;
        product.tax_code = params.tax_code as string;
        return product;
      },
      search: async (params: { query: string }) => ({
        data: [...state.products.values()].filter((product) =>
          Object.entries(product.metadata).some(([key, value]) =>
            params.query.includes(`'${key}']:'${String(value)}'`),
          ),
        ),
      }),
      create: async (params: Json, options?: { idempotencyKey?: string }) =>
        once(options?.idempotencyKey, () => {
          const product = {
            id: next("prod"),
            tax_code: params.tax_code as string | undefined,
            metadata: (params.metadata as Json) ?? {},
          };
          state.products.set(product.id, product);
          return product;
        }),
    },
    coupons: {
      create: async (params: Json) => {
        const id = next("coupon");
        state.coupons.set(id, { amount_off: Number(params.amount_off) });
        record("coupons.create", params);
        return { id };
      },
    },
    tax: {
      calculations: {
        create: async (params: Json) => {
          record("tax.calculations.create", params);
          const address = state.customers.get(String(params.customer))?.address;
          if (!address?.country || !address.postal_code) {
            throw providerError(
              "customer_tax_location_invalid",
              "The customer has no tax location.",
            );
          }
          const lines = (params.line_items as Json[]).map((line) => ({
            amount: Number(line.amount),
            taxCode: line.tax_code as string | undefined,
            inclusive: line.tax_behavior === "inclusive",
          }));
          const tax = fakeTax(lines, address);
          const calculation = {
            id: next("taxcalc"),
            amount_total: tax.total,
            tax_amount_exclusive: tax.taxExclusive,
          };
          state.calculations.set(calculation.id, calculation);
          return calculation;
        },
      },
      transactions: {
        createFromCalculation: async (
          params: Json,
          options?: { idempotencyKey?: string },
        ) =>
          once(options?.idempotencyKey, () => {
            const transaction = { id: next("tax"), ...params };
            state.taxTransactions.push(transaction);
            return transaction;
          }),
        createReversal: async (
          params: Json,
          options?: { idempotencyKey?: string },
        ) =>
          once(options?.idempotencyKey, () => {
            const reversal = { id: next("taxrev"), ...params };
            state.taxReversals.push(reversal);
            return reversal;
          }),
      },
    },
    paymentIntents: {
      create: async (params: Json, options?: { idempotencyKey?: string }) =>
        once(options?.idempotencyKey, () => {
          record("paymentIntents.create", params);
          return newIntent(params);
        }),
      retrieve: async (id: string, params?: { expand?: string[] }) => {
        const intent = state.intents.get(id);
        if (!intent) throw new Error(`Unknown fake intent ${id}`);
        const expanded = params?.expand?.some((path) =>
          path.startsWith("latest_charge"),
        );
        return {
          ...intent,
          latest_charge:
            intent.status === "succeeded"
              ? expanded
                ? {
                    ...chargeFor(intent),
                    transfer: {
                      id: `tr_${intent.id}`,
                      destination_payment: `py_${intent.id}`,
                    },
                  }
                : `ch_${intent.id}`
              : null,
        };
      },
      cancel: async (id: string) => {
        const intent = state.intents.get(id)!;
        if (intent.metadata.fakeInvoice) {
          throw new Error("An invoice payment cannot be cancelled directly.");
        }
        if (intent.status === "succeeded" || intent.status === "processing") {
          throw new Error("This payment can no longer be cancelled.");
        }
        intent.status = "canceled";
        record("paymentIntents.cancel", { id });
        return intent;
      },
      capture: async (id: string) => {
        const intent = state.intents.get(id)!;
        if (intent.status === "succeeded") return intent;
        if (intent.status !== "requires_capture") {
          throw new Error("This payment is not authorised.");
        }
        intent.status = "succeeded";
        intent.amount_received = intent.amount;
        record("paymentIntents.capture", { id });
        return intent;
      },
    },
    paymentMethods: {
      list: async (params: Json) => ({
        data: (state.savedCards.get(String(params.customer)) ?? []).map(
          (card) => ({ id: card.id, type: "card" }),
        ),
      }),
    },
    refunds: {
      list: async (params: Json) => ({
        data: state.refunds.filter(
          (refund) => refund.payment_intent === params.payment_intent,
        ),
      }),
      /** Succeeds at once unless `refundStatus` says otherwise. */
      create: async (params: Json, options?: { idempotencyKey?: string }) =>
        once(options?.idempotencyKey, () => {
          record("refunds.create", params);
          const refund = {
            id: next("re"),
            object: "refund",
            amount: Number(params.amount),
            currency: "usd",
            payment_intent: params.payment_intent,
            status: state.refundStatus,
            metadata: params.metadata ?? {},
          };
          state.refunds.push(refund);
          return refund;
        }),
    },
    charges: {
      retrieve: async (id: string) => {
        const intentId = id.replace(/^(ch|py)_/, "");
        const intent = state.intents.get(intentId);
        if (!intent) throw new Error(`Unknown fake charge ${id}`);
        return chargeFor(intent);
      },
    },
    transfers: {
      retrieve: async (id: string) => ({
        id,
        destination_payment: id.replace(/^tr_/, "py_"),
      }),
      createReversal: async (
        id: string,
        params: Json,
        options?: { idempotencyKey?: string },
      ) =>
        once(options?.idempotencyKey, () => {
          const reversal = { id: next("trr"), transfer: id, ...params };
          state.transferReversals.push(reversal);
          return reversal;
        }),
    },
    invoicePayments: { list: async () => ({ data: [] }) },
    invoices: { retrieve: async (id: string) => ({ id }) },
    subscriptionSchedules: {
      create: async (params: Json, options?: { idempotencyKey?: string }) =>
        once(options?.idempotencyKey, () => {
          record("subscriptionSchedules.create", params);
          return {
            id: next("sub_sched"),
            phases: [{ start_date: 1_800_000_000, items: [] }],
          };
        }),
      update: async (id: string, params: Json) => {
        record("subscriptionSchedules.update", params);
        return { id };
      },
    },
    subscriptions: {
      create: async (params: Json, options?: { idempotencyKey?: string }) =>
        once(options?.idempotencyKey, () => {
          record("subscriptions.create", params);
          const id = next("sub");
          const customerId = String(params.customer);
          const taxOn = (params.automatic_tax as Json | undefined)?.enabled;
          const address = state.customers.get(customerId)?.address;
          if (taxOn && (!address?.country || !address.postal_code)) {
            throw providerError(
              "customer_tax_location_invalid",
              "The customer has no tax location.",
            );
          }
          const lines = discounted(
            [
              ...(params.items as Json[]).map(itemLine),
              ...((params.add_invoice_items as Json[] | undefined) ?? []).map(
                dataLine,
              ),
            ],
            params.discounts,
          );
          const tax = fakeTax(lines, taxOn ? address : undefined);
          const trial = Boolean(params.trial_period_days);
          const intent = trial
            ? undefined
            : newIntent({
                amount: tax.total,
                currency: "usd",
                customer: customerId,
                metadata: { fakeInvoice: `in_${id}` },
              });
          const subscription = {
            id,
            status: trial ? "trialing" : "incomplete",
            customer: customerId,
            metadata: params.metadata,
            default_payment_method: null,
            items: { data: params.items },
            latest_invoice: {
              id: `in_${id}`,
              amount_due: trial ? 0 : tax.total,
              total_tax: tax.taxExclusive,
              confirmation_secret: intent
                ? { client_secret: intent.client_secret }
                : null,
            },
            pending_setup_intent: trial
              ? {
                  id: `seti_${id}`,
                  client_secret: `seti_${id}_secret_test`,
                  status: "requires_payment_method",
                }
              : null,
            fakeIntentId: intent?.id,
          };
          state.subscriptions.set(id, subscription);
          return subscription;
        }),
      retrieve: async (id: string) => {
        const subscription = state.subscriptions.get(id);
        if (!subscription) throw new Error(`Unknown fake subscription ${id}`);
        return subscription;
      },
      cancel: async (id: string) => {
        const subscription = state.subscriptions.get(id)!;
        subscription.status = "canceled";
        const intentId = subscription.fakeIntentId as string | undefined;
        const intent = intentId ? state.intents.get(intentId) : undefined;
        if (intent && intent.status !== "succeeded") intent.status = "canceled";
        record("subscriptions.cancel", { id });
        return subscription;
      },
    },
    checkout: {
      sessions: {
        create: async (params: Json, options?: { idempotencyKey?: string }) =>
          once(options?.idempotencyKey, () => {
            record("checkout.sessions.create", params);
            const id = next("cs");
            const taxOn = (params.automatic_tax as Json | undefined)?.enabled;
            const lines = discounted(
              (params.line_items as Json[]).map(itemLine),
              params.discounts,
            );
            const tax = fakeTax(
              lines,
              taxOn ? state.hostedBillingAddress : undefined,
            );
            const session = {
              id,
              url: `https://checkout.invalid/${id}`,
              status: "open",
              payment_status: "unpaid",
              mode: params.mode,
              expires_at: Number(params.expires_at),
              amount_total: tax.total,
              total_details: { amount_tax: tax.taxExclusive },
              payment_intent: null,
              metadata: params.metadata,
            };
            state.sessions.set(id, session);
            return session;
          }),
        retrieve: async (id: string) => {
          const session = state.sessions.get(id);
          if (!session) throw new Error(`Unknown fake session ${id}`);
          return session;
        },
        expire: async (id: string) => {
          const session = state.sessions.get(id)!;
          session.status = "expired";
          record("checkout.sessions.expire", { id });
          return session;
        },
      },
    },
  };

  return {
    client,
    state,
    callsTo: (method: string) =>
      state.calls.filter((call) => call.method === method),
    /** The buyer confirms the sheet: the payment succeeds or is authorised. */
    confirmInSheet(intentId: string) {
      const intent = state.intents.get(intentId);
      if (!intent) throw new Error(`Unknown fake intent ${intentId}`);
      if (intent.capture_method === "manual") {
        intent.status = "requires_capture";
      } else {
        intent.status = "succeeded";
        intent.amount_received = intent.amount;
      }
      for (const subscription of state.subscriptions.values()) {
        if (subscription.fakeIntentId === intentId) {
          subscription.status = "active";
          subscription.default_payment_method = "pm_test";
        }
      }
      return this.intentEvent(intentId);
    },
    /** A card is declined inside the sheet; the payment stays confirmable. */
    declineInSheet(intentId: string) {
      const intent = state.intents.get(intentId)!;
      intent.last_payment_error = { code: "card_declined" };
      return this.intentEvent(intentId);
    },
    /** The `data.object` a payment webhook would carry. */
    intentEvent(intentId: string): Record<string, unknown> {
      const intent = state.intents.get(intentId)!;
      return JSON.parse(
        JSON.stringify({
          ...intent,
          latest_charge:
            intent.status === "succeeded" ? `ch_${intent.id}` : null,
        }),
      ) as Record<string, unknown>;
    },
    setPrice(
      id: string,
      price: { unit_amount: number; product: string; tax_behavior?: string },
      taxCode?: string,
    ) {
      state.prices.set(id, price);
      if (!state.products.has(price.product)) {
        state.products.set(price.product, {
          id: price.product,
          tax_code: taxCode,
          metadata: {},
        });
      }
    },
  };
}

export type FakeStripe = ReturnType<typeof createFakeStripe>;
