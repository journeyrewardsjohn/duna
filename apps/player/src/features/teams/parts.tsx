/**
 * Parts the team screens share: the team's name in the right face, the
 * coaches, a teammate, a practice row and the failure states in words.
 */
import type { ReactNode } from "react";
import { StyleSheet, View } from "react-native";
import {
  EmptyState,
  ErrorState,
  Icon,
  OfflineState,
  Text,
  Title,
  useTheme,
} from "@duna/ui/native";
import { PersonAvatar } from "../../shared/PersonAvatar";
import {
  clockText,
  dayText,
  nameFace,
  type Practice,
  type TeamPage,
} from "./teams-model";
import type { Failure } from "./use-teams";

/**
 * A line that holds the team's name: the one Jost title, or the UI face at
 * the same size when the club's name for the team has a digit.
 */
export function TeamTitle({
  text,
  name,
  size = 30,
  testID,
}: {
  /** The whole line ("You made Tide."). */
  readonly text: string;
  /** The team's name inside it, which decides the face. */
  readonly name: string;
  readonly size?: number;
  readonly testID?: string;
}) {
  const { colors } = useTheme();
  if (nameFace(name) === "ui")
    return (
      <Text
        accessibilityRole="header"
        style={{
          color: colors["on-sf"],
          fontSize: size,
          lineHeight: size * 1.2,
        }}
        testID={testID}
        variant="phone-title"
      >
        {text}
      </Text>
    );
  return (
    <Title
      accessibilityRole="header"
      size={size}
      style={{ color: colors["on-sf"] }}
      testID={testID}
    >
      {text}
    </Title>
  );
}

/** A coach: avatar, name and role, on a dark ground. */
export function CoachLine({
  name,
  role,
  size = 44,
}: {
  readonly name: string;
  readonly role: string;
  readonly size?: number;
}) {
  const { colors } = useTheme();
  return (
    <View accessibilityLabel={`${name}, ${role}`} accessible style={styles.row}>
      <PersonAvatar name={name} size={size} />
      <View style={styles.flex}>
        <Text
          style={{ color: colors["on-sf"] }}
          variant="phone-body"
          weight={600}
        >
          {name}
        </Text>
        <Text style={{ color: colors["on-sf-muted"] }} variant="phone-meta">
          {role}
        </Text>
      </View>
    </View>
  );
}

export function coachLines(
  team: Pick<TeamPage, "headCoach" | "assistants">,
): readonly { readonly name: string; readonly role: string }[] {
  return [
    ...(team.headCoach
      ? [{ name: team.headCoach.displayName, role: "Head coach" }]
      : []),
    ...team.assistants.map((assistant) => ({
      name: assistant.displayName,
      role: "Assistant coach",
    })),
  ];
}

/** A teammate in the reveal's grid: avatar and first name. */
export function MateTile({
  mate,
  width,
}: {
  readonly mate: TeamPage["players"][number];
  readonly width: number;
}) {
  const { colors } = useTheme();
  const first = mate.displayName.split(/\s+/)[0] ?? mate.displayName;
  return (
    <View
      accessibilityLabel={mate.displayName}
      accessible
      style={[styles.mate, { width }]}
    >
      <PersonAvatar
        name={mate.displayName}
        photoUrl={mate.avatarUrl}
        size={44}
      />
      <Text
        numberOfLines={1}
        style={{ color: colors["on-sf"] }}
        variant="phone-meta"
      >
        {first}
      </Text>
    </View>
  );
}

/** A practice: day and time in its own timezone, and where. */
export function PracticeRow({
  practice,
  onSurface = false,
  testID,
}: {
  readonly practice: Practice;
  readonly onSurface?: boolean;
  readonly testID?: string;
}) {
  const { colors, tokens } = useTheme();
  const ink = onSurface ? colors["on-sf"] : colors.text;
  const soft = onSurface ? colors["on-sf-muted"] : colors["text-2"];
  const day = dayText(practice.startsAt, practice.timezone);
  const time = `${clockText(practice.startsAt, practice.timezone)} to ${clockText(practice.endsAt, practice.timezone)}`;
  return (
    <View
      accessibilityLabel={`${practice.title}, ${day}, ${time}${practice.venueName ? `, ${practice.venueName}` : ""}`}
      accessible
      style={[styles.row, { minHeight: 56, gap: tokens.space["3"] }]}
      testID={testID}
    >
      <Icon color={ink} name="schedule" size="control" />
      <View style={styles.flex}>
        <Text style={{ color: ink }} variant="phone-body" weight={600}>
          {day}
        </Text>
        <Text style={{ color: soft }} variant="phone-meta">
          {[time, practice.venueName].filter(Boolean).join(" · ")}
        </Text>
      </View>
    </View>
  );
}

/** A failed read, in words: offline, gone, or an error with its reference. */
export function FailureState({
  failure,
  onRetry,
  what,
  missing,
}: {
  readonly failure: Failure;
  readonly onRetry: () => void;
  /** "your result". */
  readonly what: string;
  /** What to say when the thing is not there for this person. */
  readonly missing: { readonly title: string; readonly text: string };
}) {
  if (failure.kind === "offline") return <OfflineState onRetry={onRetry} />;
  if (failure.kind === "missing")
    return <EmptyState text={missing.text} title={missing.title} />;
  return (
    <ErrorState
      onRetry={onRetry}
      reference={failure.reference}
      text={`We couldn't load ${what}.`}
      title="That didn't load"
    />
  );
}

/** A labelled block on the reading ground. */
export function Block({
  title,
  children,
  testID,
}: {
  readonly title: string;
  readonly children: ReactNode;
  readonly testID?: string;
}) {
  const { tokens } = useTheme();
  return (
    <View style={{ gap: tokens.space["3"] }} testID={testID}>
      <Text accessibilityRole="header" variant="phone-heading">
        {title}
      </Text>
      {children}
    </View>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1, minWidth: 0 },
  row: { flexDirection: "row", alignItems: "center", gap: 12 },
  mate: { alignItems: "center", gap: 6 },
});
