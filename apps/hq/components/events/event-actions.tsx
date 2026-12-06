"use client";

import { Icon } from "@duna/ui/icons";
import { report } from "@duna/observability";
import {
  Button,
  ConfirmSlot,
  Dialog,
  DialogActions,
  DialogClose,
  DialogContent,
  Field,
  Notice,
  RadioGroup,
  RadioOption,
  Textarea,
  useConfirm,
} from "@duna/ui/tideline";
import { useRouter } from "next/navigation";
import { useState } from "react";
import {
  entrantsLinkAction,
  messageEntrantsAction,
} from "@/app/(next)/(hq)/events/actions";
import { unwrap } from "../money/money-action-result";
import { EventMoreMenu } from "./event-more";
import type { EventCapabilities } from "./events-capabilities";
import type { EventPermissions, EventStatus, NextStep } from "./events-model";
import type { EventMoreItem } from "./stage-model";

export const failed = (event: string) => (error: unknown) =>
  void report(error, { event });

/** Short lines inside a confirmation's sentence (which is one paragraph). */
export function Lines({ items }: { readonly items: readonly string[] }) {
  return (
    <span className="ev-lines">
      {items.map((item) => (
        <span key={item}>{item}</span>
      ))}
    </span>
  );
}

interface HeaderView {
  readonly id: string;
  readonly title: string;
  readonly next: NextStep;
  readonly divisions: number;
  readonly entries: number;
  readonly status: EventStatus;
  readonly attendees: readonly { hasPhone: boolean; hasEmail: boolean }[];
  readonly timeZone: string;
}

/**
 * The open event's header actions: Message entrants and the public page
 * everywhere; on Overview, when the event's stage has no action of its own
 * (a finished or simple event), the place to go next. The stage's action
 * is under the header (`event-stages.tsx`); the steps beside it (Publish
 * schedule, Finish event, Confirm results, Reopen results, Unpublish) are
 * also in the More menu here, for the roles the stage header offers them to.
 */
export function EventHeaderActions({
  view,
  permissions,
  capabilities,
  primary,
  publicUrl,
  more = [],
}: {
  readonly view: HeaderView;
  /** What the stage header offers beside its next action, for this role. */
  readonly more?: readonly EventMoreItem[];
  readonly permissions: EventPermissions;
  readonly capabilities: EventCapabilities;
  readonly primary: boolean;
  readonly publicUrl?: string;
}) {
  return (
    <>
      {publicUrl ? (
        <Button
          href={publicUrl}
          rel="noreferrer"
          target="_blank"
          variant="ghost"
        >
          Public page
        </Button>
      ) : null}
      {(permissions.change || permissions.message) &&
      view.attendees.length > 0 ? (
        <MessageEntrants
          capabilities={capabilities}
          eventId={view.id}
          people={view.attendees}
          title={view.title}
        />
      ) : null}
      {primary ? <NextStepButton view={view} /> : null}
      <EventMoreMenu
        facts={{ id: view.id, title: view.title, timeZone: view.timeZone }}
        items={more}
      />
    </>
  );
}

/** Where to go when the event's stage has no action of its own. */
function NextStepButton({ view }: { readonly view: HeaderView }) {
  const router = useRouter();
  const next = view.next;
  if (next.kind === "none") return null;
  return (
    <Button
      href={`/events/${view.id}/${next.tab}`}
      onClick={(event) => {
        event.preventDefault();
        router.push(`/events/${view.id}/${next.tab}`);
      }}
      variant="primary"
    >
      {next.label}
    </Button>
  );
}

/**
 * Message entrants. Until Duna sends to an event's entrants itself (a
 * switch), the person's own Messages or email app opens with the entrants
 * who gave a number or an address, after they confirm. Nothing is sent
 * from Duna, and contact details are read only at that moment.
 */
export function MessageEntrants({
  eventId,
  title,
  people,
  capabilities,
}: {
  readonly eventId: string;
  readonly title: string;
  readonly people: readonly { hasPhone: boolean; hasEmail: boolean }[];
  readonly capabilities: EventCapabilities;
}) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [channel, setChannel] = useState<"sms" | "email" | "duna">(
    capabilities.messageEntrants ? "duna" : "sms",
  );
  const [body, setBody] = useState(`A quick update about ${title}: `);
  const inline = useConfirm({ presentation: "inline" });
  const phones = people.filter((person) => person.hasPhone).length;
  const emails = people.filter((person) => person.hasEmail).length;
  const reach =
    channel === "duna" ? people.length : channel === "sms" ? phones : emails;
  const left = people.length - reach;
  return (
    <>
      <Button
        icon={<Icon name="message" size="control" />}
        onClick={() => setOpen(true)}
        variant="secondary"
      >
        Message entrants
      </Button>
      <Dialog {...inline.hostProps} onOpenChange={setOpen} open={open}>
        <DialogContent
          description={`${people.length} ${people.length === 1 ? "entrant" : "entrants"} in ${title}.`}
          title="Message entrants"
        >
          <ConfirmSlot confirm={inline}>
            <div className="ev-form">
              <RadioGroup
                aria-label="How to send it"
                onValueChange={(value) => setChannel(value as typeof channel)}
                value={channel}
              >
                {capabilities.messageEntrants ? (
                  <RadioOption
                    description="Duna drafts it for every entrant. You review and send it in the Inbox."
                    label="Send through Duna"
                    value="duna"
                  />
                ) : null}
                <RadioOption
                  description={`Opens your Messages app with ${phones} ${phones === 1 ? "number" : "numbers"}. You send it.`}
                  disabled={phones === 0}
                  label="Text message from your phone"
                  value="sms"
                />
                <RadioOption
                  description={`Opens your email with ${emails} ${emails === 1 ? "address" : "addresses"}, hidden from each other. You send it.`}
                  disabled={emails === 0}
                  label="Email from your account"
                  value="email"
                />
              </RadioGroup>
              <Field label="Message">
                <Textarea
                  maxLength={1_000}
                  onChange={(event) => setBody(event.target.value)}
                  rows={4}
                  value={body}
                />
              </Field>
              {left > 0 && channel !== "duna" ? (
                <Notice tone="info">
                  {left} {left === 1 ? "entrant has" : "entrants have"} no{" "}
                  {channel === "sms" ? "phone number" : "email address"} on file
                  and won't get this.
                </Notice>
              ) : null}
            </div>
            <DialogActions>
              <DialogClose>Cancel</DialogClose>
              <Button
                disabled={body.trim().length < 2 || reach === 0}
                onClick={() =>
                  void inline
                    .run<unknown>(
                      channel === "duna"
                        ? {
                            tier: "confirm",
                            title: `Draft this for ${reach} ${reach === 1 ? "entrant" : "entrants"}?`,
                            description: body.trim(),
                            affected: `Everyone entered in ${title}. Nothing is sent yet: the draft opens as a Send review in the Inbox, where you send it. Consent, quiet hours and the guardian rule apply there.`,
                            verb: "Create the Send review",
                            agentConfirm: `Drafts a message to ${reach} entrants of ${title} for review in the Inbox`,
                            perform: async ({ idempotencyKey }) =>
                              unwrap(
                                await messageEntrantsAction({
                                  sessionId: eventId,
                                  body,
                                  idempotencyKey,
                                }),
                              ),
                            success: "The Send review is in the Inbox",
                            report: failed("hq.events.message_failed"),
                          }
                        : {
                            tier: "confirm",
                            title: `Open ${channel === "sms" ? "a text" : "an email"} to ${reach} ${reach === 1 ? "entrant" : "entrants"}?`,
                            description: `Your ${channel === "sms" ? "Messages" : "email"} app opens with their ${channel === "sms" ? "numbers" : "addresses"} and your message. Nothing is sent until you send it there.`,
                            affected: `${reach} of ${people.length} entrants.`,
                            verb:
                              channel === "sms"
                                ? "Open in Messages"
                                : "Open in email",
                            agentConfirm: `Opens the person's own app to message ${reach} entrants`,
                            perform: async () => {
                              const link = unwrap(
                                await entrantsLinkAction({
                                  sessionId: eventId,
                                  channel,
                                  body,
                                }),
                              );
                              window.location.href = link.href;
                              return link;
                            },
                            report: failed("hq.events.message_link_failed"),
                          },
                    )
                    .then((outcome) => {
                      if (outcome.status !== "done") return;
                      setOpen(false);
                      if (channel === "duna") router.push("/inbox");
                    })
                }
                variant="primary"
              >
                Review
              </Button>
            </DialogActions>
          </ConfirmSlot>
        </DialogContent>
      </Dialog>
    </>
  );
}
