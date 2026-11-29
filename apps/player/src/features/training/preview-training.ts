/**
 * Training's preview data (preview builds only; M-P8 moved it out of the old
 * training screen unchanged): one Program, its next practice with its
 * blocks, the calendar around it and six weeks of planned load. Live builds
 * read `runtime.training` and never this.
 */
import type { PlayerTrainingWorkspace } from "../../../runtime";

export type TrainingEvent = PlayerTrainingWorkspace["upcomingEvents"][number];
export type PracticeBlock = NonNullable<
  TrainingEvent["practice"]
>["blocks"][number];

const DAY = 86_400_000;

function isoAt(offset: number, hour: number, minutes = 0): string {
  const date = new Date(Date.now() + offset * DAY);
  date.setHours(hour, minutes, 0, 0);
  return date.toISOString();
}

export function previewTraining(): PlayerTrainingWorkspace {
  const programId = "33000000-0000-4000-8000-000000000401";
  const practiceId = "33000000-0000-4000-8000-000000000600";
  const nextPractice: TrainingEvent = {
    id: practiceId,
    programId,
    programTitle: "Fall Competition Build",
    kind: "practice",
    title: "Sideout Under Pressure",
    startsAt: isoAt(0, 17),
    endsAt: isoAt(0, 18, 30),
    timezone: "America/New_York",
    status: "ready",
    focusArea: "Ball Control",
    plannedLoad: 68,
    plannedIntensity: 7,
    practice: {
      title: "Sideout Under Pressure",
      purpose:
        "Carry first-contact quality through attack choice, transition, and late-practice serving pressure.",
      durationMinutes: 90,
      focusArea: "Ball Control",
      totalTouchesTypical: 118,
      totalJumpsTypical: 22,
      blocks: [
        {
          id: "33000000-0000-4000-8000-000000000701",
          sequence: 1,
          lane: "Together",
          title: "Move, see, connect",
          kind: "warmup",
          startsAtMinute: 0,
          durationMinutes: 10,
          intensity: 3,
          focusArea: "Footwork",
          touchesTypical: 24,
          jumpsTypical: 4,
        },
        {
          id: "33000000-0000-4000-8000-000000000702",
          sequence: 2,
          lane: "Court 1",
          title: "First-Ball Sideout Lab",
          kind: "drill",
          startsAtMinute: 10,
          durationMinutes: 16,
          intensity: 7,
          focusArea: "Ball Control",
          touchesTypical: 21,
          jumpsTypical: 5,
        },
        {
          id: "33000000-0000-4000-8000-000000000703",
          sequence: 3,
          lane: "Court 2",
          title: "High Hands, Deep Corners",
          kind: "drill",
          startsAtMinute: 10,
          durationMinutes: 16,
          intensity: 8,
          focusArea: "Attack Location",
          touchesTypical: 14,
          jumpsTypical: 3,
        },
        {
          id: "33000000-0000-4000-8000-000000000704",
          sequence: 4,
          lane: "Together",
          title: "Five-Point Wash",
          kind: "drill",
          startsAtMinute: 30,
          durationMinutes: 22,
          intensity: 9,
          focusArea: "Offensive Systems",
          touchesTypical: 36,
          jumpsTypical: 8,
        },
        {
          id: "33000000-0000-4000-8000-000000000705",
          sequence: 5,
          lane: "Together",
          title: "Serve under consequence",
          kind: "drill",
          startsAtMinute: 56,
          durationMinutes: 12,
          intensity: 6,
          focusArea: "Serving",
          touchesTypical: 14,
          jumpsTypical: 2,
        },
        {
          id: "33000000-0000-4000-8000-000000000706",
          sequence: 6,
          lane: "Together",
          title: "Downshift + reflect",
          kind: "cool-down",
          startsAtMinute: 72,
          durationMinutes: 8,
          intensity: 1,
          focusArea: "Footwork",
          touchesTypical: 0,
          jumpsTypical: 0,
        },
      ],
    },
  };
  return {
    generatedAt: new Date().toISOString(),
    programs: [
      {
        id: programId,
        title: "Fall Competition Build",
        purpose:
          "Build a reliable sideout identity while arriving fresh for the Atlantic Coast Open.",
        startDate: new Date(Date.now() - 21 * DAY).toISOString().slice(0, 10),
        endDate: new Date(Date.now() + 35 * DAY).toISOString().slice(0, 10),
        currentPhase: "Pressure + transfer",
        completedSessionCount: 7,
        scheduledSessionCount: 16,
        nextMilestone: {
          title: "Atlantic Coast Open",
          startsOn: new Date(Date.now() + 17 * DAY).toISOString().slice(0, 10),
          kind: "tournament",
        },
      },
    ],
    nextPractice,
    upcomingEvents: [
      nextPractice,
      {
        id: "33000000-0000-4000-8000-000000000601",
        programId,
        programTitle: "Fall Competition Build",
        kind: "recovery",
        title: "Mobility + video reset",
        startsAt: isoAt(2, 17),
        endsAt: isoAt(2, 17, 45),
        timezone: "America/New_York",
        status: "planned",
        focusArea: "Footwork",
        plannedLoad: 28,
        plannedIntensity: 3,
      },
      {
        id: "33000000-0000-4000-8000-000000000602",
        programId,
        programTitle: "Fall Competition Build",
        kind: "practice",
        title: "Block-Defense Connection",
        startsAt: isoAt(5, 17),
        endsAt: isoAt(5, 18, 30),
        timezone: "America/New_York",
        status: "planned",
        focusArea: "Team Defense",
        plannedLoad: 74,
        plannedIntensity: 8,
      },
      {
        id: "33000000-0000-4000-8000-000000000604",
        programId,
        programTitle: "Fall Competition Build",
        kind: "tournament",
        title: "Atlantic Coast Open",
        startsAt: isoAt(17, 8),
        endsAt: isoAt(18, 17),
        timezone: "America/New_York",
        status: "planned",
        plannedLoad: 90,
        plannedIntensity: 9,
      },
    ],
    recentSessions: [
      {
        id: "33000000-0000-4000-8000-000000000690",
        programId,
        programTitle: "Fall Competition Build",
        kind: "practice",
        title: "Defend, Convert, Repeat",
        startsAt: isoAt(-2, 17),
        endsAt: isoAt(-2, 18, 28),
        timezone: "America/New_York",
        status: "completed",
        focusArea: "Team Defense",
        plannedLoad: 72,
        plannedIntensity: 8,
      },
    ],
    weeklyLoad: [
      { week: "Aug 10", planned: 63, tournament: false },
      { week: "Aug 17", planned: 72, tournament: false },
      { week: "Aug 24", planned: 68, tournament: false },
      { week: "Aug 31", planned: 42, tournament: true },
      { week: "Sep 7", planned: 58, tournament: false },
      { week: "Sep 14", planned: 64, tournament: false },
    ],
  };
}
