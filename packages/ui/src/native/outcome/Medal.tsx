/**
 * The medal on native: the same drawing as the web's `MedalArt`, from the
 * shared data in `tideline/outcome/medal-art.ts` (a disc with the Crest and
 * the place numeral, hung from a ribbon in the event's or club's colour;
 * gold, silver and bronze as light on a surface). `react-native-svg` draws
 * it; the numeral is Geist text set over it.
 *
 * The sheen is one slanted band of light that crosses the face once on
 * arrival (a clipped view moved on the native driver, through
 * `runWithWatchdog`). Reduced motion keeps the still highlight and draws no
 * band. It carries no label: `PlaceMedal` names it for VoiceOver.
 */
import { useEffect, useRef } from "react";
import {
  Animated,
  StyleSheet,
  View,
  type StyleProp,
  type ViewStyle,
} from "react-native";
import Svg, {
  Circle,
  Defs,
  Ellipse,
  G as Group,
  LinearGradient,
  Path,
  RadialGradient,
  Rect,
  Stop,
} from "react-native-svg";
import {
  MEDAL_GEOMETRY as G,
  MEDAL_GRADIENTS,
  MEDAL_RATIO,
  MEDAL_VIEWBOX,
  medalArt,
} from "../../tideline/outcome/medal-art";
import { useReducedMotion } from "../motion/reduced-motion";
import { runWithWatchdog, settleValues } from "../motion/watchdog";
import { Text } from "../type/Text";

export interface MedalProps {
  /** 1, 2 or 3. Any other place draws nothing: use the place chip. */
  readonly place: number;
  /** How wide the medal is, pt. It is `MEDAL_RATIO` times as tall. */
  readonly width: number;
  /** The ribbon's colour, `#rrggbb`. Default Night court; Solar is refused. */
  readonly ribbon?: string | null;
  /** The band of light crosses the face once. Default false. */
  readonly sheen?: boolean;
  /** Changing it sends the sheen across again. */
  readonly trigger?: unknown;
  readonly style?: StyleProp<ViewStyle>;
  readonly testID?: string;
}

/** The slant of the sheen band, from its own geometry (degrees). */
const SHEEN_TILT = (Math.atan2(16, 92) * 180) / Math.PI;
const SHEEN_WIDTH = 20;

export function Medal({
  place,
  width,
  ribbon,
  sheen = false,
  trigger,
  style,
  testID,
}: MedalProps) {
  const reduceMotion = useReducedMotion();
  const art = medalArt({ place, ribbon });
  const moving = sheen && !reduceMotion && art !== null;
  const cross = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    if (!moving) return;
    cross.setValue(0);
    return runWithWatchdog(
      Animated.timing(cross, {
        toValue: 1,
        duration: G.sheen.durationMs,
        delay: G.sheen.delayMs,
        easing: (t: number) => 1 - Math.pow(1 - t, 3),
        useNativeDriver: true,
      }),
      {
        timeline: G.sheen.delayMs + G.sheen.durationMs,
        settle: settleValues([[cross, 1]]),
      },
    );
  }, [cross, moving, trigger]);

  if (!art) return null;
  const { colours } = art;
  const band = art.ribbon;
  const unit = width / 100;
  const height = width * MEDAL_RATIO;
  const face = G.face.r * 2 * unit;
  return (
    <View style={[{ width, height }, style]} testID={testID}>
      <Svg height={height} viewBox={MEDAL_VIEWBOX} width={width}>
        <Defs>
          <LinearGradient
            id={`medal-${art.metal}-rim`}
            x1={MEDAL_GRADIENTS.rim.from.x}
            x2={MEDAL_GRADIENTS.rim.to.x}
            y1={MEDAL_GRADIENTS.rim.from.y}
            y2={MEDAL_GRADIENTS.rim.to.y}
          >
            {MEDAL_GRADIENTS.rim.stops.map((stop) => (
              <Stop
                key={stop.at}
                offset={stop.at}
                stopColor={colours[stop.tone]}
              />
            ))}
          </LinearGradient>
          <RadialGradient
            cx={MEDAL_GRADIENTS.face.centre.x}
            cy={MEDAL_GRADIENTS.face.centre.y}
            id={`medal-${art.metal}-face`}
            r={MEDAL_GRADIENTS.face.radius}
          >
            {MEDAL_GRADIENTS.face.stops.map((stop) => (
              <Stop
                key={stop.at}
                offset={stop.at}
                stopColor={colours[stop.tone]}
              />
            ))}
          </RadialGradient>
          <RadialGradient
            cx="50%"
            cy="50%"
            id={`medal-${art.metal}-light`}
            r="50%"
          >
            <Stop
              offset={0}
              stopColor={colours.light}
              stopOpacity={G.highlight.opacity}
            />
            <Stop offset={1} stopColor={colours.light} stopOpacity={0} />
          </RadialGradient>
        </Defs>
        <Path d={G.ribbon.left} fill={band.fill} />
        <Path
          d={G.ribbon.left}
          fill={colours.ink}
          fillOpacity={G.ribbon.leftShade}
        />
        <Path
          d={G.ribbon.leftStripe}
          fill={band.stripe}
          fillOpacity={G.ribbon.stripeOpacity * 0.8}
        />
        <Path
          d={G.ribbon.left}
          fill="none"
          stroke={band.edge}
          strokeOpacity={G.ribbon.edgeOpacity}
          strokeWidth={G.ribbon.edgeWidth}
        />
        <Path d={G.ribbon.right} fill={band.fill} />
        <Path
          d={G.ribbon.rightStripe}
          fill={band.stripe}
          fillOpacity={G.ribbon.stripeOpacity}
        />
        <Path
          d={G.ribbon.right}
          fill="none"
          stroke={band.edge}
          strokeOpacity={G.ribbon.edgeOpacity}
          strokeWidth={G.ribbon.edgeWidth}
        />
        <Circle
          cx={G.shadow.cx}
          cy={G.shadow.cy}
          fill={colours.ink}
          fillOpacity={G.shadow.opacity}
          r={G.shadow.r}
        />
        <Circle
          cx={G.rim.cx}
          cy={G.rim.cy}
          fill={`url(#medal-${art.metal}-rim)`}
          r={G.rim.r}
        />
        <Circle
          cx={G.face.cx}
          cy={G.face.cy}
          fill={`url(#medal-${art.metal}-face)`}
          r={G.face.r}
        />
        <Circle
          cx={G.ring.cx}
          cy={G.ring.cy}
          fill="none"
          r={G.ring.r}
          stroke={colours.deep}
          strokeOpacity={G.ring.opacity}
          strokeWidth={G.ring.width}
        />
        <Circle
          cx={G.ringLight.cx}
          cy={G.ringLight.cy}
          fill="none"
          r={G.ringLight.r}
          stroke={colours.light}
          strokeOpacity={G.ringLight.opacity}
          strokeWidth={G.ringLight.width}
        />
        <Ellipse
          cx={G.highlight.cx}
          cy={G.highlight.cy}
          fill={`url(#medal-${art.metal}-light)`}
          rx={G.highlight.rx}
          ry={G.highlight.ry}
        />
        <Group
          fill={colours.ink}
          fillOpacity={G.crest.opacity}
          transform={G.crest.transform}
        >
          <Rect
            height={G.crest.line.height}
            width={G.crest.line.width}
            x={G.crest.line.x}
            y={G.crest.line.y}
          />
          <Group transform={G.crest.crestsTransform}>
            {G.crest.paths.map((d) => (
              <Path d={d} key={d} />
            ))}
          </Group>
        </Group>
      </Svg>
      <View
        pointerEvents="none"
        style={[
          styles.numeral,
          {
            top: (G.numeral.cy - G.numeral.size / 2) * unit,
            height: G.numeral.size * unit,
          },
        ]}
      >
        <Text
          allowFontScaling={false}
          style={{
            color: colours.ink,
            fontSize: G.numeral.size * unit,
            lineHeight: G.numeral.size * unit,
            letterSpacing: 0,
          }}
          tabular
          variant="figure"
          weight={600}
        >
          {art.numeral}
        </Text>
      </View>
      {moving ? (
        <View
          pointerEvents="none"
          style={[
            styles.face,
            {
              left: (G.face.cx - G.face.r) * unit,
              top: (G.face.cy - G.face.r) * unit,
              width: face,
              height: face,
              borderRadius: face / 2,
            },
          ]}
          testID={testID ? `${testID}-sheen` : undefined}
        >
          <Animated.View
            style={{
              position: "absolute",
              top: -face * 0.2,
              left: 0,
              width: SHEEN_WIDTH * unit,
              height: face * 1.4,
              backgroundColor: colours.light,
              // Clear before it starts and after it has crossed.
              opacity: cross.interpolate({
                inputRange: [0, 0.08, 0.92, 1],
                outputRange: [0, G.sheen.opacity, G.sheen.opacity, 0],
              }),
              transform: [
                {
                  translateX: cross.interpolate({
                    inputRange: [0, 1],
                    outputRange: [-SHEEN_WIDTH * 2 * unit, face * 1.2],
                  }),
                },
                { rotate: `${SHEEN_TILT}deg` },
              ],
            }}
          />
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  numeral: {
    position: "absolute",
    left: 0,
    right: 0,
    alignItems: "center",
    justifyContent: "center",
  },
  face: { position: "absolute", overflow: "hidden" },
});
