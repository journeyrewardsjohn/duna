import { installReactNativeErrorHandler } from "@duna/observability";
import {
  AppErrorBoundary,
  HapticsProvider,
  LaunchSequence,
  ThemeProvider,
  themeStorage,
  useTheme,
} from "@duna/ui/native";
import AsyncStorage from "@react-native-async-storage/async-storage";
import * as SplashScreen from "expo-splash-screen";
import { useEffect, useState } from "react";
import { Appearance, View } from "react-native";
import { SafeAreaProvider } from "react-native-safe-area-context";
import { ProRuntimeProvider } from "../../runtime";
import { hapticsAdapter } from "./haptics-adapter";
import { ProApp } from "./ProApp";
import { PRO_ROLE_ALIASES } from "./pro-roles";

// Uncaught JavaScript errors are reported once, then handed to React Native.
installReactNativeErrorHandler();
// The person's saved choice: "duna-theme" = light, dark or system.
const savedTheme = themeStorage(AsyncStorage);

/**
 * The person's Light / Dark choice also sets the system's own parts (the
 * glass tab bar, sheets, alerts, the keyboard), which otherwise follow the
 * device: a dark app under a light tab bar. Match device hands it back.
 */
function SystemAppearance() {
  const { preference } = useTheme();
  useEffect(() => {
    Appearance.setColorScheme(
      preference === "system" ? "unspecified" : preference,
    );
  }, [preference]);
  return null;
}

/**
 * The app root's providers, in order: safe areas, the Tideline theme (holds
 * the first frame until the saved choice is read; Pro's role aliases keep
 * tide blue out of every library part), haptics, the root error
 * boundary (reported through @duna/observability) and the first-open
 * sequence over the first screen. Mounted by App.tsx.
 */
export function AppRoot() {
  const [launching, setLaunching] = useState(true);
  return (
    <SafeAreaProvider>
      <ThemeProvider
        defaultPreference="light"
        roleAliases={PRO_ROLE_ALIASES}
        storage={savedTheme}
      >
        <SystemAppearance />
        <HapticsProvider adapter={hapticsAdapter}>
          <View
            onLayout={() => void SplashScreen.hideAsync()}
            style={{ flex: 1 }}
          >
            <AppErrorBoundary fullScreen name="pro.root">
              <ProRuntimeProvider>
                <ProApp />
              </ProRuntimeProvider>
            </AppErrorBoundary>
            {launching ? (
              <LaunchSequence
                label="Opening Duna Pro"
                onComplete={() => setLaunching(false)}
              />
            ) : null}
          </View>
        </HapticsProvider>
      </ThemeProvider>
    </SafeAreaProvider>
  );
}
