---
title: "Service Providers"
slug: "subprocessors"
audience: "Players, organizations and anyone reviewing how Duna handles personal information"
summary: "The companies that process personal information for Duna, what each one does, and where."
version: "2027-01-01"
effectiveDate: "2027-01-01"
lastUpdated: "2026-12-24"
---

# Service Providers

> **The short version** (this summary does not replace the list below)
>
> - These companies run parts of Duna for us under contracts that limit how they use information.
> - Duna stores its data in the United States.
> - We give organizations 30 days' notice before adding a new one.

## 1. How to read this list

Each provider processes personal information only to provide its service to Duna. "Core" means Duna uses it for everyone. "With a feature" means it is used only when you or your organization use that feature.

## 2. Providers

| Provider                           | Purpose                                                                                                                               | Data involved                                                                                | When                                                                      |
| ---------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------- |
| WorkOS, Inc.                       | Sign-in, accounts and organization membership                                                                                         | Name, email, sign-in identifiers                                                             | Core                                                                      |
| Stripe, Inc.                       | Payments, payouts, subscriptions, sales tax, in-person card payments, and identity checks for payouts and professional profile claims | Payment, billing, payout and identity data. Stripe keeps ID images; Duna receives the result | Core. Stripe is also an independent business under its own privacy policy |
| Vercel, Inc.                       | Hosting for duna.coach, Duna HQ and club websites, file storage, and routing AI requests to model providers                           | All data the application handles                                                             | Core                                                                      |
| Neon, Inc. (Databricks)            | Database hosting                                                                                                                      | Stored account and service data                                                              | Core                                                                      |
| Cloudflare, Inc.                   | Private storage of video and attachments, live video and playback                                                                     | Video, attachments, viewer connection data                                                   | Core                                                                      |
| Upstash, Inc.                      | Signals that a message has arrived                                                                                                    | Conversation identifiers, no message text                                                    | Core                                                                      |
| Expo (650 Industries, Inc.)        | Push notifications to the Duna apps                                                                                                   | Device push token, notification text                                                         | Core                                                                      |
| Apple Inc.                         | Push notifications, Live Activities, Wallet passes and App Store subscriptions                                                        | Device tokens, pass data, subscription status                                                | With a feature                                                            |
| Mapbox, Inc.                       | Maps                                                                                                                                  | Map views, approximate location                                                              | Core                                                                      |
| Google LLC                         | Place search, travel times and time zones; video meetings for virtual sessions; streaming to a YouTube channel you connect            | Addresses and place searches; meeting attendees; stream details                              | Core for places; the rest with a feature                                  |
| Tomorrow.io                        | Weather for courts and matches                                                                                                        | Venue locations and times                                                                    | Core                                                                      |
| Resend, Inc.                       | Email                                                                                                                                 | Email address, message content                                                               | Core                                                                      |
| Prelude                            | Invitation texts                                                                                                                      | Phone number, the invitation                                                                 | With a feature                                                            |
| Sent.dm                            | Text and WhatsApp messages                                                                                                            | Phone number, message content                                                                | With a feature                                                            |
| Sendblue                           | iMessage and text delivery for adults who connect a number                                                                            | Phone number, message content                                                                | With a feature                                                            |
| OpenAI, L.L.C.                     | AI models for Ask Duna, message safety checks, voice, transcription, reading team lists, and writing                                  | The content of each AI request                                                               | With a feature                                                            |
| Moonshot AI                        | An alternative AI model for Ask Duna                                                                                                  | The content of each AI request                                                               | Only if Duna selects it in place of OpenAI                                |
| LiveKit, Inc.                      | Real-time voice                                                                                                                       | Voice audio, transcripts                                                                     | With a feature                                                            |
| Higgsfield AI                      | Making images and video from reference photos                                                                                         | Reference photos, generated media                                                            | With a feature                                                            |
| Modal Labs, Inc.                   | Computing for video analysis                                                                                                          | Video frames, measurements                                                                   | With a feature                                                            |
| Firecrawl                          | Reading public results pages, and websites an organization points us to                                                               | Public web content                                                                           | With a feature                                                            |
| SerpApi, LLC                       | Looking up a public Instagram profile when a player adds their handle                                                                 | The handle, and the public name and photo                                                    | With a feature                                                            |
| GitHub, Inc.                       | Storing the code and content of club websites                                                                                         | What the club publishes on its site                                                          | With a feature                                                            |
| Functional Software, Inc. (Sentry) | Error reports, so we can fix failures                                                                                                 | Error details with personal data removed, page path, device type                             | When error reporting is turned on                                         |

## 3. Location

Duna stores its data in the United States. Some providers may process limited data in other countries under their own safeguards.

## 4. Changes

We update this page before a new provider starts processing personal information, and notify organization owners who subscribe at least 30 days ahead. Contact legal@duna.coach to subscribe or with questions.
