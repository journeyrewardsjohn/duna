"use client";

import {
  Button,
  Checkbox,
  Field,
  Input,
  Notice,
  NumberInput,
  Select,
  Switch,
  Textarea,
  useConfirm,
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
import {
  divisionLive,
  entryRuleOf,
  entryRuleWords,
  liveOf,
  spectatorCourtsOf,
  spectatorCourtsWords,
  streamsOf,
} from "./studio-live";
import {
  EntryRuleEditor,
  LiveInfoNotice,
  ScoreAccessChoice,
  StreamSettingChoice,
} from "./studio-live-parts";
import { Group, Spot, type StepProps } from "./studio-parts";

/**
 * Step 5: registration. When entries open and close, the waitlist, your
 * approval, the refund rule, the low-attendance rule, the waivers and
 * policies entrants accept, who can enter (everyone or the club's members;
 * a division can have its own rule), who may keep score, and whether
 * spectators see court numbers (each change asks once and says what it does).
 */
export function RegistrationStep({
  draft,
  update,
  context,
  errorOf,
  liveInfo,
  onGo,
}: StepProps & {
  readonly onGo: (step: StudioStep, field?: string) => void;
}) {
  const rules = draft.rules;
  const live = liveOf(draft);
  const confirm = useConfirm();
  const courtsShown = spectatorCourtsOf(live);
  const setCourtsShown = (visible: boolean) =>
    void confirm
      .run({
        tier: "confirm",
        title: visible
          ? "Show court numbers to spectators?"
          : "Hide court numbers from spectators?",
        description: spectatorCourtsWords(visible),
        affected:
          "Stored when you save this event. Nobody is sent a message. You can change it again here or on the event-day desk.",
        verb: visible ? "Show court numbers" : "Hide court numbers",
        cancelLabel: "Keep it as it is",
        agentConfirm: `${visible ? "Shows" : "Hides"} court numbers for signed-out visitors of this event`,
        perform: async () => visible,
      })
      .then((outcome) => {
        if (outcome.status !== "done") return;
        update((current) => ({
          ...current,
          live: { ...liveOf(current), spectatorCourts: outcome.result },
        }));
      });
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
        {draft.divisions.some((division) => division.teamFormat !== "solo") ? (
          <Notice title="Teams have to be complete by then" tone="info">
            {`Players pay first and add teammates after. A team counts once every teammate has accepted and every spot is paid. Any team still incomplete when entries close (${draft.registrationClosesAt ? wallWords(draft.registrationClosesAt) : wallWords(draft.startsAt)}) is withdrawn automatically, everything paid on it is refunded, and its players are told. Players see this deadline at checkout and on their invitations.`}
          </Notice>
        ) : null}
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

      <Group
        description="The event's rule. A division can have its own, under More in Divisions."
        title="Who can enter"
      >
        <Spot field="live.entry">
          <EntryRuleEditor
            info={liveInfo}
            name="this event"
            onChange={(entry) =>
              update((current) => ({
                ...current,
                live: { ...liveOf(current), entry },
              }))
            }
            rule={live.entry}
          />
        </Spot>
        <ul className="ev-setup__who">
          {draft.divisions.map((division, index) => (
            <li key={division.key}>
              <strong>{division.name.trim() || `Division ${index + 1}`}</strong>
              <span className="ev-quiet">
                {[
                  GENDER_WORDS[division.gender],
                  limitsWords(division),
                  entryRuleWords(
                    entryRuleOf(live, division.key),
                    liveInfo.memberships,
                  ),
                ]
                  .filter((word) => word !== "Anyone")
                  .join(" · ")}
                {divisionLive(live, division.key).entry
                  ? " (its own rule)"
                  : ""}
              </span>
            </li>
          ))}
        </ul>
        <div className="ev-actions">
          <Button onClick={() => onGo("divisions")} size="sm" variant="ghost">
            Change a division in Divisions
          </Button>
        </div>
      </Group>

      <Group
        description="Applies to every match of the event. On the event-day desk the club can take over, remove a scorekeeper or lock a match to staff."
        title="Who may keep score"
      >
        <Spot field="live.scoreAccess">
          <ScoreAccessChoice
            onChange={(scoreAccess) =>
              update((current) => ({
                ...current,
                live: { ...liveOf(current), scoreAccess },
              }))
            }
            value={live.scoreAccess}
          />
        </Spot>
        <p className="ev-quiet">
          A final score from club staff or the officiating team stands at once.
          One from a player or a member waits for the other team or the desk.
          The team that officiates a match is assigned on the event-day desk,
          once the draw is made.
        </p>
      </Group>
      <Group
        description="People can attach a live stream or a video link to a match, and everyone can watch it from the match. Links are accepted from the services Duna allows. You can remove any stream on the event-day desk."
        title="Streams on matches"
      >
        <Spot field="live.streams">
          <StreamSettingChoice
            onChange={(streams) =>
              update((current) => ({
                ...current,
                live: { ...liveOf(current), streams },
              }))
            }
            value={streamsOf(live)}
          />
        </Spot>
        <p className="ev-quiet">
          Every stream records who added it. On a junior match the same rule
          applies: a person who is not playing, not a guardian and not the club
          must hold Duna Premium.
        </p>
      </Group>
      <Group
        description="Players, their guardians and your staff always see which court a match is on. This is about everyone else who opens the event's public page."
        title="Court numbers for spectators"
      >
        <Spot field="live.spectatorCourts">
          <Switch
            checked={courtsShown}
            description={
              courtsShown
                ? "On: anyone with the link sees which court a match is on."
                : "Off: only players, guardians and staff see which court a match is on."
            }
            label="Spectators see court numbers"
            onCheckedChange={(checked) => setCourtsShown(Boolean(checked))}
          />
        </Spot>
      </Group>
      <LiveInfoNotice info={liveInfo} />
      {confirm.dialog}
    </div>
  );
}
