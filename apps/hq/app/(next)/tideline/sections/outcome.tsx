import { type GalleryExample, type GalleryGroup } from "../gallery";
import {
  MembershipMomentDemo,
  OutcomeKindsDemo,
  OutcomeSizesDemo,
  PlaceMedalDemo,
  PodiumDemo,
  PowderBurstDemo,
  RallyPowderDemo,
  ShareSheetDemo,
} from "./kit/outcome-demos";

/** OutcomeMoment and the celebrations (docs/design/celebrations.md). */
const group: GalleryGroup = { id: "outcome", title: "Outcome", order: 160 };

const examples: GalleryExample[] = [
  {
    group,
    order: 10,
    title: "OutcomeMoment · kind: rally, cross, step-back, fall-back",
    wide: true,
    content: <OutcomeKindsDemo />,
  },
  {
    group,
    order: 20,
    title: "OutcomeMoment · size: sm, md, lg",
    content: <OutcomeSizesDemo />,
  },
  {
    group,
    order: 30,
    title: "PowderBurst · tone: golden, tide, salt",
    wide: true,
    content: <PowderBurstDemo />,
  },
  {
    group,
    order: 40,
    title: "OutcomeMoment · kind: rally, powder",
    wide: true,
    content: <RallyPowderDemo />,
  },
  {
    group,
    order: 50,
    title: "Podium · final, not final",
    wide: true,
    content: <PodiumDemo />,
  },
  {
    group,
    order: 60,
    title: "PlaceMedal · gold, silver, bronze, quiet, not final",
    content: <PlaceMedalDemo />,
  },
  {
    group,
    order: 70,
    title: "MembershipMoment",
    wide: true,
    content: <MembershipMomentDemo />,
  },
  {
    group,
    order: 80,
    title: "ShareSheet · share card: match, placed, 6v6 junior, membership",
    wide: true,
    content: <ShareSheetDemo />,
  },
];

export default examples;
