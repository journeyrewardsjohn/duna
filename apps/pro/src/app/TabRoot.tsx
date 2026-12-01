/**
 * One tab of the Pro shell (M-R0): a Title-led root (Today, Schedule, or a
 * hub) and the selected route, arranged by `layout-plan.ts` for the window
 * the tab has: pushed detail on iPhone and the closed Duo; side by side on
 * the open Duo and iPad (with a third column for the courts on a full
 * iPad); and on the Duo propped half-open, content on the top pane and
 * controls on the bottom pane.
 */
import { ScrollView, StyleSheet, View } from "react-native";
import {
  AdaptiveScaffold,
  BackControl,
  DunaMark,
  FoldScaffold,
  Title,
  useTheme,
} from "@duna/ui/native";
import { useRegionLayout } from "@duna/ui/native/layout";
import { useEffect, useState, type ReactNode } from "react";
import {
  SafeAreaProvider,
  useSafeAreaInsets,
} from "react-native-safe-area-context";
import { EarningsTabRoot } from "../features/earnings";
import { PeopleTabRoot, usePersonName } from "../features/people";
import { useProRuntime } from "../../runtime";
import {
  SchedulePrimary,
  ScheduleSecondary,
  ScheduleTabletopBottom,
  ScheduleTabletopTop,
  TodayInspector,
  TodayPrimary,
  TodaySecondary,
  TodayTabletopBottom,
  TodayTabletopTop,
} from "../features/today";
import { Band, BandHead, GlassDoor, useBandGround } from "./Band";
import { shellPlan } from "./layout-plan";
import {
  ROUTES,
  routesForTab,
  tabDefinition,
  tabTitle,
  type TabKey,
} from "./router";
import { SCREENS } from "./screens";
import { RouteEntryContext, useShell } from "./ShellContext";
import { PreviewNotice, TopBar } from "./TopBar";
import { visibleRoute, type RouteEntry, type ShellState } from "./shell-state";
import { SideBySideContext, usePaneEdges } from "./ui";

/**
 * The header over a route: Back (one pane at a time) and the route's one
 * Jost title, on the Night court band every Pro route opens with.
 */
export function RouteHeader({
  title,
  backLabel,
  onBack,
}: {
  readonly title: string;
  readonly backLabel?: string;
  readonly onBack?: () => void;
}) {
  const edges = usePaneEdges();
  const { colors, tokens } = useTheme();
  return (
    <Band
      style={{
        paddingTop: edges.top + tokens.space["1"],
        paddingLeft: edges.left + tokens.space["4"],
        paddingRight: edges.right + tokens.space["4"],
        paddingBottom: tokens.space["4"],
        gap: tokens.space["1"],
      }}
      testID="route-header"
    >
      {onBack ? (
        <View style={styles.back}>
          <BackControl
            onPress={onBack}
            testID="route-back"
            to={backLabel ?? "the list"}
            tone="surface"
          />
        </View>
      ) : null}
      <Title size={24} style={{ color: colors["on-sf"] }}>
        {title}
      </Title>
    </Band>
  );
}

/** A route inside its tab: the new header over the route's screen. */
function RouteStack({
  entry,
  tab,
  showBack,
}: {
  readonly entry: RouteEntry;
  readonly tab: TabKey;
  readonly showBack: boolean;
}) {
  const shell = useShell();
  const { refresh } = useProRuntime();
  const edges = usePaneEdges();
  const definition = ROUTES[entry.key];
  const personName = usePersonName(
    entry.key === "people" ? entry.personId : undefined,
  );
  return (
    <View style={styles.fill} testID={`route-${entry.key}`}>
      <RouteHeader
        backLabel={tabTitle(tab, shell.audience)}
        onBack={showBack ? () => shell.back(tab) : undefined}
        title={personName ?? definition.title}
      />
      {/* A nested provider: the legacy screen's own safe-area views measure
          from below the header, so nothing is padded twice. */}
      {/* Legacy screens do not read side insets: keep them clear of the
          Duo's trailing bar and the iPad sidebar here. */}
      <View
        style={[
          styles.fill,
          { paddingLeft: edges.left, paddingRight: edges.right },
        ]}
      >
        <SafeAreaProvider style={styles.fill}>
          <RouteEntryContext.Provider value={entry}>
            {SCREENS[entry.key](entry, { shell, refresh, tab })}
          </RouteEntryContext.Provider>
        </SafeAreaProvider>
      </View>
    </View>
  );
}

/**
 * A hub tab's root (Threads / Inbox): one Night court surface from top to
 * bottom with the top bar, the tab's Jost title and its routes as glass
 * doors, each with one live fact when there is one.
 */
function TabHub({
  tab,
  selected,
}: {
  readonly tab: TabKey;
  readonly selected: RouteEntry | null;
}) {
  const shell = useShell();
  const edges = usePaneEdges();
  const { colors, tokens } = useTheme();
  const definition = tabDefinition(tab);
  return (
    <Band style={styles.fill} testID={`hub-${tab}`}>
      <ScrollView
        contentContainerStyle={{
          paddingTop: edges.top + tokens.space["2"],
          paddingBottom: edges.bottom + tokens.space["8"],
          paddingLeft: edges.left + tokens.space["4"],
          paddingRight: edges.right + tokens.space["4"],
          gap: tokens.space["4"],
        }}
      >
        <TopBar />
        <BandHead
          line={definition.summary}
          title={tabTitle(tab, shell.audience)}
        />
        <PreviewNotice />
        <View style={{ gap: tokens.space["3"] }}>
          {routesForTab(tab).map((key, index) => (
            <GlassDoor
              delay={80 + index * 60}
              fact={
                key === "messages" && shell.unreadMessages > 0
                  ? `${shell.unreadMessages} unread`
                  : null
              }
              icon={key === "ai" ? undefined : ROUTES[key].icon}
              key={key}
              leading={
                key === "ai" ? (
                  <View
                    style={[
                      styles.crest,
                      {
                        backgroundColor: colors["glass-fill"],
                        borderColor: colors["glass-edge"],
                      },
                    ]}
                  >
                    <DunaMark color={colors["on-sf"]} decorative size={20} />
                  </View>
                ) : undefined
              }
              line={ROUTES[key].summary}
              onPress={() => shell.open(key)}
              selected={selected?.key === key}
              testID={`hub-row-${key}`}
              title={ROUTES[key].title}
            />
          ))}
        </View>
      </ScrollView>
    </Band>
  );
}

export function TabRoot({
  tab,
  state,
  onTabletopChange,
}: {
  readonly tab: TabKey;
  readonly state: ShellState;
  readonly onTabletopChange: (active: boolean) => void;
}) {
  const region = useRegionLayout();
  const plan = shellPlan(region.layout);
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const ground = useBandGround();
  const selected = state.stacks[tab];
  // A tab's default detail mounts only once the person has opened the tab,
  // so nothing behind an unvisited tab starts loading at launch.
  const [visited, setVisited] = useState(state.tab === tab);
  useEffect(() => {
    if (state.tab === tab) setVisited(true);
  }, [state.tab, tab]);
  const shown = visibleRoute(state, tab, plan.sideBySide && visited ? 2 : 1);
  const detail: ReactNode =
    shown && ROUTES[shown.key].presentation === "pane" ? (
      <RouteStack entry={shown} showBack={plan.showBack} tab={tab} />
    ) : null;

  let content: ReactNode;
  const day = tab === "today" || tab === "schedule";
  const tabletop = day && plan.day === "tabletop" && !selected;
  if (tabletop) {
    content = (
      <FoldScaffold
        layout={region.layout}
        onTabletopChange={onTabletopChange}
        primary={
          tab === "today" ? <TodayTabletopTop /> : <ScheduleTabletopTop />
        }
        secondary={
          tab === "today" ? <TodayTabletopBottom /> : <ScheduleTabletopBottom />
        }
      />
    );
  } else if (tab === "today") {
    content = (
      <AdaptiveScaffold
        detail={detail}
        emptyDetail={
          plan.sideBySide ? (
            <TodaySecondary withCourts={!plan.courtsInInspector} />
          ) : null
        }
        inspector={plan.courtsInInspector ? <TodayInspector /> : undefined}
        layout={region.layout}
        primary={<TodayPrimary arrangement={plan.day} />}
      />
    );
  } else if (tab === "schedule") {
    content = (
      <AdaptiveScaffold
        detail={detail}
        emptyDetail={plan.sideBySide ? <ScheduleSecondary /> : null}
        layout={region.layout}
        primary={<SchedulePrimary withAside={plan.sideBySide} />}
      />
    );
  } else if (tab === "people") {
    content = (
      <PeopleTabRoot
        detail={detail}
        layout={region.layout}
        selectedPersonId={shown?.key === "people" ? shown.personId : undefined}
        sideBySide={plan.sideBySide}
      />
    );
  } else if (tab === "money") {
    content = (
      <EarningsTabRoot
        detail={detail}
        layout={region.layout}
        sideBySide={plan.sideBySide}
      />
    );
  } else {
    content = (
      <AdaptiveScaffold
        detail={detail}
        layout={region.layout}
        primary={<TabHub selected={shown} tab={tab} />}
      />
    );
  }

  return (
    <View
      onLayout={region.onLayout}
      ref={region.ref}
      style={[styles.fill, { backgroundColor: colors.ground }]}
      testID={`tab-${tab}`}
    >
      <SideBySideContext.Provider value={plan.sideBySide}>
        {content}
      </SideBySideContext.Provider>
      {/* A strip of the band's ground stays behind the status bar, so the
          bar reads light over every pane, scrolled or not. The half-open
          Duo's day view has no band and keeps the theme's bar. */}
      {tabletop ? null : (
        <View
          pointerEvents="none"
          style={[
            styles.statusStrip,
            { height: insets.top, backgroundColor: ground },
          ]}
        />
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  back: { alignSelf: "flex-start" },
  statusStrip: { position: "absolute", top: 0, left: 0, right: 0 },
  crest: {
    width: 40,
    height: 40,
    borderRadius: 20,
    borderWidth: StyleSheet.hairlineWidth,
    alignItems: "center",
    justifyContent: "center",
  },
});
