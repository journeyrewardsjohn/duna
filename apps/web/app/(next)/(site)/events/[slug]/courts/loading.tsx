import "@/components/live/live.css";
import { LiveSkeleton } from "@/components/live/live-skeleton";

export default function Loading() {
  return <LiveSkeleton label="Loading the event" />;
}
