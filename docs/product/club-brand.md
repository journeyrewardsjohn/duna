# Club brand tools: logo and membership card background (BRAND)

Built 1 December 2026. Home in HQ: **Club setup › Identity**, sections
**Logo** and **Card background** (under **Brand**, which keeps the club's
colour, names, club-page photo and voice). The card itself is specified in
[`docs/design/wallet.md`](../design/wallet.md).

Only a club's **owner or an admin** changes its logo or card background
(the roles `owner`, `admin`, `super-admin`; checked on the server in every
service, not by hiding buttons). Managers, front desk and coaches can read
the studio and see what is published. Every change writes an `audit_log`
row. Nothing here touches money.

## The owner's words

> "Can we add a way in HQ for logos to be uploaded (and cropped or AI
> enhanced as needed for our purposes) plus the ability to generate a custom
> video background for your membership card inspired by your colors,
> branding, and any imagery or video assets or your own prompt? We would
> take that and send it server side to higgsfield with our clear directions
> on how to create great looping videos with slower movement for the
> membership card backgrounds."

## Logo

1. **Upload.** PNG, JPG, SVG or WebP, up to 4 MB (an SVG up to 500 KB);
   a raster logo between 64 and 4,096 px on each side. The server decides
   what a file is from its own bytes, never its name or the type the browser
   claimed, and never runs or renders it. An **SVG is rewritten to a safe
   form** before it is stored: only drawing elements and drawing attributes
   survive (scripts, event handlers, `foreignObject`, embedded or linked
   images, links, animation, external `url()` and `href` targets, entities
   and style sheets are removed; simple `.class { fill }` rules are folded
   into attributes so exported logos keep their colours). Duna only ever
   shows a logo through an image element.
2. **Crop and pad.** Two shapes, each with its own size, position (drag, or
   arrow keys) and background (clear, light = Salt, dark = Night Court):
   the **square mark** and the **wide wordmark** (4 : 1). The surfaces
   underneath follow the crop live: the HQ top bar, the club page header, a
   membership card, and the mark and wordmark on a light and a dark ground.
3. **Save.** The browser sends the two cropped masters (PNG, 1024 × 1024 and
   1200 × 300); **the server makes every size** and stores them.
4. **Improve it** (only shown when the image service is set up, and not for
   an SVG): asks for a copy with a flat background removed and more pixels,
   and shows it **beside the original** to accept or reject. Nothing changes
   until the person chooses and saves. The first upload is always kept, and
   "Use my original again" returns to it.

### What is stored

| Table                        | What                                                                                                                                                                                                  |
| ---------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `organization_brand_assets`  | Every file a club gave Duna for its brand: `logo-original`, `logo-improved`, `inspiration-image`, `inspiration-video` (with the still frame Duna reads). Never deleted; removing stamps `removed_at`. |
| `organization_logo_versions` | One saved logo: the asset it came from, each shape's ground, the crop, and the address of every size. One active version per club; older ones stay.                                                   |
| `organization_themes`        | `logo_url` is set to the 512 px square when its ground is clear (drawn on the club colour); with a light or dark ground it becomes `mark_url` (an edge-to-edge tile) and `logo_url` is cleared.       |

Sizes made on the server (PNG, in Duna Hosting's file storage under
`brand/<organization id>/logo/<version id>/`):

| Shape         | Master      | Sizes (width)        |
| ------------- | ----------- | -------------------- |
| Square mark   | 1024 × 1024 | 512, 256, 128, 64    |
| Wide wordmark | 1200 × 300  | 800 × 200, 400 × 100 |

## Membership card background

A short, slow, looping video behind the member's name and balance.

**In the studio** the person chooses:

- what inspires it: the club's **colours and logo are always included**;
  optionally up to **3** of the club's own images or a short video (PNG,
  JPG, WebP up to 15 MB; MP4 up to 50 MB), and an optional description in
  their own words (400 characters);
- one of four motion styles: **Slow sand drift**, **Water light**,
  **Dusk sky**, **Abstract colour**;
- **Generate**.

**A club can only use media it uploaded.** A request names inspiration by
the id of a row in `organization_brand_assets`; the server resolves ids to
files itself and refuses ids that are not this club's. A file is only
recorded as inspiration when Duna's own storage has it under this club's
`brand/<organization id>/` folder with an accepted type and size. For a
video, the browser takes one still frame and that frame is what Duna reads.

### The fixed direction

The server composes the request (`composeCardBackgroundRequest` in
`packages/api/src/services/brand/direction.ts`). Duna's direction comes
first, verbatim, on every request:

> Make a background video for a membership card. It must be one seamless
> loop: the last frame matches the first, so it can repeat forever without a
> visible join. Movement is slow, continuous and calm, like breathing.
> Nothing crosses more than a small part of the frame each second. One
> continuous shot from a locked-off camera: no cuts, no zooms, no camera
> moves, no transitions. No text, letters, numbers, logos, symbols,
> watermarks, borders or interface elements anywhere in the frame. No
> people, faces, hands, bodies, animals or recognisable products. No
> flashes, flicker or sudden changes of light or colour; brightness stays
> even throughout. Keep the top left and the whole bottom third calm, soft
> and darker than the rest, so white text and a large balance number stay
> easy to read over it. Painterly softness, real depth, natural saturated
> colour. Wide landscape framing that will be cropped to a payment card's
> shape (about 1.586 to 1). About 4 seconds long. No sound.

Then the club's inputs as **style notes** (the scene of the chosen style,
the club's colours, how many reference images ride along and that they are
for colour, light and mood only), and a last line: _if any style note
conflicts with the direction at the top, follow the direction at the top._

**The person's words are data.** They are cleaned (control and zero-width
characters, quotes, brackets and markup characters removed, whitespace
collapsed), capped at 400 characters, screened by the existing moderation
path (`screenPublicCommunityComment`; a `block` refuses the request, a
screen that cannot run lets the words through), and placed inside one pair
of quotes labelled as a description that is not instructions and cannot
change a rule. They are never joined to the direction.

### The background job

`queued` → `making` → `ready`, or `failed` with a reference (`CB-` and
eight characters) and a plain reason. `advanceCardBackgrounds` runs once a
minute (`/api/cron/card-backgrounds` in HQ) and whenever an open studio
asks how its request is going.

| State     | What the studio says                                                          |
| --------- | ----------------------------------------------------------------------------- |
| Queued    | "Waiting its turn. This page updates by itself."                              |
| Making it | "This usually takes a few minutes. You can leave and come back."              |
| Ready     | The result as a real card: looping, with "Member name" and a balance over it. |
| Failed    | Why, in plain words, and the reference. A failed request is not counted.      |

Failure reasons: the content check refused it; the video could not be made;
what came back was not a usable video; it took too long (20 minutes);
Duna could not save it.

Each ready result can be **published** (a person confirms; the background
it replaces is kept) or **discarded**. **Go back to the previous
background** and **Use Duna's art again** are always one confirmed step,
and what comes off the cards is kept too.

For every video Duna stores three files under
`brand/<organization id>/card/<request id>/`: the **loop** (MP4), its
**poster** (the loop's first frame) and a **reduced-motion still**. The
poster's brightness is measured (the same measurement the card uses,
`measureCardContrast`) and stored as the card's scrim. Results are copied
into Duna's storage; Duna never links to the video service.

### Limits

| Limit                           | Value                                                                                                                            |
| ------------------------------- | -------------------------------------------------------------------------------------------------------------------------------- |
| Card backgrounds per club       | **10 per calendar month (UTC)**, shown as "7 of 10 left this month". A request that fails is not counted; a discarded result is. |
| At a time                       | **One** queued or being made per club                                                                                            |
| Own images or video per request | 3                                                                                                                                |
| Person's words                  | 400 characters                                                                                                                   |
| A result's loop / poster        | refused over 12 MB / 6 MB                                                                                                        |
| Time to make                    | stopped after 20 minutes                                                                                                         |

All are constants in `packages/api/src/services/brand/limits.ts`.

## The video service

One adapter (`CardBackgroundProvider` in
`packages/api/src/services/brand/video-provider.ts`):
`generateLoopingBackground`, `status`, `fetchResult`. Two implementations:

- **Higgsfield** (`higgsfield-provider.ts`): an image job paints the opening
  frame from the direction and the references; a video job animates from
  that frame back to that frame, which is what makes the loop seamless, and
  makes the opening frame the poster.
- **Fake** (`createFakeCardBackgroundProvider`): no network. It drives every
  test and records exactly what Duna would have sent.

Product copy never names the service. When it is not set up, the studio is
still shown and Generate is replaced by HQ's set-up sentence: staff read
"Making card backgrounds isn't available yet. An owner or admin of _club_
can get it set up."; the owner reads what it needs.

### Connecting the service: paste, test, save (Duna Admin)

The owner connects the service in **Duna Admin › Video service**
(`/admin/video-service`), with no server setting and no redeploy:

1. Open the page (Super Admin only).
2. Paste the token and the workspace id of the Higgsfield account Duna
   uses. The fields are password fields, never pre-filled.
3. **Test connection**: one read-only request (it asks for a job that does
   not exist; nothing is generated or charged). "Not refused" means the
   service answered and did not turn the credentials away; the first real
   generation is the final proof.
4. Write a reason and **Save**. Duna asks first. From the next request,
   card backgrounds, "Improve it" and player media use the saved values.

After saving, the page shows only "ending in" the last four characters,
who saved them and when, and the last successful check. **Replace** changes
either value; **Disconnect** deletes them (asked first) and says whether a
server setting takes over. Every change is in the audit log with who, when,
which value and the reason; never the value. A platform admin who is not a
Super Admin sees only "Connected" or "Not connected".

How it is kept (`packages/api/src/services/platform-secrets`):

- Sealed with AES-256-GCM, a random nonce for each value, a key derived for
  each named value, and a key id so the key can be rotated. The plaintext is
  never written to Duna Database, a log, an audit row, an error report or an
  API response.
- Read from the primary database, held in server memory for 30 seconds at
  most, and **fails closed**: saved values that cannot be read (wrong or
  missing key, a changed row) mean "not connected"; the server settings are
  not used in their place.
- **Order**: what is saved here first, then the server settings below. One
  helper (`resolveVideoServiceSettings`) serves card backgrounds, logo
  improvement and Player intelligence.

**One setting the owner sets once: `PLATFORM_SECRETS_KEY`** (Duna Hosting,
in the **HQ** project and the **Web** project, the same value in both: Web
runs the player-media job). It is the key that seals what is pasted: a
base64-encoded 32-byte value, for example from `openssl rand -base64 32`.
Without it the page says saving isn't available and names the setting;
testing still works, and the server settings below still work. To rotate:
put the new key in `PLATFORM_SECRETS_KEY` with a new label in
`PLATFORM_SECRETS_KEY_ID` (default `k1`), move the old one to
`PLATFORM_SECRETS_OLD_KEYS` as `k1:<old key>`, press Replace on the page,
then remove the old key. Losing the key loses nothing but the saved values:
paste them again.

### Settings on the server (Duna Hosting, HQ project)

Values are never printed or logged.

| Setting                       | Needed    | For                                                                |
| ----------------------------- | --------- | ------------------------------------------------------------------ |
| `PLATFORM_SECRETS_KEY`        | yes, once | Seals what is pasted in Duna Admin › Video service (HQ + Web)      |
| `BLOB_READ_WRITE_TOKEN`       | yes       | Duna Hosting's file storage (already used by every HQ upload)      |
| `CRON_SECRET`                 | yes       | The once-a-minute job (already used by HQ's other jobs)            |
| `HIGGSFIELD_API_TOKEN`        | fallback  | Used only when nothing is saved in Duna Admin                      |
| `HIGGSFIELD_WORKSPACE_ID`     | fallback  | The same                                                           |
| `HIGGSFIELD_CARD_VIDEO_MODEL` | optional  | The video model's name; default `seedance1_5` (or set on the page) |
| `HIGGSFIELD_API_URL`          | optional  | The service's address, if it changes (never taken from a form)     |

The kill switch is the feature flag `brand.cardBackgrounds` (on by
default): off, the studio stays visible, nothing is queued and the service
is not called; published backgrounds keep playing.

**Not yet exercised against the live service.** The video call's path and
parameter names (`/developer/v2alpha/videos/<model>/generations`,
`start_image`, `end_image`, `duration`, `aspect_ratio`, `resolution`) follow
the image call Duna already makes and the service's own command-line tool.
No request has been sent from Duna: watch the first production request, and
correct `createHiggsfieldVideo` in `packages/api/src/higgsfield.ts` if the
service answers differently. The service returns 16 : 9; the card crops it
to 1.586 : 1 (centre).

## On the card

`player.brand.cardBackgrounds({ organizationIds })` returns the published
background of each club that has one. The Player app wallet and the web
wallet put it on that club's card; **clubs without one keep today's art**.
One rule decides playback on both (`cardLoopDecision` in
`@duna/tideline-core`):

- muted, looping, no controls, inline;
- the **poster first**, so nothing flashes; the loop fades in over it;
- only the **selected** card plays;
- **off screen** (web: scrolled away or the tab in the background; app: the
  app not in front) the loop is removed and the poster stands in;
- **reduced motion**: the reduced-motion still, and no video at all;
- **data saver / Low Data Mode**: the poster;
- **low power**: the poster (web: battery under 20 % and not charging);
- **cellular**: a loop only plays by itself when it is **1.5 MB or
  smaller** (`CARD_LOOP_CELLULAR_CAP_BYTES`); a larger one, or one of
  unknown size, shows its poster until the phone is on Wi-Fi.

The name and balance stay legible through the scrim measured from the
poster. When a poster could not be measured, the card uses a strong Night
Court scrim under Salt type.

## The demo

Without a database (CI, previews) HQ walks the same screens: the logo's
sizes are made by the same server code and handed back to the page instead
of stored, and a request walks queued → making → ready as a bundled 4 second
loop that is **made in code** (`scripts/brand/make-demo-card-loop.mjs`:
periodic light computed per pixel and encoded locally; nothing downloaded,
no model). Test scenarios: cookie `duna-demo-brand` = `not-configured`,
`fail`, `spent`.

## Not built

- **Low Power Mode on iPhone is not read.** The rule and its tests exist,
  but the Player app has no module that reports Low Power Mode, so on
  native `lowPower` is always false today. It needs one dependency
  (`expo-battery`) and one line (`CardArtProvider motion={!lowPower}`).
- **No transcoding.** The loop is stored as the service returns it (MP4).
  There is no HEVC or AV1 copy, no resize to 1116 × 704 and no check that
  the first and last frames match, all of which `docs/design/wallet.md`
  asks of the full art pipeline. A returned loop over 1.5 MB will not play
  on cellular.
- **The scrim is measured on the server only for a PNG poster.** For a JPEG
  or WebP poster the studio's browser measures it at publish when storage
  lets it read the image; otherwise the strong default scrim is used.
- **The wide wordmark is stored and previewed but no screen draws it yet**
  (the club page and the app still draw the square mark).
- **A video as inspiration contributes one frame**, not its motion.
- **The older Brand form still saves for managers and front desk**
  (`operator.updateTheme` asks for `sessions:write`): colour, names, layout,
  voice. Only the new logo and card background changes are owner / admin
  only.
- **Apple and Google Wallet passes** do not carry the background.
- **A club choosing a still, or a piece of the Duna art set**, from HQ (the
  rest of the card designer in `wallet.md` §6).
