/**
 * One conversation, server-rendered: its messages (text, the cards a club
 * or Duna can attach, files) and what the person may answer on a card. The
 * server decides what is in it; nothing here is logged.
 */
import type {
  ConversationMessage,
  MessageWidget,
} from "@duna/messaging-client";
import { Avatar, Button, Chip, Icon, type IconName } from "@duna/ui/tideline";
import type { ReactNode } from "react";
import { CardAction } from "./card-action";
import { LocalTime } from "./thread-client";

const cardTime = new Intl.DateTimeFormat("en", {
  weekday: "short",
  month: "short",
  day: "numeric",
  hour: "numeric",
  minute: "2-digit",
});
const messageTime = new Intl.DateTimeFormat("en", {
  hour: "numeric",
  minute: "2-digit",
});

function CardRow({
  icon,
  title,
  detail,
  action,
}: {
  readonly icon: IconName;
  readonly title: string;
  readonly detail?: ReactNode;
  readonly action?: ReactNode;
}) {
  return (
    <div className="ms-card">
      <Icon className="ms-card__icon" name={icon} />
      <div className="ms-card__text">
        <b>{title}</b>
        {detail ? <span className="td-meta">{detail}</span> : null}
      </div>
      {action ? <div className="ms-card__action">{action}</div> : null}
    </div>
  );
}

function MessageCard({
  conversationId,
  index,
  messageId,
  widget,
}: {
  readonly conversationId: string;
  readonly index: number;
  readonly messageId: string;
  readonly widget: MessageWidget;
}) {
  switch (widget.kind) {
    case "schedule-change":
      return (
        <CardRow
          action={
            widget.acknowledgementRequired ? (
              <CardAction
                actionId={`schedule-change:${index}:acknowledge`}
                actionType="acknowledge"
                conversationId={conversationId}
                icon={<Icon name="check" />}
                messageId={messageId}
              >
                Got it
              </CardAction>
            ) : undefined
          }
          detail={
            <span className="td-num">
              {cardTime.format(new Date(widget.startsAt))}
            </span>
          }
          icon="schedule"
          title={widget.title}
        />
      );
    case "payment-request":
      return (
        <CardRow
          action={
            <Button href={widget.paymentPath} size="sm" variant="secondary">
              Review
            </Button>
          }
          detail={
            <span className="td-num">
              {new Intl.NumberFormat("en", {
                style: "currency",
                currency: widget.currency,
              }).format(widget.amountMinor / 100)}
            </span>
          }
          icon="pay"
          title={widget.title}
        />
      );
    case "form-request":
      return (
        <CardRow
          action={
            <Button href={widget.formPath} size="sm" variant="secondary">
              Open
            </Button>
          }
          detail={widget.description}
          icon="waiver"
          title={widget.title}
        />
      );
    case "score-update":
      return (
        <div className="ms-card ms-card--score">
          <Icon className="ms-card__icon" name="score" />
          <div className="ms-card__text">
            <b>{widget.title}</b>
            {widget.status === "scheduled" ? (
              <span className="td-meta">
                {widget.homeLabel} and {widget.awayLabel} · Scheduled
              </span>
            ) : (
              <span className="ms-score">
                <span>{widget.homeLabel}</span>
                <b className="td-num">{widget.homeScore}</b>
                <span className="td-meta">
                  {widget.status === "final" ? "Final" : "In play"}
                </span>
                <b className="td-num">{widget.awayScore}</b>
                <span>{widget.awayLabel}</span>
              </span>
            )}
          </div>
        </div>
      );
    case "quick-actions":
      return (
        <div className="ms-card ms-card--stack">
          {widget.title ? <b>{widget.title}</b> : null}
          <div className="ms-card__choices">
            {widget.actions.map((action) => (
              <CardAction
                actionId={action.id}
                actionType="quick-action"
                conversationId={conversationId}
                key={action.id}
                messageId={messageId}
              >
                {action.label}
              </CardAction>
            ))}
          </div>
        </div>
      );
    case "poll": {
      const totalVotes = widget.options.reduce(
        (total, option) => total + (option.voteCount ?? 0),
        0,
      );
      return (
        <div className="ms-card ms-card--stack">
          <div className="ms-card__head">
            <Icon className="ms-card__icon" name="sort" />
            <div className="ms-card__text">
              <b>{widget.title}</b>
              <span className="td-meta">
                {widget.allowMultipleAnswers
                  ? "Choose one or more"
                  : "Choose one"}
                {widget.closed ? " · Poll ended" : ""}
              </span>
            </div>
          </div>
          <ul className="ms-poll">
            {widget.options.map((option) => {
              const votes = option.voteCount ?? 0;
              const share = totalVotes
                ? Math.round((votes / totalVotes) * 100)
                : null;
              return (
                <li key={option.id}>
                  <CardAction
                    actionId={`poll:${index}:${option.id}`}
                    actionType="poll-vote"
                    conversationId={conversationId}
                    disabled={widget.closed === true}
                    icon={option.selected ? <Icon name="check" /> : undefined}
                    messageId={messageId}
                    pressed={option.selected === true}
                  >
                    {option.label}
                  </CardAction>
                  <p className="td-meta ms-poll__count">
                    <span className="td-num">{votes}</span> vote
                    {votes === 1 ? "" : "s"}
                    {share === null ? "" : " · "}
                    {share === null ? null : (
                      <span className="td-num">{share}%</span>
                    )}
                    {option.selected ? " · Your choice" : ""}
                    {option.voterNames?.length
                      ? ` · ${option.voterNames.join(", ")}`
                      : ""}
                  </p>
                </li>
              );
            })}
          </ul>
          <p className="td-meta">
            <span className="td-num">{widget.totalVoters ?? 0}</span> voter
            {widget.totalVoters === 1 ? "" : "s"}
          </p>
        </div>
      );
    }
    default:
      return (
        <CardRow
          action={
            "action" in widget && widget.action ? (
              <Button href={widget.action.href} size="sm" variant="secondary">
                {widget.action.label}
              </Button>
            ) : undefined
          }
          detail={"detail" in widget ? widget.detail : undefined}
          icon="trophy"
          title={widget.title}
        />
      );
  }
}

function megabytes(byteSize: number): string {
  return (byteSize / (1024 * 1024)).toFixed(1);
}

export function ThreadMessage({
  message,
  mine,
}: {
  readonly message: ConversationMessage;
  readonly mine: boolean;
}) {
  return (
    <article className="ms-message" data-mine={mine ? "" : undefined}>
      {mine ? null : (
        <Avatar
          decorative
          name={message.sender.displayName}
          size="sm"
          src={message.sender.avatarUrl}
        />
      )}
      <div className="ms-message__body">
        <p className="ms-message__from">
          {mine ? (
            <span className="td-sr">You</span>
          ) : (
            message.sender.displayName
          )}
        </p>
        <div className="ms-bubble">
          {message.body ? (
            <p className="ms-bubble__text">{message.body}</p>
          ) : null}
          {message.widgets.map((widget, index) => (
            <MessageCard
              conversationId={message.conversationId}
              index={index}
              key={`${message.id}:${index}`}
              messageId={message.id}
              widget={widget}
            />
          ))}
          {message.attachments.map((attachment) =>
            attachment.kind === "image" && attachment.downloadUrl ? (
              <a
                className="ms-attachment ms-attachment--image"
                href={attachment.downloadUrl}
                key={attachment.id}
                rel="noreferrer"
                target="_blank"
              >
                <img
                  alt={attachment.fileName}
                  loading="lazy"
                  src={attachment.downloadUrl}
                />
                <span className="td-meta">{attachment.fileName}</span>
              </a>
            ) : attachment.downloadUrl ? (
              <a
                className="ms-attachment"
                href={attachment.downloadUrl}
                key={attachment.id}
                rel="noreferrer"
                target="_blank"
              >
                <Icon
                  name={attachment.kind === "video" ? "media-play" : "waiver"}
                />
                <span className="ms-card__text">
                  <b>{attachment.fileName}</b>
                  <span className="td-meta">
                    <span className="td-num">
                      {megabytes(attachment.byteSize)} MB
                    </span>{" "}
                    · Open on demand
                  </span>
                </span>
              </a>
            ) : (
              <span className="ms-attachment" key={attachment.id}>
                <Icon name="waiver" />
                <span className="ms-card__text">
                  <b>{attachment.fileName}</b>
                  <span className="td-meta">
                    Private while safety review finishes
                  </span>
                </span>
              </span>
            ),
          )}
        </div>
        <p className="ms-message__time td-meta">
          <LocalTime
            serverLabel={messageTime.format(new Date(message.createdAt))}
            value={message.createdAt}
          />
          {message.status === "screening" ? (
            <Chip kind="status" tone="info">
              Safety check
            </Chip>
          ) : null}
        </p>
      </div>
    </article>
  );
}
