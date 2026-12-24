# Duna legal center

Status: the owner asked for the full set on 24 December 2026. Version `2027-01-01`, effective 1 January 2027. **Not reviewed by an attorney**; section (c) lists the questions for one.

- **Text:** `apps/web/content/legal/*.md`, ordered by `index.json`.
- **Titles, versions and addresses for the rest of the code:** `packages/core/src/legal-documents.ts` (`@duna/core/legal-documents`). Record an acceptance with the slug and version from this list, never with a copied string.
- **Addresses:** the legal center is `/legal`. Each document has its own address at the root (`/terms`, `/privacy`, `/eula`, `/ccpa`, `/cookies`, `/marketing` and so on), with a Markdown companion at the same address plus `.md`. `/legal/<slug>` and `/refunds` redirect.
- **Entity:** Duna, LLC, a North Carolina limited liability company, 9830 Windygap Rd, Charlotte, NC 28278. Notices go to legal@duna.coach. No phone number is published.

To change a document, edit its Markdown, then change `version`, `effectiveDate` and `lastUpdated` in its front matter, in `index.json` and in the shared list. The tests in `apps/web/components/legal` fail when they disagree, when a placeholder is left, or when a link leads nowhere.

## (a) Before and after the documents take effect

| Item                    | State                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| ----------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Disputes                | Owner decision, 24 December 2026: individual arbitration (AAA), no class actions, 30-day opt-out, small claims allowed (terms section 20, hq-terms section 20.2). Anything not arbitrated goes to the North Carolina courts. The owner decided not to register the clause with the AAA in advance; the AAA may review it, and charge for that, when a first case is filed. Someone has to record opt-out emails sent to legal@duna.coach                                                                                                                                                                                                                                                                                                                                       |
| Recorded acceptance     | A new account made from the website sign-up page or the Player app saves the agreement in `legal_acceptances` (`packages/api/src/legal-acceptance.ts`): the terms version, addresses, time, IP address and browser. Not recorded: players from before this, older versions of the app, accounts created from the sign-in screen, and an email confirmed more than 30 minutes after sign-up started. The owner chose (2026-12-24) a one-time screen for them at their next visit: every `/app` page except Settings and scoring, and the Player app as it opens (`player.legal.terms`, `acceptTerms`). Answers on the web screen are stored with the surface `web-settings`, the closest one the table allows. Not asked: HQ and the Pro app, and checkout pages outside `/app` |
| Player service fee      | The rate, and whether a Duna Premium plan waives it, is not decided (owner, 24 December 2026). The documents name no rate or waiver. The checkout code, `/pricing` and its Markdown still use the current rate and waive it for Duna Premium                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| Copyright agent         | `/copyright` names legal@duna.coach and the mailing address. The safe harbor also needs the agent registered with the Copyright Office, and that form asks for a phone number                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| Stripe platform account | Its legal entity must be the entity in the documents (duna-pay section 1)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| Under 13                | `recordOwnBirthDate` (`packages/api/src/identity.ts`) lets a person under 13 finish their own sign-up. The documents say a Guardian must do it, so this has to be closed                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| Duna Premium            | The yearly renewal reminder and the price-change notice are not built. Both are needed before the first yearly renewal in California and New York                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| Marketing email         | Campaign emails do not yet carry a postal address and an unsubscribe link (CAN-SPAM)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| Marketing consent       | Built: email, text and WhatsApp marketing needs a recorded yes on the server (`services/marketing/campaigns.ts`)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| Existing users          | Telling them about the new terms is a message the owner has to approve                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |

## (b) Owner decisions, with the default drafted

| #   | Decision                                                  | Default in the drafts                                                                                                                                                                                                                        | Where                                                        |
| --- | --------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------ |
| O1  | Service Fee on refunds                                    | Returned when the club cancels or does not deliver, or on Duna error; kept when the player cancels within policy; disclosed at checkout                                                                                                      | fees-and-premium §2.6, booking-and-refunds §2, duna-pay §9.4 |
| O2  | Processing cost on refunds                                | Borne by the organization (Duna by its own errors)                                                                                                                                                                                           | duna-pay §9.4                                                |
| O3  | Program, camp, league release                             | Pro-rata per session after it ends; weekly portions with no schedule; optional 25% start tranche for organizations with 90 days' history, refund rate < 5%, dispute rate < 0.75%                                                             | duna-pay §6.2–6.3; spec Note B                               |
| O4  | Multi-day events                                          | Released at the end of the last day for events ≤ 7 days; longer events treated as programs                                                                                                                                                   | duna-pay §6.2; spec Note A                                   |
| O5  | Credit-pack release                                       | On settlement + 3 business days, with a 20% Unredeemed Credit Reserve; redemption-based for the first 90 days                                                                                                                                | duna-pay §7.4; spec Note D                                   |
| O6  | Rolling reserve                                           | 10% for 90 days when triggered; max 180 days; reviewed every 30 days                                                                                                                                                                         | duna-pay §7.3                                                |
| O7  | First-payout delay                                        | 7 days after first payment                                                                                                                                                                                                                   | duna-pay §7.1                                                |
| O8  | Default payout schedule                                   | Daily (needed for the 3-business-day promise)                                                                                                                                                                                                | duna-pay §8                                                  |
| O9  | Goods                                                     | Ship or pick-up time stated; 30 days if not; buyer may cancel after that; returns per club policy with defective/not-described floor                                                                                                         | booking-and-refunds §2.5, §3                                 |
| O10 | Refund floor for clubs                                    | Full refund incl. Service Fee when club cancels, does not deliver or makes a material change (60+ minutes, venue, format, named coach); under-filled sessions refunded; policy shown before purchase; refunds started within 5 business days | booking-and-refunds §2                                       |
| O11 | Partly used credit packs                                  | Refund at least unused credits at the per-credit price paid                                                                                                                                                                                  | fees-and-premium §4.6                                        |
| O12 | Closure holds                                             | 60 days for players to claim credit refunds; remainder released 120 days after last sale                                                                                                                                                     | duna-pay §17                                                 |
| O13 | Dispute evidence deadline                                 | 7 days                                                                                                                                                                                                                                       | duna-pay §10.2                                               |
| O14 | Premium refunds                                           | No refund for unused period; pro-rata if a main feature is removed; NY 14-day rule on unagreed price increases                                                                                                                               | fees-and-premium §3.7, §3.10                                 |
| O15 | Premium on iOS                                            | Offer by in-app purchase alongside US web link (see fees-and-premium note)                                                                                                                                                                   | fees-and-premium §3.11 note                                  |
| O16 | Juniors' video removal on Guardian request                | Within 7 days                                                                                                                                                                                                                                | guardians-and-youth §6.3                                     |
| O17 | Health retention and minors (from the health brief E1–E7) | 24 months adults, 12 months teens; teen metric set; 90-day teen shares; no teen peer shares; Guardians do not see teen values by default; under-13 blocked                                                                                   | consumer-health-privacy                                      |
| O18 | Children's inactivity deletion                            | Ask after 24 months, delete 30 days later if no answer                                                                                                                                                                                       | childrens-privacy §8                                         |
| O19 | COPPA consent method                                      | Card verification through Stripe (16 CFR 312.5(b)(2)(ii))                                                                                                                                                                                    | childrens-privacy §6                                         |
| O20 | Staff minimum age                                         | 18                                                                                                                                                                                                                                           | hq-terms §3.4                                                |
| O21 | Domain ownership for club sites                           | Registered in the club's name or transferred on request                                                                                                                                                                                      | hq-terms §10.3                                               |
| O22 | Processing-cost rates as published rates                  | 3% + $0.35 online; 2.8% + $0.15 in person; ACH 1% capped at $6 (from `packages/pricing/src/index.ts:224-260`)                                                                                                                                | duna-pay §4.2                                                |
| O23 | Invitation text wording and limits (INVITE-SMS)           | The exact copy in section (i); 20 texts per sender and 3 per number per 24 hours; juniors never texted                                                                                                                                       | section (i)                                                  |

## (c) Questions for counsel

1. **Arbitration:** the owner chose arbitration with a class waiver and an opt-out. Are terms section 20 and hq-terms section 20.2 enforceable as written, including for California consumers, and is notice at sign-up clear enough?
2. **Minors and arbitration:** given the split (e.g. Pennsylvania 2025 trampoline-park cases), should Juniors' personal-injury claims be carved out as drafted?
3. **Limited payment collection agent:** does the "limited agent" language, with destination charges where Duna is the platform of record until `on_behalf_of` applies, avoid state money-transmitter licensing?
4. **Merchant of record:** charges settle on the platform when an organization's card-payments capability is not active (`payments.ts:52-63`). Should Duna block sales until it is active?
5. **Marketplace facilitator:** in which states is Duna the facilitator for goods, admissions and taxable services? The code sets tax liability to the platform (`packages/api/src/tax-policy.ts:78-83`).
6. **All-in pricing:** under California SB 478 (and MN, MA, CO, OR, CT, VA), must the Service Fee be included in every displayed price, and can a fee included in the price be non-refundable on player cancellation?
7. **FTC fees rule:** are tournament entries or event tickets "live-event tickets" under 16 CFR 464?
8. **Auto-renewal:** do the Premium and organization membership flows meet ROSCA, the California ARL (AB 2863) and NY GBL 527-a, including annual reminders and price-change notice timing?
9. **Apple:** can Duna Premium be sold only on the web and unlocked in the iOS app, or must in-app purchase be offered (Guideline 3.1.1, 3.1.3(b))?
10. **Credits:** are dollar-denominated club credits "gift certificates" under the CARD Act and California Civ. Code 1749.5? Is the no-expiry rule for paid packs sufficient? Who holds escheat duties if a club closes?
11. **Prediction games:** free credits with no cash value and no prizes: any gambling or sweepstakes issue, and should they be age-gated?
12. **Reserves:** do the reserve triggers and notice terms satisfy Stripe's requirement that a platform's terms "clearly explain" its reserve policy?
13. **Health (brief Q1):** is a coach or club grant "integral" to the service under COPPA §312.5(a)(2)?
14. **Health (brief Q2):** is card verification acceptable verifiable parental consent for Health?
15. **Health (brief Q3):** for a WA, NV or CT minor, who gives consumer-health consent: the teen, the Guardian or both?
16. **Health (brief Q4):** is enabling Health for minors a Texas SB 2420 "significant change"?
17. **Health (brief Q5):** is Duna a Connecticut controller in scope with no volume threshold because it processes health data?
18. **Health (brief Q6):** do Colorado's and New York's minors' rules apply at Duna's size?
19. **Health (brief Q7):** is a club Duna's processor or an independent controller when it views Health data under a grant (and, generally, the roles in the HQ data processing addendum)?
20. **Health (brief Q8):** is a separate consumer health data privacy policy required now, given Washington users?
21. **Health (brief Q9):** are Readiness or Strain scores shared with coaches "profiling" with similarly significant effects?
22. **Health (brief Q10):** which state breach laws add duties beyond the FTC Health Breach Notification Rule?
23. **Parent-signed waivers:** should Duna require state-specific waiver templates for minors, given that FL and NJ do not enforce parent pre-injury releases for commercial activities?
24. **Guardian indemnity:** is the Guardian indemnity in terms §18 enforceable?
25. **SMS:** does the messaging consent language meet TCPA and the FCC's 2026 revocation order (category-specific STOP), and CTIA requirements?
    25a. **Invitation texts (INVITE-SMS):** a player asks Duna to text one invitation to a contact they picked (section (i)). The recipient has not opted in to Duna. Is a single, person-initiated, transactional text with the inviter named, Duna identified and STOP offered permitted under the TCPA (no autodialer, but a platform-sent text) and CTIA guidance, and will carriers accept it for the 10DLC / toll-free campaign the provider must register?
26. **Retention periods:** confirm 7 years for financial records and 6 years for consents and safeguarding reports.
27. **State privacy notices:** is the single US-wide rights section enough, or are state-specific sections required?

## (d) Engineering gap list of 27 November 2026

Kept as a record of the drafts. Much of it has shipped since, and the published text was rewritten to match the code on 24 December 2026. What is still open for the published text is in section (a).

Ordered by importance. "Blocking" means the draft must not take effect until it ships or the draft is changed.

| #   | Gap                                                                                                                                                                                       | Code today                                                                                                                                                                    | Blocking                                                 |
| --- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------- |
| G1  | No acceptance of consumer terms or privacy policy is recorded at player sign-up; sign-up shows no terms link                                                                              | `apps/web/app/sign-up/page.tsx`, `components/branded-auth-entry.tsx`; `legal_acceptances` only written for `hq-terms` (`packages/api/src/organization-onboarding.ts:162-185`) | Closed for new accounts: see "Recorded acceptance" above |
| G2  | `legal_acceptances.document_key` CHECK allows only four keys; new documents (duna-pay, guardians-and-youth, fees-and-premium) cannot be recorded                                          | `packages/db/drizzle/0038_dashing_paper_doll.sql:13`                                                                                                                          | Yes                                                      |
| G3  | Release is tied to event start minus refund window, not delivery (end time); no session-based release for programs                                                                        | `packages/api/src/money-service.ts:313-350`; `schema.ts:9370-9420`                                                                                                            | Yes (payout-policy P1, P2)                               |
| G4  | Disputes: no transfer reversal, fee handling, ledger journal or evidence; HQ lists disputes from the connected account, where destination-charge disputes do not appear                   | `money-service.ts:1863-1941`; `payments.ts:2099, 2267-2277`                                                                                                                   | Yes (P3)                                                 |
| G5  | No negative-balance recovery, set-off, reserves, first-payout delay, or closure handling                                                                                                  | none                                                                                                                                                                          | Yes (P4, P8, P10, P11)                                   |
| G6  | Service Fee refunded on every refund; player event cancellation refunds full total; processing estimate returned on refunds                                                               | `catalog-service.ts:8335-8342`; `player-bookings.ts:116-157`                                                                                                                  | Yes if O1/O2 kept (P5)                                   |
| G7  | Player court-booking cancellation never refunds automatically                                                                                                                             | `player-bookings.ts:306-351`                                                                                                                                                  | Yes (P6)                                                 |
| G8  | Under-13 self-sign-up is possible; no birth date before account creation; no COPPA verifiable consent method; dependant consent is self-attested                                          | `packages/api/src/identity.ts:328-513`                                                                                                                                        | Yes                                                      |
| G9  | Health: adult-only today (good), but no time-based retention (24/12 months, 12-month inactivity), no teen flow, no US storefront check                                                    | `packages/api/src/health-service.ts`; `auth.ts:75`; health brief D1–D13                                                                                                       | Retention: yes. Teen flow: drafts say "when available"   |
| G10 | Account deletion skips new messaging tables, attachments, push devices, channel bindings, Ask Duna conversations, `playerPublicProfiles`, `playerMediaWorkflows`; `people` row tombstoned | `packages/api/src/account-deletion.ts:381-626`                                                                                                                                | Yes (privacy §8)                                         |
| G11 | All-in price display including the Service Fee (California etc.)                                                                                                                          | `payments.ts:1181-1205` shows a separate line                                                                                                                                 | Yes for CA users (counsel Q6)                            |
| G12 | Duna Premium: no annual renewal reminder, no price-change notice, no free-trial reminders; Customer Portal disables cancel (in-app cancel exists)                                         | `packages/api/src/membership.ts:551-593`; `payments.ts:1452-1486`                                                                                                             | Yes for CA/NY                                            |
| G13 | Premium not offered by in-app purchase in iOS                                                                                                                                             | no StoreKit code in `apps/player`                                                                                                                                             | Apple review risk                                        |
| G14 | Daily payout schedule hidden in HQ; no 3-business-day monitor                                                                                                                             | `apps/hq/components/money-workspace.tsx:419-423`                                                                                                                              | Yes (P7)                                                 |
| G15 | Goods: no tracking number, ship-by date, auto-cancel offer or fulfilment-driven release                                                                                                   | fulfilment statuses `schema.ts:8806-8812`                                                                                                                                     | Yes (P9)                                                 |
| G16 | Partly used credit packs cannot be refunded; operator can refund to credits without the player's choice; no Unredeemed Credit Reserve                                                     | `catalog-service.ts:8218-8253`                                                                                                                                                | Yes (P8, P14)                                            |
| G17 | Membership release does not honour `full-within-window` length                                                                                                                            | `workflows.ts:1255-1262`                                                                                                                                                      | Medium (P12)                                             |
| G18 | Possible double platform fee on native recurring memberships                                                                                                                              | `payments.ts:815-829, 924-944`; `workflows.ts:1117-1133`                                                                                                                      | Defect (P13)                                             |
| G19 | SMS STOP handled only on the iMessage channel; no HELP auto-reply; no marketing-email unsubscribe handler                                                                                 | `sendblue-ingress.ts:57`; no `List-Unsubscribe`                                                                                                                               | Yes before texts go live                                 |
| G20 | Voice onboarding has no age gate; support agent treats unknown age as allowed                                                                                                             | `apps/web/app/api/livekit/token/route.ts`; `duna-ai-support.ts:421`                                                                                                           | Yes (terms §12, guardians §8)                            |
| G21 | Cookie Policy says no analytics; but the video player loads playback analytics (Mux Data `envKey`) and map iframes on public pages                                                        | `apps/web/components/duna-video-gallery.tsx:357-362`; `apps/web/app/events/[slug]/page.tsx:873`                                                                               | Disclosed as third parties; consider `disableTracking`   |
| G22 | Guardian removal of Junior video within 7 days: no workflow                                                                                                                               | none                                                                                                                                                                          | Medium                                                   |
| G23 | Copyright: no DMCA notice intake or repeat-infringer tracking                                                                                                                             | none                                                                                                                                                                          | Yes before relying on safe harbour                       |
| G24 | Reports exist only for messages; no reporting on profiles, videos or results                                                                                                              | `messaging-service.ts:3815`                                                                                                                                                   | Medium (acceptable-use §7)                               |
| G25 | Prediction market has no age gate                                                                                                                                                         | `packages/api/src/prediction-market.ts`                                                                                                                                       | Counsel Q11                                              |
| G26 | Subprocessor change notifications to organization owners                                                                                                                                  | none                                                                                                                                                                          | Medium (hq-terms Annex A.6)                              |
| G27 | HQ Annex A: export for 30 days after termination and deletion within 60 more days                                                                                                         | no organization closure or deletion flow                                                                                                                                      | Medium                                                   |
| G28 | Unclaimed imported profiles created with `ageBand unknown`, `isMinor false`; a junior in public results could be misclassified                                                            | `packages/api/src/sand-data/service.ts:957-967`                                                                                                                               | Medium                                                   |

Conflicts between the current published copy (`apps/web/lib/legal-documents.ts`) and the code, now corrected in the drafts: acceptance on account creation (not recorded); "limited analytics" and a consent banner (neither exists); WhatsApp and RCS marketing (disabled); identity verification for age-restricted features (payouts only); "administrators" as an HQ role (no such role); HQ terms version `2026-08-20` recorded versus `2026-08-04` published.

## (e) Sources

Stripe

- Connected Account Agreement and suggested platform language: <https://docs.stripe.com/connect/updating-service-agreements>, <https://stripe.com/connect-account/legal/full>, <https://stripe.com/legal/ssa>
- Destination charges, refunds, disputes: <https://docs.stripe.com/connect/destination-charges>
- Risk and negative balances: <https://docs.stripe.com/connect/risk-management>
- Reserves (max 180 days; terms must explain the policy): <https://docs.stripe.com/connect/connected-account-reserves>
- Manual payouts (US funds up to 2 years; no escrow): <https://docs.stripe.com/connect/manual-payouts>
- Restricted businesses: <https://stripe.com/legal/restricted-businesses>

Auto-renewal and fees

- FTC negative option rulemaking restarted (ANPRM March 2026): <https://www.gibsondunn.com/ftc-restarts-negative-option-rulemaking-after-eighth-circuit-vacatur-enforcement-under-rosca-continues/>
- ROSCA, 15 U.S.C. 8403: <https://www.law.cornell.edu/uscode/text/15/8403> (unverified this session)
- California ARL (AB 2863): <https://btlaw.com/en/insights/alerts/2025/california-expands-automatic-renewal-law-new-requirements-now-in-effect>
- New York GBL 527-a: <https://www.nysenate.gov/legislation/laws/GBS/527-A>
- FTC fees rule FAQ: <https://www.ftc.gov/business-guidance/resources/rule-unfair-or-deceptive-fees-frequently-asked-questions>
- California SB 478 AG FAQ: <https://oag.ca.gov/system/files/attachments/press-docs/SB%20478%20FAQ%20%28B%29.pdf>
- Other state fee laws: <https://www.bakerlaw.com/insights/2025-year-in-review-junk-fee-laws/>

Privacy, children and health

- COPPA amended rule: <https://www.federalregister.gov/documents/2025/04/22/2025-05904/childrens-online-privacy-protection-rule>; <https://www.ecfr.gov/current/title-16/chapter-I/subchapter-C/part-312>
- Washington MHMDA: <https://app.leg.wa.gov/RCW/default.aspx?cite=19.373&full=true>; Nevada SB 370: <https://legiscan.com/NV/text/SB370/id/2825632/Nevada-2023-SB370-Enrolled.pdf>; comparison: <https://fpf.org/wp-content/uploads/2023/06/NV_WA-Comparison-Chart-FINAL.pdf>
- Universal opt-out signals by state (secondary): <https://www.haynesboone.com/news/publications/george-and-dargan-for-reuters-global-privacy-control-what-businesses-need-to-know.pdf>
- FTC Health Breach Notification Rule: <https://www.ftc.gov/business-guidance/resources/complying-ftcs-health-breach-notification-rule-0>
- Health and juniors sources: see the health brief (Apple HealthKit, App Review 5.1, CT, CO, NY, design codes)

Messaging

- CAN-SPAM guide: <https://www.ftc.gov/business-guidance/resources/can-spam-act-compliance-guide-business>
- FCC one-to-one rule vacated: <https://www.mofo.com/resources/insights/250130-eleventh-circuit-vacates-fcc-s-tcpa-one-to-one-consent-rule>
- FCC 2026 revocation order (secondary; confirm in the Federal Register): <https://www.nelsonmullins.com/insights/alerts/fcc-download/all/fcc-adopts-overhaul-of-tcpa-consent-revocation-rules-revoke-all-narrowed-exclusive-opt-out-methods-permitted-and-fraud-alert-exemption-expanded>
- CTIA Messaging Principles: <https://api.ctia.org/wp-content/uploads/2023/05/230523-CTIA-Messaging-Principles-and-Best-Practices-FINAL.pdf>

Copyright

- DMCA agent directory: <https://www.copyright.gov/dmca-directory/>, <https://www.copyright.gov/dmca-directory/faq.html>

Apple

- App Review Guidelines 3.1.1, 3.1.3: <https://developer.apple.com/app-store/review/guidelines/>
- Ninth Circuit, Epic v. Apple (Dec 2025): <https://cases.justia.com/federal/appellate-courts/ca9/25-2935/25-2935-2025-12-11.pdf>
- Supreme Court docket 25-1311: <https://www.supremecourt.gov/search.aspx?filename=/docket/docketfiles/html/public/25-1311.html>

Goods, tax, credits

- FTC Mail Order Rule: <https://www.ftc.gov/business-guidance/resources/business-guide-ftcs-mail-internet-or-telephone-order-merchandise-rule>
- Marketplace facilitator overview (secondary): <https://stripe.com/resources/more/marketplace-facilitator-laws>
- Reg E gift cards, 12 CFR 1005.20: <https://www.consumerfinance.gov/rules-policy/regulations/1005/20/>
- California Civ. Code 1749.5: <https://california.public.law/codes/ca_civ_code_section_1749.5>

Arbitration and minors

- AAA mass arbitration: <https://www.adr.org/rules-forms-and-fees/mass-arbitration>; JAMS: <https://www.jamsadr.com/MASS-ARBITRATION-PROCEDURES>
- Chabolla v. ClassPass (9th Cir. 2025): <https://library.nclc.org/sites/default/files/field_media_file/2025-04/Chabolla_v_ClassPass.pdf>
- Pennsylvania Supreme Court on parent-signed arbitration (2025): <https://cases.justia.com/pennsylvania/supreme-court/2025-24-eap-2023.pdf>

Items marked unverified in the research: ROSCA text, CA ARL price-change notice timing, NY 527-a effective date, Virginia fee statute, per-state teen opt-in rules, per-state facilitator rules, CTIA 2025 revision, an October 2026 App Review revision.

## (g) Cookie Policy against the code (28 November 2026)

Read from the code at the legal-center branch; the Cookie Policy text was not changed. Mismatches for the owner and counsel:

1. **Video playback analytics cookie.** The match-video player (`apps/web/components/duna-video-gallery.tsx`, `@mux/mux-player-react` with `envKey`) runs the provider's playback-analytics script in Duna's own page. That script sets a first-party cookie named `muxData` (a viewer id, long-lived) on duna.coach unless `disableCookies` is set. The policy says "no analytics … cookies" (section 4) and lists video players only as third-party content (section 3). Either set `disableCookies` (and consider `disableTracking`) on the player, or list the cookie.
2. **Map storage on duna.coach.** The discovery map and venue layout viewer (`discovery-map.tsx`, `venue-layout-viewer.tsx`) load the map library inside Duna's page; it writes `mapbox.eventData*` keys to duna.coach local storage for its usage telemetry. Not in the section 2 tables. Section 3 also says maps appear "on event and venue pages"; the discovery page (`/discover`) has one too.
3. **Sign-in verifier cookie.** The sign-in library sets a short-lived `wos-auth-verifier` cookie during sign-in, besides `wos-session`. Strictly necessary; not listed.
4. **Checkout resume.** `duna.catalog-checkout-resume.v1` in session storage (`apps/web/lib/catalog-checkout-resume.ts`) keeps a checkout in progress across sign-in. Not listed.
5. **Public site preferences (SITE-1, 28 November 2026).** The new public site (`apps/web/components/site/boot.ts`) keeps two values in duna.coach local storage, never sent to a server: `duna-site-audience` ("play" or "run": the "I play / I run a club" switch, which changes only the header's call to action) and `duna-site-recent-places` (up to three places the visitor searched, with their map point, for the Where picker). Strictly functional, set only after the visitor acts; no consent banner is needed, but both belong in the section 2 tables.
6. **Library first-open flag.** `td-first-open` (session or local storage, `packages/ui/src/tideline/motion/motion.tsx`) is set only where `FirstOpen` is used; no app uses it yet. List it when one does.
7. Confirmed as described: `wos-session`, `duna-organization-context` (httpOnly, 90 days), `duna-theme`, `duna-ai-recent-player-paths`, `duna-ai-recent-hq-paths`, `duna-action-center-paths-*`, `duna-search-recents-*`, `duna-scoring-device-id`, `duna-score-pending:*`, `ask-duna:draft:*`. No analytics, advertising or tag-manager scripts were found. The `duna-demo-persona` cookie exists only in demo and test runs and is refused in production. Error reporting (when its key is set) sends device details with error reports but sets no cookie.
8. **Add a score without an account (SITE-3, 28 November 2026).** `/add-score` sets a first-party cookie `duna-score-draft`: an HTTP-only, `SameSite=Lax`, `Secure` (production) random token that finds the visitor's anonymous score draft on Duna; it expires with the draft (7 days after the draft was started) and is cleared on claim or Start over. Strictly necessary for a service the visitor asked for (set only after they save a step); belongs in the section 2 tables. The flow also reuses `duna-site-recent-places` (item 5).

## (h) Anonymous score submissions: what the drafts must say (for counsel, SITE-3)

The legal texts were not changed. What the code does is in `docs/product/add-score.md`. Points for
counsel and the owner:

1. **Privacy Policy, data we collect without an account.** Describe the anonymous draft: where the
   person played (a Duna venue, a maps-provider place, or a court they describe with an address or a
   location pin from their device), the score, day, format, and first names or initials they type for
   other players; kept 7 days from when it was started, then deleted; no email, phone or IP address
   stored with it.
2. **Third-party data.** Names typed for other players are personal data about people who have not
   used Duna. State the lawful basis (legitimate interest in recording a match all players agreed to
   record), that the names are first names or initials only, never shown publicly, used only to set up
   the match on claim, and how those players can object or have their name removed once invited.
3. **Contacts at claim.** A phone or email typed for another player is used once, to send a confirm
   link through the existing invitation path: say so, and how long the invitation path keeps it.
4. **Location pin.** "Use where I am now" sends the device's coordinates for a court the person adds;
   say it is used for that court only and kept with the candidate venue.
5. **Candidate venues.** Places players name are reviewed by staff and may become listings; the
   submitter is counted but not identified publicly. Content from the maps provider is kept at most
   30 days (place ids longer, as the provider's terms allow).
6. **Under 13.** The flow says adding a score without an account is for players 13 and over, and an
   under-13 account cannot claim a draft. Confirm this notice is enough for COPPA when no account
   exists, or whether an age gate is needed before the first save.
7. **Cookie Policy.** List `duna-score-draft` (item g.8).
8. **Ratings.** Terms should keep saying a self-reported result moves a rating only after
   confirmation by the other side; an anonymous submission never does.

## (i) Invitations by text message: copy for counsel's review (INVITE-SMS, 28 November 2026)

How it works: `docs/product/invites.md`. A signed-in adult picks up to eight contacts in the Player
app; Duna shows them exactly what each person will receive; only after they confirm does Duna send
**one** text per person, through Duna's text-message provider. Nothing else is ever sent to that
number unless someone invites them again (at most 3 invitation texts per number per 24 hours, from
anyone; at most 20 per sender). Juniors' numbers are never texted (the guardian flow applies).

The exact message (one template; the provider requires the same text to be registered):

```text
Duna: {{inviter}} invited you to {{details}}. Join here: {{link}} Reply STOP to opt out.
```

Example: `Duna: Alex R. invited you to a court booking at Sunset Beach Courts on Sun, Dec 6 at 9:00 AM
PST. Join here: https://duna.coach/app/booking-invite/… Reply STOP to opt out.`

Consent basis as drafted: the text is sent at the request of a named person the recipient knows, is
transactional (an invitation to a specific booking, session, pickup, match or club), identifies Duna
as the sender in its first word, and says how to stop. STOP (and a carrier disconnect) puts the
number on Duna's suppression list for all invitation texts; START removes a STOP. What the drafts
should say:

1. **Messaging terms §3–4.** Add invitation texts as a message type sent at a member's request to a
   person who is not (yet) a member; STOP applies to all invitation texts. HELP is answered by the
   provider's default reply unless the owner configures one.
2. **Privacy Policy.** A member may give Duna a contact's name and number to invite them; Duna stores
   the number only with the invitation it belongs to and a one-way hash for opt-outs and limits; the
   contacts list itself is never uploaded. The carrier-required sentence: "No mobile information will
   be shared with third parties or affiliates for marketing or promotional purposes."
3. **Subprocessors.** The text-message provider (Prelude) belongs in the list.
4. Decision O23 and counsel question 25a.
