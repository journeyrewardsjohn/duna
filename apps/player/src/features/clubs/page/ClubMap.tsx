/**
 * The small map on a club's page (M-TOUR), as the design system draws maps:
 * the street style at this zoom, the club's pin at the centre, attribution
 * always visible. It does not pan; a tap opens Directions. No map token:
 * nothing is drawn, and the address and Directions still work.
 */
import { Pressable, StyleSheet, View } from "react-native";
import { useTheme } from "@duna/ui/native";
import { MapPin, mapStyleForZoom } from "@duna/ui/native/map";
import Mapbox from "@rnmapbox/maps";
import { useMapboxTokenState } from "../../find/mapbox-token";

const ZOOM = 13;
const STYLE_URL = {
  standard: "mapbox://styles/mapbox/standard",
  satellite: "mapbox://styles/mapbox/satellite-streets-v12",
} as const;

export function ClubMap({
  name,
  latitude,
  longitude,
  onPress,
}: {
  /** The place the pin stands for ("Hermosa Beach, CA"). */
  readonly name: string;
  readonly latitude: number;
  readonly longitude: number;
  readonly onPress: () => void;
}) {
  const { colors, tokens } = useTheme();
  const map = useMapboxTokenState();
  if (map.state !== "ready") return null;
  return (
    <Pressable
      accessibilityHint="Opens directions in your maps app"
      accessibilityLabel={`Map of ${name}`}
      accessibilityRole="button"
      onPress={onPress}
      style={[
        styles.frame,
        { borderRadius: tokens.radius.xl, borderColor: colors.line },
      ]}
      testID="club-map"
    >
      <View pointerEvents="none" style={StyleSheet.absoluteFill}>
        <Mapbox.MapView
          attributionPosition={{ bottom: 6, left: 6 }}
          compassEnabled={false}
          logoPosition={{ bottom: 6, left: 86 }}
          pitchEnabled={false}
          rotateEnabled={false}
          scaleBarEnabled={false}
          scrollEnabled={false}
          style={StyleSheet.absoluteFill}
          styleURL={STYLE_URL[mapStyleForZoom(ZOOM)]}
          zoomEnabled={false}
        >
          <Mapbox.Camera
            animationDuration={0}
            centerCoordinate={[longitude, latitude]}
            defaultSettings={{
              centerCoordinate: [longitude, latitude],
              zoomLevel: ZOOM,
            }}
            zoomLevel={ZOOM}
          />
        </Mapbox.MapView>
        {/* The camera is fixed on the club, so its pin sits at the centre. */}
        <View style={styles.pin}>
          <MapPin accessibilityLabel={name} kind="club" zoom={ZOOM} />
        </View>
      </View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  pin: {
    ...StyleSheet.absoluteFill,
    alignItems: "center",
    justifyContent: "center",
  },
  frame: {
    height: 160,
    overflow: "hidden",
    borderWidth: StyleSheet.hairlineWidth,
  },
});
