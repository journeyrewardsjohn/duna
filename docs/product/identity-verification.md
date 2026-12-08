# ID checks on professional profile claims (CLAIM-ID)

Owner decision, 7 December 2026: claims on **professional** profiles ask for a
Stripe Identity check (an ID document plus a live selfie). Everyone else keeps
today's flow: the legal name and date of birth on the Duna profile, compared
by a Super Admin with the imported records. A Super Admin can also request a
check on any doubtful claim. Minors are never verified: a junior's claim goes
through their guardian, as before.

The check is strongly encouraged, not a hard gate: the player may send the
claim without it, and a Super Admin may approve an unverified claim. Review
always shows the check's state.

| Piece                 | Where                                                                                                                                  |
| --------------------- | -------------------------------------------------------------------------------------------------------------------------------------- |
| Rules (pure)          | `packages/api/src/services/profile-claim-identity/rule.ts`                                                                             |
| Stripe, gate, webhook | `packages/api/src/services/profile-claim-identity/service.ts`                                                                          |
| Procedures            | `packages/api/src/routers/profile-claim-identity.ts` (`player.profileClaimIdentity`, `admin.profileClaimIdentity`)                     |
| Claim gate            | `requestProfileClaim` in `packages/api/src/sand-data/service.ts`                                                                       |
| Webhook routing       | `synchronizeIdentityVerification` in `packages/api/src/identity-verification.ts`                                                       |
| Table                 | `identity_verification_sessions`, purpose `profile-claim` (migration `0156_profile_claim_identity`)                                    |
| Web                   | `apps/web/components/player/identity/` (`useProIdentityCheck`, `ProIdentityCheck`), `/app/identity-check`, `/identity-check/return`    |
| Player app            | `apps/player/src/features/identity/` (`useProIdentityCheck`, `ProIdentityCheck`)                                                       |
| Super Admin           | HQ Sand data, profile claims (`apps/hq/components/admin/sand-admin.tsx`); MCP `review_profile_claim`, `request_profile_claim_id_check` |

## Which claims need a check

`claimNeedsIdentityVerification` (pure, unit-tested). A claimed profile is
professional when either holds:

- **Pro-tour history:** `people.is_professional`; or a linked
  `external_player_profiles` row from a professional source (the row's
  `is_professional`, or a source slug of `bvbinfo`, `avp*` or `fivb*`, the
  same sources the Duna Rating treats as elite or pro); or at least one
  imported main-draw result at an elite or pro event (the Duna Rating's
  `drawRoundOf` and `competitionLevelForEvent`; qualifiers and unlabelled
  rounds do not count).
- **Duna Rating 6.0 or higher** in any discipline (the stored rating).

Never when the claimant is a minor (`people.is_minor`, or under 18 by
`birth_date` on the day). The reasons (`pro-history`, `duna-rating`) travel
with the claim so review shows why a check was asked for.

## The flow

1. The player taps "That's me" on a playing-history card in onboarding (or
   Settings → Find my playing history; `player.ratingOnboarding.claimPlayingHistory`,
   or `player.requestProfileClaim`), with the usual name and birth-date
   evidence. For a professional profile the answer is `identity-required`
   with the claim's `jobId`, and the claim's record is
   `identityVerification: "unverified"`. The job waits in status
   `identity-required`: it is **not** in the Super Admin queue and the
   claimed profiles stay open (`unclaimed`).

   **One record.** `identityVerification` on the claim job is the only
   identity state every surface reads: `not-required`, `unverified` (a check
   is wanted and not verified yet: waiting, sent without one, or requested by
   a Super Admin) or `verified`. The details (reasons, `optedOutAt`,
   `requestedAt`) sit beside it in `identityCheck`; the session's status and
   match result live in `identity_verification_sessions`.

2. The "Verify it's you" step explains, in one line: "Pro profiles need a
   quick ID check. Stripe checks your ID and a selfie; Duna only receives your
   verified name and date of birth." It shows one of four states: Not started,
   In progress, Verified, Needs another try.
3. `player.profileClaimIdentity.start` creates a `VerificationSession`
   (`type: document`, `options.document.require_matching_selfie: true`,
   metadata `dunaPersonId`, `dunaClaimId`, `purpose: profile-claim`,
   `return_url` on duna.coach) and returns the hosted URL. An open session is
   reused; a verified one is never reopened.
   - **Web:** in onboarding the hosted page opens in a new tab
     (`useProIdentityCheck({ claimId, newTab: true })`) so the flow stays put;
     the step reads the result when the player comes back. Elsewhere it opens
     in the tab. Either way Stripe returns to
     `/identity-check/return?claim=…&via=web`, which redirects to the
     signed-in `/app/identity-check?claim=…`.
   - **Player app:** the hosted page opens in the in-app browser
     (`WebBrowser.openAuthSessionAsync`). Stripe returns to
     `/identity-check/return?…&via=app`, which redirects to
     `duna://identity-check` and closes the browser. Closing it by hand works
     the same: the app then reads the status, and keeps reading every three
     seconds while Stripe is still checking.
4. The webhook decides the result (below). On **verified**, the claim moves to
   `review-required` and the profile to `claim-pending`, flagged verified
   (matched) or flagged with the mismatch reasons.
5. If the player cancels or the check fails, they can try again or choose
   **Not now** / **Send without verifying**
   (`player.profileClaimIdentity.sendWithoutVerifying`): the claim goes to
   review recorded `unverified` (`identityCheck.optedOutAt`); a Super Admin
   may still approve it or request a check. Nothing else moves a waiting
   claim into review.

`player.profileClaimIdentity.status` is the player's view. While a session is
open it also reads the session's status from Stripe and applies it through the
same handler as the webhook, so a late webhook never leaves the screen stuck.

## A `?claimProfile` link

A public profile's "Claim this profile" link opens
`/app/onboarding?claimProfile=handle`. The onboarding's playing-history search
(`player.ratingOnboarding.playingHistory` with `handle`) always returns that
exact profile first when it is claimable (an active adult's, not a demo,
unclaimed or already requested by this player), even when the name search
would not find it, so the same reveal, claim and ID step follow.

## Webhook

`identity.verification_session.*` events already reach
`POST /api/stripe/webhook` (signature checked with `STRIPE_WEBHOOK_SECRET` by
`constructStripeEvent`, each event id stored once in `webhook_events`, then a
`stripe.identity.synchronized` workflow job). `synchronizeIdentityVerification`
hands sessions with purpose `profile-claim` to
`synchronizeProfileClaimIdentity`; payout sessions keep their own path (the
payout wallet is never touched by a claim check).

- `requires_input`: status and Stripe's error code are stored; the claim keeps
  waiting ("Needs another try" when there is an error code).
- `processing`: "In progress".
- `canceled`: "Needs another try"; the player can start again or send without
  verifying.
- `verified`: Duna retrieves the session **once** with
  `expand: ["verified_outputs"]` and compares the verified first name, last
  name and date of birth with the claimant's profile
  (`people.legal_given_name`, `legal_family_name`, `birth_date`) and with any
  birth date the claimed record carries. Names compare after normalisation; a
  verified first name with a middle name matches its first word.
  - **Match:** `match_status = matched`; the claim goes to review flagged
    verified. Approval is one click in HQ ("Approve · ID verified"): a matched
    check stands in for the reviewer's own official-page comparison (an
    official source page is still required for a professional claim).
  - **Mismatch:** `match_status = mismatched` with the reasons
    (`name-differs-from-profile`, `birth-date-differs-from-profile`,
    `birth-date-differs-from-claimed-record`, `verified-details-missing`);
    the claim goes to review flagged, with each reason in plain words.
  - An **empty** profile field (legal names, birth date) is filled from the
    verified value, never overwritten (guarded in SQL). A birth date filled
    this way sets the age band with it.
- `redacted`: the stored verified name and date of birth are cleared.

**Idempotent:** the event id is stored once; the verified branch runs only
while `match_status IS NULL` (an update with that guard claims it), so a
retried or duplicate event never reads `verified_outputs` again, re-audits or
re-releases the claim; a verified session never moves back.

## Super Admin

- HQ Sand data, profile claims: each claim shows its ID check ("ID verified ·
  details match", "ID verified · details differ" with the reasons, "Sent
  without an ID check", "ID check: In progress", "No ID check needed"), why a
  check was asked for, and **Request ID check** on any claim not yet
  verified.
- `admin.profileClaimIdentity.requestCheck` (Super Admin only; never for a
  junior) records the request on the claim and tells the player in Duna: an
  in-app message and a push (`messages`, kind `profile-claim-id-check`,
  linking `/app/identity-check?claim=…`). Asking twice does not message twice.
- MCP: `list_data_issues` returns each claim's `identityVerification`;
  `review_profile_claim` explains it and returns it with the decision;
  `request_profile_claim_id_check` asks the player.

## Data handling

Duna stores, in `identity_verification_sessions` (purpose `profile-claim`):

- the session id (`provider_session_id`) and the claim it is for
  (`claim_job_id`, `claim_target_person_id`);
- the status, Stripe's last error code, live or test mode, and timestamps;
- the verified first name, last name and date of birth, and the comparison
  result (`match_status`, `mismatch_reasons`).

Duna never requests or stores document images, document numbers, selfies, ID
numbers or addresses: `verified_outputs` is the only expansion, read once, and
`last_verification_report` is never expanded. Stripe holds the images under
its own terms; Stripe Identity is listed on the Service Providers page
(`apps/web/content/legal/subprocessors.md`) and in the privacy notice. Audit
rows record outcomes only (matched or not, the reasons, which fields were
filled), never the verified values. Deleting an account deletes its sessions
(`account-deletion.ts`).

Selfie checks are biometric. Stripe notes that some places (the EU, for
example) require a justification or a non-biometric alternative; "Send without
verifying" with manual review is Duna's alternative. Counsel should confirm
the wording before launch outside the US.

## Why not the native Stripe Identity SDK

The owner asked for the native sheet (`@stripe/stripe-identity-react-native`,
`presentIdentityVerificationSheet`) in the Player app. It cannot be installed
alongside Duna's payments SDK today:

- `@stripe/stripe-identity-react-native@0.9.0` (latest, 16 June 2026) pins the
  iOS pod `StripeIdentity ~> 25.15.0`, and `StripeIdentity 25.15.0` depends on
  `StripeCore`, `StripeUICore` and `StripeCameraCore` **exactly 25.15.0**.
- The Player app's `@stripe/stripe-react-native@0.81.0` pins stripe-ios
  **26.13.0** (`StripePaymentSheet 26.13.0` depends on `StripeCore 26.13.0`).
- CocoaPods cannot resolve two versions of `StripeCore`, so `pod install`
  (and the EAS iOS build) fails. The identity SDK's last compatible pairing is
  `stripe-react-native` 0.66.0. It also ships no Expo config plugin.

So the app uses Stripe's hosted flow in the in-app browser (no new native
module). When Stripe publishes an identity SDK on stripe-ios 26.13, switch the
app's `start()` to the SDK: the server adds an ephemeral key
(`stripe.ephemeralKeys.create({ verification_session })`) next to the session
it already creates, and the webhook stays the source of truth. The app's
camera permission (`NSCameraUsageDescription`, via `expo-image-picker`) would
need wording for ID and selfie capture then.

## Owner setup

These are Stripe Dashboard actions on the live account that only the owner can
do. Until they are done, `start` fails with Stripe's error and the player can
still send the claim without verifying.

1. **Activate Stripe Identity in live mode:** Dashboard → Identity
   (<https://dashboard.stripe.com/identity/application>), complete the
   application for Duna's business and use case ("verifying a player's
   identity before linking a professional sports profile").
2. **Add the events to the existing webhook endpoint**
   (`https://duna.coach/api/stripe/webhook`, the one whose secret is
   `STRIPE_WEBHOOK_SECRET`): Developers → Webhooks → the endpoint → Add events
   → `identity.verification_session.verified`,
   `identity.verification_session.requires_input`,
   `identity.verification_session.canceled`,
   `identity.verification_session.processing` and
   `identity.verification_session.redacted` (or all
   `identity.verification_session.*`). No new secret is needed.
3. **Cost:** Stripe charges per verification at its pay-as-you-go Identity
   price (see <https://stripe.com/identity#pricing>; about US$1.50 per
   document check at the time of writing; confirm whether the selfie match is
   included in the live account's price). Only claims on professional profiles
   and checks a Super Admin requests incur it.
4. Optional: set the Identity branding (Duna name, icon, colour) under
   Settings → Branding so the hosted page looks like Duna.

## Deferred

- The native Stripe Identity sheet in the Player app (blocked, above).
- A native in-app entry for a Super Admin's request: the message links to
  `/app/identity-check` on duna.coach, which works from the phone's browser.
- The public "verified pro" tier still reads payout verification only.
