import { SettingsLoading } from "@/components/settings/settings-states";

/** Your account while it loads. */
export default function Loading() {
  return <SettingsLoading label="Loading your account" nav={false} />;
}
