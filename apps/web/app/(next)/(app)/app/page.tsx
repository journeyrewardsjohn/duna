import "@/components/live/live.css";

import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { loadHome } from "@/components/app-shell/home/home-data";
import { HomeView } from "@/components/app-shell/home/home-view";

export const metadata: Metadata = { title: "Home" };

/** Player web Home: the Play root (`/app`). */
export default async function PlayerHomePage() {
  const data = await loadHome();
  if (data.onboardingDue && !data.model.actingFor) redirect("/app/onboarding");
  return <HomeView data={data} />;
}
