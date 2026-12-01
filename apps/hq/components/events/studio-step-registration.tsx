"use client";

import {
  Button,
  Checkbox,
  Field,
  Input,
  NumberInput,
  Select,
  Switch,
  Textarea,
} from "@duna/ui/tideline";
import { limitsWords } from "./studio-format";
import {
  GENDER_WORDS,
  localKey,
  wallWords,
  type StudioDraft,
  type StudioPolicy,
  type StudioStep,
} from "./studio-model";
import { Group, Spot, type StepProps } from "./studio-parts";

/**
 * Step 5: registration. When entries open and close, the waitlist, your
 * approval, the refund rule, the low-attendance rule, the waivers and
 * policies entrants accept, and who can enter (set per division).
 */
export function RegistrationStep({
  draft,
  update,
  context,
  errorOf,
  onGo,
}: StepProps & {
  readonly onGo: (step: StudioStep, field?: string) => void;
}) {
  const rules = draft.rules;
  const setRules = (change: Partial<StudioDraft["rules"]>) =>
    update((current) => ({
      ...current,
      rules: { ...current.rules, ...change },
    }));
  const setPolicy = (id: string, change: Partial<StudioPolicy>) =>
    update((current) => ({
      ...current,
      policies: current.policies.map((policy) =>
        policy.id === id ? { ...policy, ...change } : policy,
      ),
    }));
  const libraryLeft = context.waivers.filter(
    (waiver) =>
      !draft.policies.some((policy) => policy.waiverDocumentId === waiver.id),
  );
  const addPolicy = (policy: StudioPolicy) =>
    update((current) => ({
      ...current,
      policies: [...current.policies, policy],
    }));
  return (
    <div className="ev-studio__fields">
      <Group title="When entries open and close">
        <div className="ev-form__row">
          <Field label="Entries open, days before">
            <NumberInput
              max={730}
              min={0}
              onValueChange={(value) =>
                setRules({ bookingOpensDays: value ?? 0 })
              }
              value={rules.bookingOpensDays}
            />
          </Field>
          <Spot field="registrationClosesAt">
            <Field
              error={errorOf("registrationClosesAt")}
              hint={`Leave empty to keep entries open until it starts (${wallWords(draft.startsAt)}).`}
              label="Entries close"
              optional
            >
              <Input
                onChange={(event) => {
                  const registrationClosesAt = event.currentTarget.value;
                  update((current) => ({ ...current, registrationClosesAt }));
                }}
                type="datetime-local"
                value={draft.registrationClosesAt}
              />
            </Field>
          </Spot>
          <Field label="Entries close, minutes before">
            <NumberInput
              max={43_200}
              min={0}
              onValueChange={(value) =>
                setRules({ bookingClosesMinutes: value ?? 0 })
              }
              value={rules.bookingClosesMinutes}
            />
          </Field>
        </div>
        <p className="ev-quiet">
          Closing entries is when seeds are set and the draw is made.
        </p>
      </Group>

      <Group title="Waitlist, approval and refunds">
        <div className="ev-studio__switches">
          <Switch
            checked={rules.waitlistEnabled}
            description="When a division is full, people join the line and move up as places open."
            label="Waitlist"
            onCheckedChange={(waitlistEnabled) => setRules({ waitlistEnabled })}
          />
          <Switch
            checked={rules.approvalRequired}
            description="Entries wait for you before they are confirmed."
            label="You approve each entry"
            onCheckedChange={(approvalRequired) =>
              setRules({ approvalRequired })
            }
          />
        </div>
        <div className="ev-form__row">
          <Field label="Refunds">
            <Select
              onValueChange={(value) =>
                value &&
                setRules({
                  refundPolicyMode: value as "refundable" | "non-refundable",
                })
              }
              options={[
                { value: "refundable", label: "Refund if they cancel in time" },
                { value: "non-refundable", label: "No refunds" },
              ]}
              value={rules.refundPolicyMode}
            />
          </Field>
          {rules.refundPolicyMode === "refundable" ? (
            <Field
              hint="Before it starts."
              label="Hours to cancel with a refund"
            >
              <NumberInput
                max={8_760}
                min={0}
                onValueChange={(value) =>
                  setRules({ freeCancellationHours: value ?? 0 })
                }
                value={rules.freeCancellationHours}
              />
            </Field>
          ) : null}
        </div>
        <Switch
          checked={rules.allowLateCancellation}
          description="They can still cancel after that; the money stays with the club."
          label="Allow late cancellation"
          onCheckedChange={(allowLateCancellation) =>
            setRules({ allowLateCancellation })
          }
        />
        <Switch
          checked={rules.autoCancelLowAttendance}
          description="Duna cancels and refunds everyone if too few enter by the deadline."
          label="Cancel if too few enter"
          onCheckedChange={(autoCancelLowAttendance) =>
            setRules({ autoCancelLowAttendance })
          }
        />
        {rules.autoCancelLowAttendance ? (
          <Spot field="minimumAttendance">
            <Field
              error={errorOf("minimumAttendance")}
              label="Fewest entries to run"
            >
              <NumberInput
                max={10_000}
                min={1}
                onValueChange={(value) =>
                  setRules({ minimumAttendance: value ?? 1 })
                }
                value={rules.minimumAttendance}
              />
            </Field>
          </Spot>
        ) : null}
      </Group>

      <Group
        description="Entrants read each waiver to the end and accept it at checkout."
        title="Waivers and policies"
      >
        {draft.policies.length === 0 ? (
          <p className="ev-quiet">No waiver yet.</p>
        ) : null}
        {draft.policies.map((policy, index) => (
          <div
            className="ev-studio__card"
            data-field={`policies.${index}`}
            key={policy.id}
            role="group"
            aria-label={policy.title || `Waiver ${index + 1}`}
          >
            <div className="ev-form__row">
              <Field
                error={errorOf(`policies.${index}`)}
                label={
                  policy.kind === "waiver" ? "Waiver title" : "Policy title"
                }
              >
                <Input
                  disabled={Boolean(policy.waiverDocumentId)}
                  maxLength={120}
                  onChange={(event) =>
                    setPolicy(policy.id, { title: event.currentTarget.value })
                  }
                  value={policy.title}
                />
              </Field>
            </div>
            {policy.waiverDocumentId ? (
              <p className="ev-quiet">
                From your waiver library, as signed today.
              </p>
            ) : (
              <Field hint="Plain text; lists and headings work." label="Text">
                <Textarea
                  autoResize
                  maxLength={50_000}
                  onChange={(event) =>
                    setPolicy(policy.id, {
                      markdown: event.currentTarget.value,
                    })
                  }
                  rows={4}
                  value={policy.markdown}
                />
              </Field>
            )}
            <div className="ev-studio__round-foot">
              <Checkbox
                checked={policy.required}
                label="Required to enter"
                onCheckedChange={(checked) =>
                  setPolicy(policy.id, { required: Boolean(checked) })
                }
              />
              <Button
                onClick={() =>
                  update((current) => ({
                    ...current,
                    policies: current.policies.filter(
                      (candidate) => candidate.id !== policy.id,
                    ),
                  }))
                }
                size="sm"
                variant="ghost"
              >
                Remove
              </Button>
            </div>
          </div>
        ))}
        <div className="ev-actions" data-field="policies">
          {libraryLeft.map((waiver) => (
            <Button
              key={waiver.id}
              onClick={() =>
                addPolicy({
                  id: localKey("library-waiver"),
                  kind: "waiver",
                  title: waiver.title,
                  markdown: waiver.markdown,
                  required: true,
                  requireFullScroll: true,
                  waiverDocumentId: waiver.id,
                  ...(waiver.versionId
                    ? { waiverVersionId: waiver.versionId }
                    : {}),
                  ...(waiver.contentHash
                    ? { waiverContentHash: waiver.contentHash }
                    : {}),
                })
              }
              size="sm"
              variant="secondary"
            >
              Add {waiver.title}
            </Button>
          ))}
          <Button
            onClick={() =>
              addPolicy({
                id: localKey("waiver"),
                kind: "waiver",
                title: "Participation waiver",
                markdown: "",
                required: true,
                requireFullScroll: true,
              })
            }
            size="sm"
            variant="secondary"
          >
            Write a waiver
          </Button>
          <Button
            onClick={() =>
              addPolicy({
                id: localKey("policy"),
                kind: "policy",
                title: "Event policy",
                markdown: "",
                required: true,
                requireFullScroll: false,
              })
            }
            size="sm"
            variant="ghost"
          >
            Write a policy
          </Button>
        </div>
      </Group>

      <Group description="Limits are set per division." title="Who can enter">
        <ul className="ev-setup__who">
          {draft.divisions.map((division, index) => (
            <li key={division.key}>
              <strong>{division.name.trim() || `Division ${index + 1}`}</strong>
              <span className="ev-quiet">
                {[GENDER_WORDS[division.gender], limitsWords(division)]
                  .filter((word) => word !== "Anyone")
                  .join(" · ")}
              </span>
            </li>
          ))}
        </ul>
        <p className="ev-quiet">
          Anyone who fits a division can enter. Entry can&apos;t be limited to
          the club&apos;s members yet.
        </p>
        <div className="ev-actions">
          <Button onClick={() => onGo("divisions")} size="sm" variant="ghost">
            Change limits in Divisions
          </Button>
        </div>
      </Group>
    </div>
  );
}
