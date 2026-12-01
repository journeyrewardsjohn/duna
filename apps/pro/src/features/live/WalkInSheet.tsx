/**
 * A walk-in team, entered at the event by a person who runs it (the old
 * tournament desk's "Walk-in"). Choose the division, exactly the division's
 * team size of connected players, and how the entry was settled. It creates
 * a confirmed, audited entry (`addManualDivisionEntry`, unchanged).
 *
 * This is the one place near the event day where an amount is typed: the
 * cash a person took for the entry. Nothing here reads or shows money.
 */
import { useEffect, useMemo, useState } from "react";
import { Pressable, View } from "react-native";
import { Icon, Text, useHaptics, useTheme } from "@duna/ui/native";
import { useProRuntime } from "../../../runtime";
import { Avatar } from "../../shared/Avatar";
import { ConfirmSheet } from "../session/ConfirmSheet";
import { DunaTextInput } from "../session/duna-text";
import { ChoiceChips } from "./parts";
import type { Competition } from "./types";

function amountMinor(value: string): number {
  const amount = Number(value.replace(/[^0-9.]/g, ""));
  return Number.isFinite(amount) ? Math.max(0, Math.round(amount * 100)) : 0;
}

export function WalkInSheet({
  visible,
  onClose,
  onDone,
  competition,
}: {
  readonly visible: boolean;
  readonly onClose: () => void;
  readonly onDone: (note: string) => void;
  readonly competition: Competition | undefined;
}) {
  const { client, workspace } = useProRuntime();
  const { colors, tokens } = useTheme();
  const haptics = useHaptics();
  const divisions = competition?.divisions ?? [];
  const [divisionId, setDivisionId] = useState<string | null>(null);
  const [teamSize, setTeamSize] = useState(2);
  const [chosen, setChosen] = useState<readonly string[]>([]);
  const [payment, setPayment] = useState<"complimentary" | "cash">(
    "complimentary",
  );
  const [cash, setCash] = useState("");
  const [query, setQuery] = useState("");
  useEffect(() => {
    if (!visible) return;
    setDivisionId(divisions[0]?.id ?? null);
    setChosen([]);
    setPayment("complimentary");
    setCash("");
    setQuery("");
  }, [visible]);
  useEffect(() => {
    if (!client || !divisionId) return;
    let active = true;
    void client.operator.divisionDetail
      .query({ divisionId })
      .then((detail) => {
        if (!active) return;
        setTeamSize(detail.division.teamSize ?? 2);
        setChosen([]);
      })
      .catch(() => undefined);
    return () => {
      active = false;
    };
  }, [client, divisionId]);
  const people = useMemo(() => {
    const needle = query.trim().toLowerCase();
    return (workspace?.people ?? [])
      .filter((person) => person.roles.includes("player"))
      .filter(
        (person) =>
          !needle || person.displayName.toLowerCase().includes(needle),
      )
      .slice(0, 30);
  }, [query, workspace?.people]);
  const ready =
    Boolean(divisionId) &&
    chosen.length === teamSize &&
    (payment === "complimentary" || amountMinor(cash) > 0);
  const field = {
    minHeight: 48,
    borderWidth: 1,
    borderRadius: tokens.radius.lg,
    borderColor: colors.line,
    backgroundColor: colors.surface,
    paddingHorizontal: tokens.space["3"],
  };
  return (
    <ConfirmSheet
      description={`Choose exactly ${teamSize} connected players. This creates a confirmed entry with your name on it.`}
      event="pro.live.walk-in.failed"
      notReadyHint={`Choose ${teamSize} players${payment === "cash" ? " and the cash amount" : ""}`}
      onClose={onClose}
      onDone={() => onDone("Walk-in team added.")}
      perform={async (idempotencyKey) => {
        await client!.operator.addManualDivisionEntry.mutate({
          divisionId: divisionId!,
          playerIds: [...chosen],
          payment,
          ...(payment === "cash"
            ? {
                cashAmountMinor: amountMinor(cash),
                cashReference: "Verified in Duna Pro",
              }
            : {}),
          reason: "Walk-in team entered by an operator in Duna Pro.",
          confirmed: true,
          idempotencyKey,
        });
      }}
      ready={ready}
      testID="walk-in-sheet"
      tier={2}
      title="Add a walk-in team"
      verb={`Add ${teamSize}-person team`}
      visible={visible}
    >
      <View style={{ gap: tokens.space["3"] }}>
        {divisions.length > 1 ? (
          <ChoiceChips
            label="Division"
            onChange={setDivisionId}
            options={divisions.map((division) => ({
              value: division.id,
              label: division.name,
            }))}
            value={divisionId}
          />
        ) : null}
        <DunaTextInput
          accessibilityLabel="Search players"
          autoCorrect={false}
          onChangeText={setQuery}
          placeholder="Search your players"
          style={field}
          value={query}
        />
        <View>
          {people.map((person) => {
            const selected = chosen.includes(person.personId);
            return (
              <Pressable
                accessibilityRole="checkbox"
                accessibilityState={{ checked: selected }}
                key={person.personId}
                onPress={() => {
                  haptics.selection();
                  setChosen((current) =>
                    selected
                      ? current.filter((id) => id !== person.personId)
                      : current.length < teamSize
                        ? [...current, person.personId]
                        : current,
                  );
                }}
                style={{
                  flexDirection: "row",
                  alignItems: "center",
                  gap: tokens.space["3"],
                  minHeight: 52,
                }}
              >
                <Avatar
                  id={person.personId}
                  initials={person.displayName
                    .split(/\s+/)
                    .map((word) => word[0])
                    .slice(0, 2)
                    .join("")
                    .toUpperCase()}
                  size={36}
                />
                <Text style={{ flex: 1 }} variant="phone-body">
                  {person.displayName}
                </Text>
                {selected ? (
                  <Icon name="check" size="control" tone="positive" />
                ) : null}
              </Pressable>
            );
          })}
          {people.length === 0 ? (
            <Text tone="text-2" variant="phone-meta">
              No connected player matches. Add them in People first.
            </Text>
          ) : null}
        </View>
        <ChoiceChips
          label="How the entry was settled"
          onChange={setPayment}
          options={[
            { value: "complimentary", label: "Complimentary" },
            { value: "cash", label: "Cash taken" },
          ]}
          value={payment}
        />
        {payment === "cash" ? (
          <DunaTextInput
            accessibilityLabel="Cash amount you verified"
            keyboardType="decimal-pad"
            onChangeText={setCash}
            placeholder="Cash amount you verified"
            style={field}
            value={cash}
          />
        ) : null}
      </View>
    </ConfirmSheet>
  );
}
