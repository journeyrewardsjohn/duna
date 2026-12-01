import { sheetAmountMatchesQuote, type PaymentCharge } from "@duna/core";
import {
  AddressCollectionMode,
  CollectionMode,
  LinkDisplay,
  handleURLCallback,
  initPaymentSheet,
  initStripe,
  presentPaymentSheet,
  retrievePaymentIntent,
} from "@stripe/stripe-react-native";
import { Platform } from "react-native";

export interface NativePaymentSheet {
  readonly publishableKey: string;
  /** Absent only when a free trial starts: nothing is charged now. */
  readonly paymentIntentId?: string;
  readonly paymentIntentClientSecret?: string;
  /** A free trial: the sheet saves a payment method and takes nothing. */
  readonly setupIntentClientSecret?: string;
  readonly customerId: string;
  readonly customerSessionClientSecret: string;
}

/** The sheet would take something other than the quote the buyer saw. */
export class PaymentQuoteMismatchError extends Error {
  constructor() {
    super(
      "The payment total changed before you confirmed. Nothing was charged; please start again.",
    );
    this.name = "PaymentQuoteMismatchError";
  }
}

/**
 * Hands a return from a bank's 3-D Secure page back to the open sheet.
 * True when the link was the payment sheet's and needs no other handling.
 */
export async function handlePaymentReturnUrl(url: string): Promise<boolean> {
  if (Platform.OS === "web" || !url.startsWith("duna://stripe-redirect")) {
    return false;
  }
  await handleURLCallback(url).catch(() => false);
  return true;
}

function applePayItems(quote: PaymentCharge | undefined, label: string) {
  if (!quote?.recurring) return undefined;
  const amount = (quote.totalMinor / 100).toFixed(2);
  const recurring = quote.recurring;
  return [
    recurring.interval === "week"
      ? {
          paymentType: "Recurring" as const,
          intervalUnit: "day" as const,
          intervalCount: 7 * recurring.intervalCount,
          label,
          amount,
        }
      : {
          paymentType: "Recurring" as const,
          intervalUnit: recurring.interval,
          intervalCount: recurring.intervalCount,
          label,
          amount,
        },
  ];
}

const PAYMENT_SHEET_PREPARATION_TIMEOUT_MS = 15_000;

async function preparePaymentSheetWithTimeout(
  paymentSheet: NativePaymentSheet,
  customerName?: string,
  customerEmail?: string,
  quote?: PaymentCharge,
) {
  let timeout: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      (async () => {
        await initStripe({
          merchantIdentifier: "merchant.com.duna.player",
          publishableKey: paymentSheet.publishableKey,
          urlScheme: "duna",
        });
        if (quote && paymentSheet.paymentIntentClientSecret) {
          // The amount the processor will take must be the quote the buyer
          // was shown, to the cent, before the sheet may open.
          const current = await retrievePaymentIntent(
            paymentSheet.paymentIntentClientSecret,
          );
          if (
            current.error ||
            !current.paymentIntent ||
            !sheetAmountMatchesQuote({
              quote,
              sheet: {
                amountMinor: current.paymentIntent.amount,
                currency: current.paymentIntent.currency,
              },
            })
          ) {
            throw new PaymentQuoteMismatchError();
          }
        }
        return initPaymentSheet({
          applePay: {
            merchantCountryCode: "US",
            cartItems: applePayItems(
              quote,
              quote?.lines[0]?.label ?? "Duna",
            ),
          },
          merchantDisplayName: "Duna",
          // Exactly one: a payment, or (a free trial) saving a method.
          ...(paymentSheet.paymentIntentClientSecret
            ? {
                paymentIntentClientSecret:
                  paymentSheet.paymentIntentClientSecret,
              }
            : { setupIntentClientSecret: paymentSheet.setupIntentClientSecret! }),
          customerId: paymentSheet.customerId,
          customerSessionClientSecret: paymentSheet.customerSessionClientSecret,
          returnURL: "duna://stripe-redirect",
          link: { display: LinkDisplay.AUTOMATIC },
          allowsDelayedPaymentMethods: false,
          allowsRemovalOfLastSavedPaymentMethod: true,
          style: "alwaysLight",
          defaultBillingDetails: {
            name: customerName,
            email: customerEmail,
          },
          billingDetailsCollectionConfiguration: {
            name: CollectionMode.AUTOMATIC,
            email: CollectionMode.AUTOMATIC,
            address: AddressCollectionMode.AUTOMATIC,
            attachDefaultsToPaymentMethod: true,
          },
          appearance: {
            colors: {
              primary: "#3D6672",
              background: "#F6F5F1",
              componentBackground: "#FFFFFF",
              componentBorder: "#D7DEE8",
              componentDivider: "#E4E7EA",
              componentText: "#1B1B19",
              primaryText: "#1b1b19",
              secondaryText: "#766f61",
              placeholderText: "#777166",
              icon: "#1B1B19",
              error: "#B42318",
            },
            shapes: { borderRadius: 16, borderWidth: 1 },
            primaryButton: {
              colors: {
                background: "#3D6672",
                border: "#3D6672",
                text: "#FFFFFF",
              },
              shapes: { borderRadius: 16, borderWidth: 0, height: 56 },
            },
          },
        });
      })(),
      new Promise<never>((_, reject) => {
        timeout = setTimeout(
          () =>
            reject(
              new Error(
                "Duna could not prepare the secure payment sheet. You were not charged; please try again.",
              ),
            ),
          PAYMENT_SHEET_PREPARATION_TIMEOUT_MS,
        );
      }),
    ]);
  } finally {
    if (timeout) clearTimeout(timeout);
  }
}

export async function presentNativePayment(input: {
  readonly paymentSheet: NativePaymentSheet;
  readonly customerName?: string;
  readonly customerEmail?: string;
  /** The server's quote the buyer was shown; the sheet must match it. */
  readonly quote?: PaymentCharge;
}): Promise<"completed" | "cancelled"> {
  if (Platform.OS === "web") {
    throw new Error(
      "Native event payments require the Duna iOS or Android app.",
    );
  }

  if (
    !input.paymentSheet.paymentIntentClientSecret &&
    !input.paymentSheet.setupIntentClientSecret
  ) {
    throw new Error("Payment is not available right now. Nothing was charged.");
  }
  const initialized = await preparePaymentSheetWithTimeout(
    input.paymentSheet,
    input.customerName,
    input.customerEmail,
    input.quote,
  );
  if (initialized.error) throw new Error(initialized.error.message);

  if (Platform.OS === "ios") {
    await new Promise<void>((resolve) => setTimeout(resolve, 400));
  }

  const presented = await presentPaymentSheet();
  if (presented.error) throw new Error(presented.error.message);
  return presented.didCancel ? "cancelled" : "completed";
}

export const presentNativeEventPayment = presentNativePayment;
