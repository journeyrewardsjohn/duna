/**
 * Duna Rating notices: a result changed by Duna, a result voided, a whole
 * level reached. Each is an in-app message and a push to the player app,
 * with copies to a junior's verified guardians.
 *
 * - A demo club's sample people and reserved addresses get nothing
 *   (`isSuppressedRecipient`).
 * - Quiet hours hold back the push; the in-app message stands.
 * - A junior with no verified guardian is not messaged directly.
 * - Without push credentials the push row is recorded `not-configured` and
 *   no provider call is made. Logs carry counts and kinds, never text.
 */
import {
  getDatabase,
  messages,
  messagingPushDevices,
  people,
  personChannelPreferences,
} from "@duna/db";
import { log, report } from "@duna/observability";
import { and, eq, inArray, isNull } from "drizzle-orm";
import { isSuppressedRecipient } from "../../demo-workspaces";
import {
  sendExpoPushMessages,
  type ExpoPushMessage,
} from "../../messaging-notifications";
import { providerStatus } from "../../provider-readiness";
import { isWithinQuietHours } from "../concierge/channel-choice";
import { verifiedGuardiansOf } from "../live/courts";

export type DunaRatingNoticeKind =
  | "duna-rating-result-corrected"
  | "duna-rating-result-voided"
  | "duna-rating-level-up";

export interface DunaRatingNotice {
  /** The player the notice is about. */
  readonly personId: string;
  readonly kind: DunaRatingNoticeKind;
  readonly title: string;
  readonly body: string;
  /** Opened from the push: a match, or the rating page. */
  readonly deepLink: string;
  readonly collapseId: string;
}

export interface DunaRatingNoticeSummary {
  readonly inApp: number;
  readonly pushed: number;
  readonly held: number;
}

/** Formats a Duna Rating for words: two decimals. */
export function ratingWords(value: number): string {
  return value.toFixed(2);
}

/** "21-18, 19-21, 15-12" */
export function scoreWords(
  sets: readonly { readonly a: number; readonly b: number }[],
): string {
  return sets.map((set) => `${set.a}-${set.b}`).join(", ");
}

export async function sendDunaRatingNotices(input: {
  readonly notices: readonly DunaRatingNotice[];
  readonly now: Date;
}): Promise<DunaRatingNoticeSummary> {
  const database = getDatabase();
  const wanted: DunaRatingNotice[] = [];
  for (const notice of input.notices) {
    if (await isSuppressedRecipient({ personId: notice.personId })) continue;
    wanted.push(notice);
  }
  if (wanted.length === 0) return { inApp: 0, pushed: 0, held: 0 };
  const playerIds = [...new Set(wanted.map((notice) => notice.personId))];
  const personRows = await database
    .select({
      id: people.id,
      isMinor: people.isMinor,
      status: people.status,
    })
    .from(people)
    .where(inArray(people.id, playerIds));
  const personOf = new Map(personRows.map((row) => [row.id, row]));
  const guardians = await verifiedGuardiansOf(
    personRows.filter((row) => row.isMinor).map((row) => row.id),
  );
  const guardiansOf = new Map<string, string[]>();
  for (const row of guardians) {
    guardiansOf.set(row.minorId, [
      ...(guardiansOf.get(row.minorId) ?? []),
      row.guardianId,
    ]);
  }
  // Who receives each notice: the player (adult) or the junior plus their
  // verified guardians.
  const deliveries: {
    notice: DunaRatingNotice;
    to: string[];
    copies: string[];
  }[] = [];
  for (const notice of wanted) {
    const person = personOf.get(notice.personId);
    if (!person || person.status !== "active") continue;
    const copies = person.isMinor ? (guardiansOf.get(person.id) ?? []) : [];
    if (person.isMinor && copies.length === 0) continue;
    deliveries.push({ notice, to: [person.id, ...copies], copies });
  }
  if (deliveries.length === 0) return { inApp: 0, pushed: 0, held: 0 };
  const recipientIds = [...new Set(deliveries.flatMap((entry) => entry.to))];
  const [devices, preferences] = await Promise.all([
    database
      .select({
        personId: messagingPushDevices.personId,
        token: messagingPushDevices.expoPushToken,
      })
      .from(messagingPushDevices)
      .where(
        and(
          inArray(messagingPushDevices.personId, recipientIds),
          eq(messagingPushDevices.app, "player"),
          eq(messagingPushDevices.enabled, true),
          isNull(messagingPushDevices.disabledAt),
        ),
      ),
    database
      .select()
      .from(personChannelPreferences)
      .where(inArray(personChannelPreferences.personId, recipientIds)),
  ]);
  const tokensOf = new Map<string, string[]>();
  for (const device of devices) {
    tokensOf.set(device.personId, [
      ...(tokensOf.get(device.personId) ?? []),
      device.token,
    ]);
  }
  const preferenceOf = new Map(preferences.map((row) => [row.personId, row]));
  const quiet = (personId: string) => {
    const preference = preferenceOf.get(personId);
    return Boolean(
      preference?.quietHoursStart &&
      preference.quietHoursEnd &&
      preference.timezone &&
      isWithinQuietHours(input.now, {
        start: preference.quietHoursStart,
        end: preference.quietHoursEnd,
        timezone: preference.timezone,
      }),
    );
  };
  const pushConfigured = providerStatus("push") !== "not-configured";
  const outgoing: { rowId: string; message: ExpoPushMessage }[] = [];
  const rows: (typeof messages.$inferInsert)[] = [];
  let held = 0;
  for (const { notice, to, copies } of deliveries) {
    rows.push({
      id: crypto.randomUUID(),
      recipientPersonId: notice.personId,
      guardianCopyPersonIds: copies,
      channel: "in-app",
      kind: notice.kind,
      subject: notice.title,
      body: notice.body,
      status: "sent",
      scheduledAt: input.now,
      sentAt: input.now,
    });
    for (const personId of to) {
      const tokens = tokensOf.get(personId) ?? [];
      const rowId = crypto.randomUUID();
      const status = !pushConfigured
        ? "not-configured"
        : tokens.length === 0
          ? "no-device"
          : quiet(personId)
            ? "skipped"
            : "queued";
      if (status === "skipped") held += 1;
      rows.push({
        id: rowId,
        recipientPersonId: personId,
        channel: "push",
        kind: notice.kind,
        subject: notice.title,
        body: notice.body,
        status,
        scheduledAt: input.now,
      });
      if (status !== "queued") continue;
      for (const token of tokens) {
        outgoing.push({
          rowId,
          message: {
            to: token,
            title: notice.title,
            body: notice.body,
            channelId: "default",
            collapseId: notice.collapseId,
            data: {
              type: "duna.rating",
              kind: notice.kind,
              personId: notice.personId,
              deepLink: notice.deepLink,
            },
          },
        });
      }
    }
  }
  await database.insert(messages).values(rows);
  let pushed = 0;
  if (outgoing.length > 0) {
    const sent = new Set<string>();
    const tried = new Set(outgoing.map((entry) => entry.rowId));
    try {
      const outcomes = await sendExpoPushMessages(
        "player",
        outgoing.map((entry) => entry.message),
      );
      outcomes.forEach((outcome, index) => {
        if (outcome.ok) sent.add(outgoing[index]!.rowId);
      });
    } catch (error) {
      report(error, { event: "duna-rating.notices.failed" });
    }
    const failed = [...tried].filter((id) => !sent.has(id));
    if (sent.size > 0) {
      await database
        .update(messages)
        .set({ status: "sent", sentAt: input.now, updatedAt: input.now })
        .where(inArray(messages.id, [...sent]));
    }
    if (failed.length > 0) {
      await database
        .update(messages)
        .set({ status: "failed", updatedAt: input.now })
        .where(inArray(messages.id, failed));
    }
    pushed = sent.size;
  }
  const summary = {
    inApp: deliveries.length,
    pushed,
    held,
  };
  log.info("duna-rating.notices.delivered", {
    ...summary,
    kinds: [...new Set(deliveries.map((entry) => entry.notice.kind))].join(","),
  });
  return summary;
}
