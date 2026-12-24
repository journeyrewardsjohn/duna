# Club brand tools: logo and membership card background (BRAND)

Built 1 December 2026. Home in HQ: **Club setup › Identity**, sections
**Brand** (logos, colour, names, club page) and **Card background**. The card itself is specified in
[`docs/design/wallet.md`](../design/wallet.md).

Only a club's **owner or an admin** changes its brand or card background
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

## Brand: one section (BRAND-2, 1 December 2026)

After using the first version the owner said: "now the settings seems
redundant and worse. The logo uploader is good, but I still may want a logo
for light and for dark. We should accept SVG logos too, AND I may want a
horizontal logo and a logo for square usage separately too (with light and
dark). Make that screen work intelligently."

Club setup › Identity now has **one Brand section**: logos, colour and
names, club page, with one **Save brand** (and **Publish brand**, a
confirmed step). The separate Logo section and the older logo fields are
gone. Where each old control went:

| Old control (Brand form)                                                             | Now                                                                                                               |
| ------------------------------------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------- |
| Logo (address + upload, no preview)                                                  | Logo slot "Square, for light backgrounds"                                                                         |
| Image tile (address + upload)                                                        | Any slot with a ground behind it ("Ground behind it: Light / Dark")                                               |
| Logo for dark backgrounds / for light backgrounds                                    | The two "for dark backgrounds" / "for light backgrounds" slots, square and horizontal                             |
| "How your mark is drawn" (logo, tile, monogram)                                      | Decided by the slots: a clear logo sits on the club colour, one with a ground is a tile, no logos is the monogram |
| Name on your mark and card, Club colour (with the contrast verdict), Membership name | Unchanged, under "Colour and names"                                                                               |
| Club page photo or video, Video cover image                                          | Unchanged, and now shown as soon as they are uploaded                                                             |
| Club page layout, Cards on your page, Your club's voice                              | Unchanged                                                                                                         |
| Save draft / Publish brand                                                           | Save brand (everything, logos included) / Publish brand                                                           |
| Fonts                                                                                | Never editable in the form (always Satoshi); unchanged                                                            |

**Who may change it.** Only the owner or an admin, for the whole section:
`operator.updateTheme` now refuses managers, front desk and coaches too
(it used to accept anyone with `sessions:write`). They see the section
read-only with "Only your club's owner or an admin can change the brand.
Ask your club's owner if something here needs to change."

### Four logo slots

Square and horizontal, each **for light backgrounds** and **for dark
backgrounds**. Each slot takes its own upload: PNG, JPG, WebP or SVG, up to
4 MB (an SVG up to 500 KB; a raster logo 64 to 4,096 px a side). The server
decides what a file is from its own bytes and never runs or renders it. An
**SVG is rewritten to a safe form** before it is stored (only drawing
elements and attributes survive; scripts, event handlers, `foreignObject`,
embedded or linked images, links, animation, external `url()` / `href`
targets, entities and style sheets are removed; simple `.class { fill }`
rules are folded into attributes).

**Only one upload is needed.** A slot the club has not filled is
**automatic**: it borrows the best logo the club has and says so ("Using
your square logo here until you add a horizontal one."; "Using the light
version: add a dark one if this is hard to read."). "Use automatic" clears
a slot back to that.

**Contrast check.** Each slot measures the logo it shows against its ground
(the share of the logo's visible area that stands out) and warns in plain
words when it will be hard to see, with the fixes one tap away: **Put a
dark (or light) ground behind it**, and **Improve it** where the image
service is set up (a before / after the person accepts or rejects; the
original is kept).

**Crop is not forced.** A logo is placed to fit. **Adjust** opens size,
position (drag or arrow keys) and the ground behind it for that slot.

**Preview before saving.** Under the slots, the real surfaces are drawn from
the logos as they would be saved, in Light and Dark: the Duna HQ sidebar,
the club page header, the Player app's club header and a membership card.

### One resolver for every surface

`resolveClubLogo(set, { shape, ground })` in `@duna/tideline-core`
(`club-logo.ts`). In order: the club's own logo for that shape and ground;
the same shape for the other ground; the other shape for this ground; the
other shape for the other ground; else nothing, and the surface draws the
monogram. `clubMarkLogo` (the square mark, on the ground the club colour
makes) and `clubWordmark` (the horizontal logo, only when the club has
one) are built on it. The HQ screen's notes and previews call the same
functions.

| Surface                                       | Draws                                                                 |
| --------------------------------------------- | --------------------------------------------------------------------- |
| Public club page header                       | The horizontal logo for the page's ground; else the square mark       |
| Duna HQ sidebar, expanded                     | The horizontal logo; else the square mark and the name                |
| Duna HQ sidebar collapsed, Club setup, People | The square mark                                                       |
| Player app club header                        | The square mark (PNG)                                                 |
| Wallet card, web and Player                   | The square mark and the club's colour (`player.brand.clubIdentities`) |
| Offering pages on the web                     | The square mark                                                       |

A club saved before the slots is read through the same resolver from its
older theme fields (`clubLogoSet`). The four older fields are still written
on every save, from the resolver, for readers that have not moved
(club websites, the setup read).

### SVG: vector where it can be

An SVG that is used as it came (not resized, moved or given a ground) keeps
its safe vector beside the PNG; web surfaces draw the vector, the apps and
anything that needs pixels draw the PNG. **The PNG is drawn by the browser
of the person saving** and sent as the slot's master; the server makes every
size from that. Only a logo taken from the club's website is drawn on the
server, with the image library that job brings.

### What is stored

| Table                        | What                                                                                                                                                                                              |
| ---------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `organization_brand_assets`  | Every file a club gave Duna for its brand (`logo-original`, `logo-improved`, `inspiration-image`, `inspiration-video`). Never deleted; removing stamps `removed_at`.                              |
| `organization_logo_versions` | One save of the logos. `slots` holds each slot the club filled: the upload it came from, the ground behind it, its sizes, and the vector for an SVG used as it came. One active version per club. |
| `organization_themes`        | `logo_set` (the set every surface resolves from), and the four older fields written from it.                                                                                                      |

Migration `0136_club_logo_slots` adds `logo_set` and `slots` and **carries
existing logos over**: each club's saved square mark and wide wordmark
become its two light-ground slots, with the ground they were saved on; the
dark-ground slots are automatic and borrow them.

Sizes made on the server (PNG, under `brand/<organization id>/logo/<version id>/`):

| Shape      | Master      | Sizes (width)        |
| ---------- | ----------- | -------------------- |
| Square     | 1024 × 1024 | 512, 256, 128, 64    |
| Horizontal | 1200 × 300  | 800 × 200, 400 × 100 |

## From the club's website

Keeping what Duna found on a club's site ([club-setup.md](club-setup.md))
fills the whole identity, not only an address. A job (once a minute, with the
card background job) then:

1. **Logos.** Copies the logo into Duna's storage, trims the empty space
   around it and draws the slots it can honestly fill: a mark or a wordmark by
   its shape; clear where it reads, on a dark or light ground where it would
   not; a logo that came on its own ground keeps it. A wordmark takes the
   site's icon as its square mark when that is large enough.
2. **Club photo.** Copies the picture the site shares with its links (800 px
   wide or more), writes it again without its camera data, and puts it on the
   club page and among the club's own card inspiration.
3. **Card background.** Asks for the club's first one, from its colours, logo
   and photo. It is made once, only within a day of the import and only when
   the video service is set up. A person still publishes it.

A site that does not answer is asked again for an hour. An address Duna can't
use is dropped, never left as a broken picture. Logos or photos somebody
changed since are never touched. Code:
`packages/api/src/services/brand/from-website.ts`.

## Membership card background

A short, slow, looping video behind the member's name and balance.

**In the studio** the person chooses:

- what inspires it: the club's **colours and logo are always included**;
  optionally up to **3** of the club's own images or a short video (PNG,
  JPG, WebP up to 15 MB; MP4 up to 50 MB), and an optional description in
  their own words of the idea they have in mind (400 characters);
- **Generate**.

**A club can only use media it uploaded.** A request names inspiration by
the id of a row in `organization_brand_assets`; the server resolves ids to
files itself and refuses ids that are not this club's. A file is only
recorded as inspiration when Duna's own storage has it under this club's
`brand/<organization id>/` folder with an accepted type and size. For a
video, the browser takes one still frame and that frame is what Duna reads.

### Every club gets its own idea

A card background always starts from the club's own world (John,
2026-12-24). Utah Hive's is a dark honeycomb wall whose cells light up gold
and fade; a club called Tide might get light moving under shallow water.
There is no menu of styles to pick from.

When the job starts, `cardConceptFor`
(`packages/api/src/services/brand/card-concept.ts`) writes the club's
**concept** from what Duna knows: name, tagline, about text, place, kind of
volleyball, colours, the person's own words, and, to look at, the logo, the
club page picture and the chosen media. It has three parts:

- the **idea**, one plain sentence shown beside the result;
- the **picture**: one abstract surface, pattern or material;
- the **light**: what slowly brightens, fades or drifts in it.

The writer is a model with no tools. Everything it reads is one JSON field
labelled as untrusted data, and what it writes is cleaned and capped. If it
cannot open the pictures it tries once more without them; if there is no
model or no answer in 20 seconds, a plain concept is made from the club's
name, place and tagline, so a request is never held up. The concept is kept
in the request's `brand_snapshot`. (`motion_style` is from the first
version's four fixed scenes; new rows all hold one value.)

The club page picture is an address somebody typed, so it must pass the same
public-address check as club setup, and Duna's servers never open it.

### The fixed direction

`composeCardBackgroundRequest` (`packages/api/src/services/brand/direction.ts`)
makes two requests, because a loop starts from a picture: the opening
picture, then the movement in it. Each starts with Duna's direction,
verbatim (`CARD_PICTURE_DIRECTION`, `CARD_MOTION_DIRECTION`), then the
club's concept, and ends with: _if anything after the direction conflicts
with it, follow the direction at the top._ The direction fixes what is the
same on every card:

- **Abstract.** One surface or pattern that fills the frame. Never a place,
  a court, people, animals, a ball, a net, lettering or a logo.
- **Readable.** The top left and the bottom third stay calm and dark, for
  white text and a large balance.
- **Slow.** One locked-off shot. Light may rise and fade in parts, each
  change taking several seconds; the whole stays about as bright, with no
  flashes. About 10 seconds, no sound.
- **Seamless.** The last frame is the first.
- **Never stretched.** The frame is wide and is cropped to a card.

Reference images are only the media chosen for the request, for material,
palette and light. The logo shapes the concept; it is never handed over to
be drawn.

### Always the same shape

A membership card is 1.586 to 1 everywhere it shows: the wallet, Home, the
profile, the Player app and HQ. A card is never cut down to a strip or
squeezed; where space is short, cards sit in a row to swipe, or overlap as
whole cards in the wallet's stack. The background always covers the card
and is cropped, never stretched, and its scrim is measured on the part a
card shows.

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

### A finished video of the club's own

An owner or admin can also add a video that is already finished (**Add a
finished video**). It works when the video service is not set up, and it is
never counted toward the monthly allowance. The browser takes the opening
frame; `addCardVideo` checks the file from its own bytes, copies it and
adds it to the list as **Ready**, marked "Your own video". A person still has
to publish it, and going back works the same way.

| The file must be | Why                                                               |
| ---------------- | ----------------------------------------------------------------- |
| H.264 MP4        | it plays on every phone                                           |
| 3 to 30 seconds  | a short loop                                                      |
| Up to 12 MB      | over 1.5 MB it does not play by itself on mobile data; HQ says so |
| 640 px or wider  | stays sharp on a card                                             |
| 1.3 to 2 wide    | it is cropped to the card, never stretched; 1142 x 720 fits       |

If the last frame does not match the first, HQ says the video may jump each
time it starts again; it can still be added.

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

All are constants in `packages/api/src/services/brand/limits.ts`. A club's own
finished videos are not requests and are never counted.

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
2. **Connect API key**: paste the API key copied from
   [console.higgsfield.ai](https://console.higgsfield.ai/api-keys) as-is (it is a
   key id and a secret joined by a colon; there is no workspace id). One
   password field, never pre-filled. A `Key ` prefix pasted with it is
   taken off.
3. **Test connection**: one read-only request (it asks for the status of a
   request that does not exist; nothing is generated or charged). 401 means
   refused; "Not refused" means the service answered and did not turn the
   key away; the first real generation is the final proof.
4. Optionally choose the video model (Seedance 2.5, the default; Seedance
   2.0; Kling O3). Write a reason and **Save**. Duna asks first. From the
   next request, card backgrounds, "Improve it", player media and offer
   covers use the saved key.

After saving, the page shows only "ending in" the last four characters,
who saved them and when, and the last successful check. **Replace** changes
the key or the model; **Disconnect** deletes them (asked first) and says whether a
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

| Setting                       | Needed    | For                                                                       |
| ----------------------------- | --------- | ------------------------------------------------------------------------- |
| `PLATFORM_SECRETS_KEY`        | yes, once | Seals what is pasted in Duna Admin › Video service (HQ + Web)             |
| `BLOB_READ_WRITE_TOKEN`       | yes       | Duna Hosting's file storage (already used by every HQ upload)             |
| `CRON_SECRET`                 | yes       | The once-a-minute job (already used by HQ's other jobs)                   |
| `HF_CREDENTIALS`              | fallback  | The API key as copied; used only when nothing is saved in Duna Admin      |
| `HIGGSFIELD_CARD_VIDEO_MODEL` | optional  | The video model; default Seedance 2.5 image-to-video (or set on the page) |
| `HF_API_BASE_URL`             | optional  | The service's address, if it changes (never taken from a form)            |

The kill switch is the feature flag `brand.cardBackgrounds` (on by
default): off, the studio stays visible, nothing is queued and the service
is not called; published backgrounds keep playing.

**How Duna calls the service** (`packages/api/src/higgsfield.ts`, from the
docs at docs.higgsfield.ai, 10 December 2026): `https://api.higgsfield.ai`,
`Authorization: Key <api key>`, an `Idempotency-Key` on every submission.
The opening frame is `POST /marketing-studio/image/flare` (`prompt`,
`image_urls`, `aspect_ratio` 16:9, `resolution`, `quality`,
`enhance_prompt: false`); the loop is the chosen video model with the
frame's public URL as both the first and the last frame and no sound
(Seedance: `image_url`, `end_image_url`, `duration`, `resolution`,
`generate_audio: false`; Kling O3: `first_frame_url`, `last_frame_url`,
`duration`, `sound: "off"`). Status is `GET /requests/<id>/status`;
references go through `POST /files/generate-upload-url`, a PUT to the signed
URL with the returned headers (never the API key), then the `public_url`.
**Not yet exercised against the live service from Duna:** the schemas were
read from the docs, not tried with Duna's account. Watch the first request.
The frame is 16 : 9; the card crops it to 1.586 : 1 (centre).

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
- **Emails and share cards do not carry a club logo** (none of Duna's
  emails draw one today), so the horizontal logo has no email use yet.
- **The Player app's club header draws the square mark only**; there is no
  wide space for a horizontal logo there.
- **A logo from before the slots cannot be adjusted or kept alongside new
  uploads**: saving new logos replaces it (the screen says so).
- **The contrast check needs the browser to read the logo's pixels.** For a
  saved logo that carries its own ground, or one storage will not let the
  page read, no warning is shown.
- **A video as inspiration contributes one frame**, not its motion.
- **Apple and Google Wallet passes** do not carry the background.
- **A club choosing a still, or a piece of the Duna art set**, from HQ (the
  rest of the card designer in `wallet.md` §6).
