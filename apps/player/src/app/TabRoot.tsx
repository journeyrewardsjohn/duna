/**
 * One tab of the Player shell (M-P0): the tab's root (Find's search, Home on
 * Play, the Improve and Connect hubs of M-P7) and the
 * selected route, arranged by `layout-plan.ts` for the window the tab has:
 * pushed detail on iPhone and the closed Duo, side by side on the open Duo
 * and iPad (with a third column on a full iPad), and on the Duo propped
 * half-open, content on the top pane and controls on the bottom pane.
 */
import { Pressable, StyleSheet, View } from "react-native";
import {
  AdaptiveScaffold,
  FoldScaffold,
  Text,
  ThemeOverride,
  Title,
  useTheme,
} from "@duna/ui/native";
import { useRegionLayout } from "@duna/ui/native/layout";
import { useContext, useEffect, useState, type ReactNode } from "react";
import { SafeAreaProvider } from "react-native-safe-area-context";
import { StatusBar } from "expo-status-bar";
import { usePlayerRuntime } from "../../runtime";
import { VideoStudioScreen } from "../../video-studio";
import {
  HomePrimary,
  HomeInspector,
  HomeSecondary,
  HomeTabletopBottom,
  HomeTabletopTop,
} from "../features/home/HomeScreen";
import { FindProvider } from "../features/find/FindContext";
import { FindList, FindMapPane } from "../features/find/FindScreen";
import { ConnectScreen } from "../features/connect/ConnectScreen";
import { ImproveHub } from "../features/improve/ImproveHub";
import { shellPlan } from "./layout-plan";
import {
  ROUTES,
  tabDefinition,
  type RouteDefinition,
  type TabKey,
} from "./router";
import { SCREENS } from "./screens";
import {
  RouteChromeContext,
  RouteEntryContext,
  ShellContext,
  useShell,
} from "./ShellContext";
import { BandStatusBarContext, useBandGround } from "./BrandBand";
import { EdgeSwipeBack } from "./EdgeSwipeBack";
import {
  isRouteActive,
  visibleRoute,
  type RouteEntry,
  type ShellState,
} from "./shell-state";
import { SideBySideContext, usePaneEdges } from "./ui";

/** The header over a route: Back (one pane at a time) and the route's title. */
export function RouteHeader({
  title,
  backLabel,
  onBack,
  ground,
}: {
  /** Absent when the screen draws its own title: only Back shows. */
  readonly title?: string;
  readonly backLabel?: string;
  readonly onBack?: () => void;
  /**
   * The screen's band ground (M-P8): Back is drawn on it in Salt, with no
   * rule, so the band runs from the top of the pane.
   */
  readonly ground?: string;
}) {
  const edges = usePaneEdges();
  const { colors, tokens } = useTheme();
  if (!title && !onBack) {
    return (
      <View
        style={{ height: edges.top, backgroundColor: ground ?? colors.ground }}
      />
    );
  }
  const header = (
    <View
      style={{
        paddingTop: edges.top + tokens.space["1"],
        paddingLeft: edges.left + tokens.space["4"],
        paddingRight: edges.right + tokens.space["4"],
        paddingBottom: ground ? 0 : tokens.space["2"],
        backgroundColor: ground ?? colors.ground,
        borderBottomColor: colors.line,
        borderBottomWidth: ground ? 0 : StyleSheet.hairlineWidth,
        gap: tokens.space["1"],
      }}
    >
      {onBack ? (
        <Pressable
          accessibilityHint={`Returns to ${backLabel ?? "the list"}`}
          accessibilityLabel={`Back to ${backLabel ?? "the list"}`}
          accessibilityRole="button"
          hitSlop={8}
          onPress={onBack}
          style={styles.back}
        >
          <Text
            style={ground ? { color: tokens.brand.salt } : undefined}
            tone="link"
            variant="phone-body"
            weight={600}
          >
            {`‹ ${backLabel ?? "Back"}`}
          </Text>
        </Pressable>
      ) : null}
      {title ? <Title size={24}>{title}</Title> : null}
    </View>
  );
  return ground ? <ThemeOverride theme="dark">{header}</ThemeOverride> : header;
}

/** The Back row on a band route's ground, and its light status bar. */
function BandHeader({
  band,
  backLabel,
  onBack,
  ownsStatusBar,
}: {
  readonly band: NonNullable<RouteDefinition["band"]>;
  readonly backLabel: string;
  readonly onBack?: () => void;
  readonly ownsStatusBar: boolean;
}) {
  const ground = useBandGround(band);
  return (
    <>
      {ownsStatusBar ? <StatusBar style="light" /> : null}
      <RouteHeader backLabel={backLabel} ground={ground} onBack={onBack} />
    </>
  );
}

/** A route inside its tab: the new header over the route's screen. */
function RouteStack({
  entry,
  tab,
  showBack,
  ownsStatusBar,
}: {
  readonly entry: RouteEntry;
  readonly tab: TabKey;
  readonly showBack: boolean;
  /** This route is what the status bar sits over (one pane, on top). */
  readonly ownsStatusBar: boolean;
}) {
  const shell = useShell();
  const definition = ROUTES[entry.key];
  // A band route opens on its brand ground when it has the pane to itself;
  // side by side the status bar spans two grounds, so the header stays on
  // Salt and the band starts below it.
  const band: RouteDefinition["band"] = showBack ? definition.band : null;
  // Back names where it goes: the route underneath, else the tab.
  const backLabel = entry.parent
    ? ROUTES[entry.parent.key].title
    : tabDefinition(tab).title;
  // A pushed route keeps its Back even side by side (the pane has a stack).
  const canBack = showBack || Boolean(entry.parent);
  const body = (
    <EdgeSwipeBack enabled={canBack} onBack={() => shell.back(tab)}>
      <View style={styles.fill}>
        {definition.chrome === "screen" ? null : band ? (
          <BandHeader
            backLabel={backLabel}
            band={band}
            onBack={() => shell.back(tab)}
            ownsStatusBar={ownsStatusBar}
          />
        ) : (
          <RouteHeader
            backLabel={backLabel}
            onBack={canBack ? () => shell.back(tab) : undefined}
            title={definition.ownTitle ? undefined : definition.title}
          />
        )}
        {/* A nested provider: the legacy screen's own safe-area views measure
            from below the header, so nothing is padded twice. */}
        <SafeAreaProvider style={styles.fill}>
          <RouteEntryContext.Provider value={entry}>
            <RouteChromeContext.Provider
              value={{
                backLabel,
                ownsStatusBar: ownsStatusBar && showBack,
                ...(canBack ? { onBack: () => shell.back(tab) } : {}),
              }}
            >
              {SCREENS[entry.key](entry, shell)}
            </RouteChromeContext.Provider>
          </RouteEntryContext.Provider>
        </SafeAreaProvider>
      </View>
    </EdgeSwipeBack>
  );
  // Legacy screens are drawn for the light palette only; they stay light
  // inside the shell until their package rebuilds them.
  return definition.legacy ? (
    <ThemeOverride theme="light">{body}</ThemeOverride>
  ) : (
    body
  );
}

/**
 * Find (M-P1): Find's own root instead of a hub. The list is the primary
 * pane; beside it the map (open Duo, iPad) until a session or a venue is
 * opened; propped half-open, the map (or the opened detail) on the top
 * pane and the list below. One `FindProvider` keeps the search and the
 * selection across all of it.
 */
function FindTab({
  detail,
  entry,
  layout,
  onTabletopChange,
  sideBySide,
  tabletop,
}: {
  readonly detail: ReactNode;
  readonly entry: RouteEntry | null;
  readonly layout: ReturnType<typeof useRegionLayout>["layout"];
  readonly onTabletopChange: (active: boolean) => void;
  readonly sideBySide: boolean;
  readonly tabletop: boolean;
}) {
  const list = (arrangement: "phone" | "side" | "tabletop") => (
    <RouteEntryContext.Provider value={entry}>
      <FindList arrangement={arrangement} />
    </RouteEntryContext.Provider>
  );
  return (
    <FindProvider>
      {tabletop ? (
        <FoldScaffold
          layout={layout}
          onTabletopChange={onTabletopChange}
          primary={detail ?? <FindMapPane />}
          secondary={list("tabletop")}
        />
      ) : (
        <AdaptiveScaffold
          detail={detail}
          emptyDetail={sideBySide ? <FindMapPane /> : null}
          layout={layout}
          primary={list(sideBySide ? "side" : "phone")}
        />
      )}
    </FindProvider>
  );
}

/** The film studio: mounted for the session, shown over its tab when open. */
/**
 * Film is drawn over the Improve tab, so it needs a ground of its own:
 * without one the hub underneath shows through every gap in the screen.
 */
function OpaqueGround({ children }: { readonly children: ReactNode }) {
  const { colors } = useTheme();
  return (
    <View style={[styles.fill, { backgroundColor: colors.ground }]}>
      {children}
    </View>
  );
}

function FilmLayer({ active }: { readonly active: boolean }) {
  const runtime = usePlayerRuntime();
  const shell = useShell();
  return (
    <View
      pointerEvents={active ? "auto" : "none"}
      style={[StyleSheet.absoluteFill, active ? null : styles.hidden]}
    >
      <EdgeSwipeBack enabled={active} onBack={() => shell.back("improve")}>
        {active ? (
          <ThemeOverride theme="light">
            <RouteHeader
              backLabel="Improve"
              onBack={() => shell.back("improve")}
              title={ROUTES.video.title}
            />
          </ThemeOverride>
        ) : null}
        <ThemeOverride theme="light">
          <OpaqueGround>
            <SafeAreaProvider style={styles.fill}>
              <VideoStudioScreen
                active={active}
                onCreateMatch={shell.createMatch}
                onTransferStatus={shell.onVideoTransfer}
                runtime={runtime}
                theme="light"
              />
            </SafeAreaProvider>
          </OpaqueGround>
        </ThemeOverride>
      </EdgeSwipeBack>
    </View>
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
  const shell = useContext(ShellContext);
  const selected = state.stacks[tab];
  // A tab's default detail mounts only once the person has opened the tab,
  // so nothing behind an unvisited tab (Find's map asking for location)
  // starts at launch.
  const [visited, setVisited] = useState(state.tab === tab);
  useEffect(() => {
    if (state.tab === tab) setVisited(true);
  }, [state.tab, tab]);
  const shown = visibleRoute(state, tab, plan.sideBySide && visited ? 2 : 1);
  // A hub's brand band sets the status bar only while it is what the bar
  // sits over: this tab is showing, nothing covers the window, no detail is
  // pushed over the hub, and the bar does not span two panes' grounds.
  const bandOwnsStatusBar =
    state.tab === tab && !state.window && !plan.sideBySide && !selected;
  const detail: ReactNode =
    shown && ROUTES[shown.key].presentation === "pane" ? (
      <RouteStack
        entry={shown}
        ownsStatusBar={state.tab === tab && !state.window && !plan.sideBySide}
        showBack={plan.showBack}
        tab={tab}
      />
    ) : null;

  let content: ReactNode;
  if (tab === "find") {
    content = (
      <FindTab
        detail={shown?.key === "discover" ? null : detail}
        entry={selected?.key === "discover" ? selected : null}
        layout={region.layout}
        onTabletopChange={onTabletopChange}
        sideBySide={plan.sideBySide}
        tabletop={plan.home === "tabletop"}
      />
    );
  } else if (tab === "play" && plan.home === "tabletop" && !selected) {
    content = (
      <FoldScaffold
        layout={region.layout}
        onTabletopChange={onTabletopChange}
        primary={<HomeTabletopTop />}
        secondary={<HomeTabletopBottom />}
      />
    );
  } else if (tab === "play") {
    content = (
      <AdaptiveScaffold
        detail={detail}
        emptyDetail={
          plan.sideBySide ? (
            <HomeSecondary withGame={!plan.gameInInspector} />
          ) : null
        }
        inspector={plan.gameInInspector ? <HomeInspector /> : undefined}
        layout={region.layout}
        primary={<HomePrimary arrangement={plan.home} />}
      />
    );
  } else {
    // Connect and Improve draw their own hubs (M-P7): the person, live
    // state and drawn doors instead of a list of links.
    content = (
      <AdaptiveScaffold
        detail={detail}
        layout={region.layout}
        primary={
          tab === "connect" ? (
            <ConnectScreen selected={shown} />
          ) : (
            <ImproveHub selected={shown} />
          )
        }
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
        <BandStatusBarContext.Provider value={bandOwnsStatusBar}>
          {content}
        </BandStatusBarContext.Provider>
      </SideBySideContext.Provider>
      {tab === "improve" && shell ? (
        <FilmLayer active={isRouteActive(state, "video")} />
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  hidden: { opacity: 0 },
  back: { minHeight: 44, justifyContent: "center", alignSelf: "flex-start" },
});
