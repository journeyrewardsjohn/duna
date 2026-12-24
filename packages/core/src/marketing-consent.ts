/**
 * The exact sentence a person is shown when they agree to optional messages.
 * The sentence is what a consent record keeps, so every screen and the server
 * read it here. Each channel has its own box, unticked, and nothing else a
 * person agrees to includes it.
 */
export const MARKETING_SCOPES = [
  "marketing-email",
  "marketing-sms",
  "marketing-push",
] as const;
export type MarketingScope = (typeof MARKETING_SCOPES)[number];

export const MARKETING_SENTENCES: Record<MarketingScope, string> = {
  "marketing-email":
    "Duna may send optional email updates about nearby play, programs, product news, and offers. You can turn these emails off at any time.",
  "marketing-sms":
    "Duna may send optional text messages about nearby play, programs, product news, and offers. Message and data rates may apply. Reply STOP to opt out.",
  "marketing-push":
    "Duna may send optional device notifications about nearby play, programs, product news, and offers. You can disable these notifications at any time.",
};
