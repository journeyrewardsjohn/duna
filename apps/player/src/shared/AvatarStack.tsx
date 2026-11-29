/**
 * The people on a plan, overlapping (M-P8): up to `max` avatars (photo or
 * the designed initials mark), the signed-in person ringed, and a "+N" disc
 * for the rest. Each avatar sits on a ring of the ground it is drawn on, so
 * the overlap reads on Salt and on a band. Decorative: the row beside it
 * says who is there in words.
 */
import { StyleSheet, View } from "react-native";
import { Text, useTheme } from "@duna/ui/native";
import { PersonAvatar } from "./PersonAvatar";

export interface StackPerson {
  readonly id: string;
  readonly name: string;
  readonly photoUrl?: string;
  readonly me?: boolean;
}

export function AvatarStack({
  people,
  size = 32,
  max = 4,
  ground,
}: {
  readonly people: readonly StackPerson[];
  readonly size?: number;
  readonly max?: number;
  /** The colour behind the stack (the separating ring). */
  readonly ground: string;
}) {
  const { colors } = useTheme();
  const shown = people.slice(0, max);
  const rest = people.length - shown.length;
  const overlap = Math.round(size * 0.22);
  return (
    <View
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      style={styles.row}
    >
      {shown.map((person, index) => (
        <View
          key={person.id}
          style={[
            styles.slot,
            {
              marginLeft: index === 0 ? 0 : -overlap,
              borderRadius: (size + 4) / 2,
              borderColor: ground,
              backgroundColor: ground,
              zIndex: shown.length - index,
            },
          ]}
        >
          <PersonAvatar
            name={person.name}
            photoUrl={person.photoUrl}
            ring={Boolean(person.me)}
            size={size}
          />
        </View>
      ))}
      {rest > 0 ? (
        <View
          style={[
            styles.slot,
            styles.more,
            {
              marginLeft: -overlap,
              width: size + 4,
              height: size + 4,
              borderRadius: (size + 4) / 2,
              borderColor: ground,
              backgroundColor: colors["surface-sunken"],
            },
          ]}
        >
          <Text
            maxFontSizeMultiplier={1.2}
            tabular
            variant="micro"
            weight={600}
          >
            {`+${rest}`}
          </Text>
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: "row", alignItems: "center" },
  slot: { borderWidth: 2 },
  more: { alignItems: "center", justifyContent: "center" },
});
