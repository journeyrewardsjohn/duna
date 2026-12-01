import "@/components/player/player.css";
import "@/components/checkout/checkout.css";
import "@/components/lessons/lessons.css";
import "@/components/checkout/required.css";

import { Button, EmptyState } from "@duna/ui/tideline";
import type { Metadata } from "next";
import { LessonPicker } from "@/components/lessons/lesson-picker";
import { ReadFailed } from "@/components/player/states";
import { getServerCaller } from "@/lib/api";
import { settleServerRead } from "@/lib/server-read";

export const metadata: Metadata = {
  title: "Pick a time",
  robots: { index: false, follow: false },
};

/**
 * A lesson bought without a time (`/app/lessons/[orderId]`, PAY-FOLLOW):
 * choose the coach, the day and the time from what the club's coaches have
 * open, then book. The lesson is already paid; nothing more is taken. Only
 * the buyer, or the person the lesson is for, can open it.
 */
export default async function LessonPage({
  params,
}: {
  readonly params: Promise<{ orderId: string }>;
}) {
  const { orderId } = await params;
  const loaded = await settleServerRead(async () => {
    const caller = await getServerCaller();
    const lesson = await caller.player.lessons
      .toSchedule({ orderId })
      .catch((error: unknown) => {
        const code = (error as { code?: unknown }).code;
        if (code === "NOT_FOUND" || code === "BAD_REQUEST") return null;
        throw error;
      });
    if (!lesson) return null;
    const storefront = await caller.public
      .organizationStorefront({ slug: lesson.organizationSlug })
      .catch(() => undefined);
    return { lesson, venue: storefront?.venues[0] };
  }, "web.lessons.read_failed");
  if (!loaded.ok) {
    return (
      <div className="pp pp--narrow">
        <ReadFailed
          busy={loaded.busy}
          reference={loaded.reference}
          what="Your lesson"
        />
      </div>
    );
  }
  if (!loaded.value) {
    return (
      <div className="pp pp--narrow">
        <EmptyState
          actions={
            <Button href="/app/play" variant="primary">
              Your bookings
            </Button>
          }
          description="It may belong to another account, or it is not paid yet."
          icon="schedule"
          title="We couldn't find this lesson"
        />
      </div>
    );
  }
  return (
    <div className="pp pp--narrow">
      <LessonPicker initial={loaded.value.lesson} venue={loaded.value.venue} />
    </div>
  );
}
