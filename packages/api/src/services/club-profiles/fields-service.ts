/** The fields a club adds to its player profiles (owners and managers). */
import {
  clubPlayerProfiles,
  clubPlayerProfileValues,
  clubProfileFields,
  getDatabase,
  getTransactionalDatabase,
} from "@duna/db";
import { log } from "@duna/observability";
import { and, count, eq, isNull, or, sql } from "drizzle-orm";
import type { z } from "zod";
import {
  CLUB_PROFILE_MAX_FIELDS,
  type ClubProfileFields,
  type clubProfileOrderFieldsInputSchema,
  type clubProfileRetireFieldInputSchema,
  type clubProfileSaveFieldInputSchema,
} from "../../contracts/club-profiles";
import {
  audit,
  badRequest,
  conflict,
  forbidden,
  isTrainingManager,
  notFound,
  type TrainingContext,
  type Transaction,
} from "../training-programs/shared";
import { type FieldRow, loadFields, type Shared } from "./shared";

type Kind = ClubProfileFields["fields"][number];

export async function listFields(
  context: TrainingContext,
): Promise<ClubProfileFields> {
  const [fields, counts] = await Promise.all([
    loadFields([context.organizationId], { retired: true }),
    getDatabase()
      .select({
        fieldId: clubPlayerProfileValues.fieldId,
        answers: count(),
      })
      .from(clubPlayerProfileValues)
      .innerJoin(
        clubProfileFields,
        eq(clubProfileFields.id, clubPlayerProfileValues.fieldId),
      )
      .where(eq(clubProfileFields.organizationId, context.organizationId))
      .groupBy(clubPlayerProfileValues.fieldId),
  ]);
  const answers = new Map(counts.map((row) => [row.fieldId, row.answers]));
  return {
    canEdit: isTrainingManager(context.actor),
    fields: fields.map((field) => ({
      id: field.id,
      label: field.label,
      ...(field.help ? { help: field.help } : {}),
      kind: field.kind as Kind["kind"],
      options: field.options,
      ...(field.unit ? { unit: field.unit } : {}),
      filledBy: field.filledBy as Kind["filledBy"],
      audience: field.audience as Kind["audience"],
      retired: Boolean(field.retiredAt),
      answers: answers.get(field.id) ?? 0,
    })),
  };
}

function assertFieldManager(context: TrainingContext): void {
  if (!isTrainingManager(context.actor)) {
    forbidden("Only an owner or a manager can change the profile fields.");
  }
}

async function lockField(
  transaction: Transaction,
  organizationId: string,
  id: string,
): Promise<FieldRow> {
  const [field] = await transaction
    .select()
    .from(clubProfileFields)
    .where(
      and(
        eq(clubProfileFields.id, id),
        eq(clubProfileFields.organizationId, organizationId),
      ),
    )
    .for("update");
  if (!field) notFound("This field was not found.");
  return field;
}

/** Room for one more active field, counted one change at a time. */
async function assertRoom(
  transaction: Transaction,
  organizationId: string,
): Promise<number> {
  await transaction.execute(
    sql`select pg_advisory_xact_lock(hashtext(${`club-profile-fields:${organizationId}`}))`,
  );
  const [row] = await transaction
    .select({
      active: sql<number>`count(*) filter (where ${clubProfileFields.retiredAt} is null)::int`,
      next: sql<number>`coalesce(max(${clubProfileFields.position}), -1)::int + 1`,
    })
    .from(clubProfileFields)
    .where(eq(clubProfileFields.organizationId, organizationId));
  if ((row?.active ?? 0) >= CLUB_PROFILE_MAX_FIELDS) {
    badRequest(
      `A profile has room for ${CLUB_PROFILE_MAX_FIELDS} fields. Retire one first.`,
    );
  }
  return row?.next ?? 0;
}

export async function saveField(
  context: TrainingContext,
  input: z.output<typeof clubProfileSaveFieldInputSchema>,
): Promise<ClubProfileFields> {
  assertFieldManager(context);
  const values = {
    label: input.label,
    help: input.help || null,
    options: input.options,
    unit: input.kind === "number" ? input.unit || null : null,
    filledBy: input.filledBy,
    audience: input.audience,
    updatedAt: context.now,
  };
  await getTransactionalDatabase().transaction(async (tx) => {
    if (!input.id) {
      const position = await assertRoom(tx, context.organizationId);
      const [created] = await tx
        .insert(clubProfileFields)
        .values({
          ...values,
          kind: input.kind,
          organizationId: context.organizationId,
          position,
          createdAt: context.now,
        })
        .returning({ id: clubProfileFields.id });
      await audit(tx, context, {
        action: "club-profile.field.added",
        entityType: "club-profile-field",
        entityId: created!.id,
        after: values,
        reason: `Added the profile field "${input.label}"`,
      });
      return;
    }
    const before = await lockField(tx, context.organizationId, input.id);
    if (before.kind !== input.kind) {
      conflict("A field keeps its type. Retire this one and add a new field.");
    }
    if (before.audience === "staff" && input.audience !== "staff") {
      const [answered] = await tx
        .select({ fieldId: clubPlayerProfileValues.fieldId })
        .from(clubPlayerProfileValues)
        .where(eq(clubPlayerProfileValues.fieldId, before.id))
        .limit(1);
      // Coaches wrote those believing the family would never read them.
      if (answered) {
        conflict(
          "Coaches already wrote staff-only answers here, so it stays staff only. Add a new field to share.",
        );
      }
    }
    const [used] =
      input.kind === "choice"
        ? await tx
            .select({ value: clubPlayerProfileValues.value })
            .from(clubPlayerProfileValues)
            .where(
              and(
                eq(clubPlayerProfileValues.fieldId, before.id),
                sql`not (${clubPlayerProfileValues.value} = any(${sql.param(input.options)}::text[]))`,
              ),
            )
            .limit(1)
        : [];
    if (used) {
      conflict(
        `A player's answer is "${used.value}", so keep that choice in the list.`,
      );
    }
    await tx
      .update(clubProfileFields)
      .set(values)
      .where(eq(clubProfileFields.id, before.id));
    if (before.audience === "public" && input.audience !== "public") {
      await takeOffWebsites(tx, context, before.id);
    }
    await audit(tx, context, {
      action: "club-profile.field.changed",
      entityType: "club-profile-field",
      entityId: before.id,
      before,
      after: values,
      reason: `Changed the profile field "${input.label}"`,
    });
  });
  log.info("club-profiles.field.saved", {
    organizationId: context.organizationId,
    audience: input.audience,
  });
  return listFields(context);
}

export async function retireField(
  context: TrainingContext,
  input: z.output<typeof clubProfileRetireFieldInputSchema>,
): Promise<ClubProfileFields> {
  assertFieldManager(context);
  await getTransactionalDatabase().transaction(async (tx) => {
    if (!input.retired) await assertRoom(tx, context.organizationId);
    const before = await lockField(tx, context.organizationId, input.id);
    if (Boolean(before.retiredAt) === input.retired) return;
    await tx
      .update(clubProfileFields)
      .set({
        retiredAt: input.retired ? context.now : null,
        updatedAt: context.now,
      })
      .where(eq(clubProfileFields.id, before.id));
    if (input.retired) await takeOffWebsites(tx, context, before.id);
    await audit(tx, context, {
      action: input.retired
        ? "club-profile.field.retired"
        : "club-profile.field.restored",
      entityType: "club-profile-field",
      entityId: before.id,
      reason: `${input.retired ? "Retired" : "Restored"} the profile field "${before.label}"`,
    });
  });
  return listFields(context);
}

export async function orderFields(
  context: TrainingContext,
  input: z.output<typeof clubProfileOrderFieldsInputSchema>,
): Promise<ClubProfileFields> {
  assertFieldManager(context);
  await getTransactionalDatabase().transaction(async (tx) => {
    const rows = await tx
      .select({
        id: clubProfileFields.id,
        retiredAt: clubProfileFields.retiredAt,
      })
      .from(clubProfileFields)
      .where(eq(clubProfileFields.organizationId, context.organizationId))
      .for("update");
    const active = rows.filter((row) => !row.retiredAt).map((row) => row.id);
    if (
      new Set(input.ids).size !== input.ids.length ||
      active.length !== input.ids.length ||
      active.some((id) => !input.ids.includes(id))
    ) {
      conflict("The fields changed. Reload the page and try again.");
    }
    for (const [position, id] of input.ids.entries()) {
      await tx
        .update(clubProfileFields)
        .set({ position, updatedAt: context.now })
        .where(eq(clubProfileFields.id, id));
    }
  });
  return listFields(context);
}

/** Drops one field from every website copy and every waiting ask. */
async function takeOffWebsites(
  transaction: Transaction,
  context: TrainingContext,
  fieldId: string,
): Promise<void> {
  const mentions = JSON.stringify({ values: [{ fieldId }] });
  const rows = await transaction
    .select()
    .from(clubPlayerProfiles)
    .where(
      and(
        eq(clubPlayerProfiles.organizationId, context.organizationId),
        isNull(clubPlayerProfiles.leftAt),
        or(
          sql`${clubPlayerProfiles.asked} @> ${mentions}::jsonb`,
          sql`${clubPlayerProfiles.shared} @> ${mentions}::jsonb`,
        ),
      ),
    )
    .orderBy(clubPlayerProfiles.id)
    .for("update");
  const without = (content: Shared | null) =>
    content && {
      ...content,
      values: content.values.filter((item) => item.fieldId !== fieldId),
    };
  for (const row of rows) {
    await transaction
      .update(clubPlayerProfiles)
      .set({
        asked: without(row.asked),
        shared: without(row.shared),
        updatedAt: context.now,
      })
      .where(eq(clubPlayerProfiles.id, row.id));
  }
}
